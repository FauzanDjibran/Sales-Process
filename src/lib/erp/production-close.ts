import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { formatDate, todayIso } from "@/lib/format";
import { BASE_CURRENCY_LABEL } from "./currency";
import { nextDocumentNumber } from "./document-number";
import { PeriodShut, checkTransactionDate, holdPostingPeriod, lockFiscalPeriod } from "./fiscal";
import { PostingDryRun, describeJournalLines, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { accountNetMovements, draftJournalNos } from "./ledger";
import { PeriodLockRefusal, lockCostedPeriod } from "./period-lock";
import { draftAssignNos } from "./production-assign";
import { closeFigures, lineRow, totals, type CloseCostIn, type CloseFigures, type CloseLineIn } from "./production-close-shape";
import { costPoolAccountIds } from "./production-cost";
import { draftCostBillNos } from "./production-cost-bill";
import { draftGradingNos } from "./production-grading";
import { draftMixingNos } from "./production-mixing";
import { draftPackingNos } from "./production-packing";
import { postedOfLines, type LineUnitCost } from "./production-posting";
import { hasProductionMovement } from "./production-usage";
import { issuedToLines } from "./stock-issue";
import { sentFromLines } from "./stock-receipt";
import { fallbackAccounts } from "./system-settings";

/**
 * Penutupan Biaya Produksi (Closing-Produksi-Plan.md, P415, P416, P426): once a fiscal period has ended,
 * each Line's standard cost is compared with the actual cost of the Jenis Biaya accounts, and the variance
 * is journalled. That journal is all it writes to the books: WIP, stock and posted HPP stay (CP7). One close
 * per period, final; it locks production's documents and the cost accounts, never stock (CP9).
 * Tables `prd_cost_close(_line, _cost)`, named only here.
 *
 * shortcut: the checklist asks Produksi's documents for their Drafts while there is one database; with two,
 * the month's cut-off message answers it (Connector-Plan.md).
 */

const TABLE = "prd_cost_close";
const NAME = "Penutupan Biaya Produksi";

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;
type Errors = Record<string, string>;
type Period = { id: number; fiscal_year_id: number; period_name: string; start_date: Date; end_date: Date; status: string; production_costed_at: Date | null };

export type CloseCheck = { ok: boolean; t: string; d: string };

class Refused extends Error {
  constructor(readonly errors: Errors) {
    super("refused");
  }
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** A period with a production movement or a cost on a Jenis Biaya account — one the year may not close without (R28). */
async function hasProductionActivity(from: Date, to: Date): Promise<boolean> {
  const [moved, nets] = await Promise.all([hasProductionMovement(from, to), costPoolAccountIds().then((ids) => accountNetMovements(ids, from, to))]);
  return moved || [...nets.values()].some((a) => a !== 0);
}

/**
 * Why a fiscal year may not close (R28): a period of it with production or
 * cost activity is not costed. Composed by the year-end closing's caller.
 */
export async function uncostedPeriodRefusal(fiscalYearId: number): Promise<string | null> {
  const periods = await prisma.accFiscalPeriod.findMany({ where: { fiscal_year_id: fiscalYearId, production_costed_at: null }, orderBy: { start_date: "asc" } });
  for (const p of periods) {
    if (await hasProductionActivity(p.start_date, p.end_date)) return `Periode ${p.period_name} belum ditutup biayanya (${NAME}).`;
  }
  return null;
}

// ---------------------------------------------------------------- the figures

/** What a period's books say, per Line and per cost account (Closing-Produksi-Plan.md §3, §4). */
async function periodInputs(p: Period, db: Db): Promise<{ lines: CloseLineIn[]; costs: CloseCostIn[] }> {
  const pool = await costPoolAccountIds(db);
  const [issued, posted, sent, nets, accounts] = await Promise.all([
    issuedToLines(p.start_date, p.end_date, db),
    postedOfLines(p.start_date, p.end_date, db),
    sentFromLines(p.start_date, p.end_date, db),
    accountNetMovements(pool, p.start_date, p.end_date, db),
    db.accAccount.findMany({ where: { id: { in: pool } }, select: { id: true, account_label: true, account_name: true }, orderBy: { account_label: "asc" } }),
  ]);
  const rows = new Map<number | null, CloseLineIn & { uoms: Map<number, string> }>();
  const of = (lineId: number | null) => {
    if (!rows.has(lineId)) rows.set(lineId, { lineId, label: "", name: "Tanpa Line", issued: 0, aux: 0, standard: 0, scrap: 0, returned: 0, output: 0, outputQty: 0, uomId: null, uom: null, uoms: new Map() });
    return rows.get(lineId)!;
  };
  for (const [lineId, v] of issued) of(lineId).issued += v;
  for (const u of posted.used) {
    of(u.lineId).aux += u.aux;
    of(u.lineId).scrap += u.scrap;
  }
  for (const c of posted.costs) of(c.lineId).standard += c.amount;
  for (const s of sent) {
    const r = of(s.lineId);
    if (s.purpose !== "finish_goods") r.returned += s.value;
    else {
      r.output += s.value;
      r.outputQty += s.qty;
      r.uoms.set(s.uomId, s.uom);
    }
  }
  const names = new Map((await db.prdLine.findMany({ where: { id: { in: [...rows.keys()].flatMap((id) => (id === null ? [] : [id])) } }, select: { id: true, line_label: true, line_name: true } })).map((l) => [l.id, l]));
  const lines = [...rows.values()]
    // A posting that charged and used nothing says nothing of a Line.
    .filter((r) => r.lineId !== null || r.issued || r.aux || r.standard || r.scrap || r.returned || r.output)
    .map(({ uoms, ...r }) => {
      // One Line, one unit (CP3): with more than one its quantities do not add up, so it has no HPP per unit.
      const [uomId, uom] = uoms.size === 1 ? [...uoms][0] : [null, null];
      const l = r.lineId === null ? null : names.get(r.lineId);
      return { ...r, label: l?.line_label ?? "", name: l?.line_name ?? r.name, outputQty: Math.round(r.outputQty * 1e6) / 1e6, uomId, uom };
    })
    .sort((a, b) => (a.lineId === null ? 1 : b.lineId === null ? -1 : a.label.localeCompare(b.label)));
  const costs = accounts.map((a) => ({ accountId: a.id, label: a.account_label, name: a.account_name, amount: nets.get(a.id) ?? 0 })).filter((c) => c.amount !== 0);
  return { lines, costs };
}

/** A closed period reads what its close stored; how the cost is shared may have changed since (CP5). */
async function storedFigures(periodId: number, db: Db): Promise<CloseFigures> {
  const c = await db.prdCostClose.findUniqueOrThrow({ where: { fiscal_period_id: periodId }, include: { lines: { include: { line: true, uom: true } }, costs: { include: { account: true } } } });
  const lines = c.lines
    .map((l) =>
      lineRow(
        {
          lineId: l.line_id,
          label: l.line?.line_label ?? "",
          name: l.line?.line_name ?? "Tanpa Line",
          issued: l.base_issued_amount.toNumber(),
          aux: l.base_aux_amount.toNumber(),
          standard: l.base_standard_amount.toNumber(),
          scrap: l.base_scrap_amount.toNumber(),
          returned: l.base_returned_amount.toNumber(),
          output: l.base_output_amount.toNumber(),
          outputQty: l.output_qty.toNumber(),
          uomId: l.uom_id,
          uom: l.uom?.uom_label ?? null,
        },
        l.share_weight.toNumber(),
        l.base_actual_amount.toNumber()
      )
    )
    .sort((a, b) => (a.lineId === null ? 1 : b.lineId === null ? -1 : a.label.localeCompare(b.label)));
  const costs = c.costs.map((x) => ({ accountId: x.account_id, label: x.account.account_label, name: x.account.account_name, amount: x.base_amount.toNumber() })).sort((a, b) => a.label.localeCompare(b.label));
  return totals(c.share_basis, costs, lines);
}

/** One period's figures: as its close stored them, else as the books stand now (the projection). `units`: the standard cost per Unit. */
export async function periodCostFigures(periodId: number): Promise<{ closed: boolean; figures: CloseFigures; units: LineUnitCost[]; checks: CloseCheck[] | null } | null> {
  const p = await prisma.accFiscalPeriod.findUnique({ where: { id: periodId } });
  if (!p) return null;
  const { costs: units } = await postedOfLines(p.start_date, p.end_date, prisma);
  if (p.production_costed_at) return { closed: true, figures: await storedFigures(p.id, prisma), units, checks: null };
  const { lines, costs } = await periodInputs(p, prisma);
  const figures = closeFigures(lines, costs);
  return { closed: false, figures, units, checks: await checklist(p, figures, prisma) };
}

// ---------------------------------------------------------------- the checklist

/** Goods waiting for QC, in process or in transit never hold a close (CP10). */
async function checklist(p: Period, f: CloseFigures, db: Db): Promise<CloseCheck[]> {
  const ended = isoDay(p.end_date) < todayIso();
  const pool = await costPoolAccountIds(db);
  const earlier = await db.accFiscalPeriod.findMany({ where: { start_date: { lt: p.start_date }, production_costed_at: null, status: { not: "Closed" } }, orderBy: { start_date: "asc" } });
  const behind: string[] = [];
  for (const x of earlier) if (await hasProductionActivity(x.start_date, x.end_date)) behind.push(x.period_name);
  const range = [p.start_date, p.end_date, db] as const;
  const [bills, journals, ...docs] = await Promise.all([draftCostBillNos(...range), draftJournalNos(pool, ...range), draftGradingNos(...range), draftAssignNos(...range), draftMixingNos(...range), draftPackingNos(...range)]);
  const costDrafts = [...bills, ...journals];
  const docDrafts = docs.flat();
  const mapped = await fallbackAccounts(["production_absorbed_account", "production_variance_account"] as const);
  const missing = [...(mapped.production_absorbed_account ? [] : ["Biaya Produksi Dibebankan"]), ...(mapped.production_variance_account ? [] : ["Varians Produksi"])];
  // Either one inside the pool would make the variance a cost of the very period it closes.
  const circular = [mapped.production_absorbed_account, mapped.production_variance_account].some((a) => a && pool.includes(a));
  const active = f.standard !== 0 || f.costs.length > 0 || (await hasProductionActivity(p.start_date, p.end_date));
  return [
    { ok: ended, t: "Fiscal period sudah berakhir", d: ended ? `Berakhir ${formatDate(p.end_date)}` : `Baru berakhir ${formatDate(p.end_date)}` },
    { ok: p.status === "Open", t: "Fiscal period masih Open", d: p.status === "Open" ? "Journal varians dapat diposting" : "Buka kunci fiscal period dulu" },
    { ok: active, t: "Ada produksi atau biaya", d: active ? "Ada gerakan produksi atau biaya di period ini" : "Tidak ada yang perlu ditutup" },
    { ok: !behind.length, t: "Fiscal period sebelumnya sudah ditutup", d: behind.length ? `Belum ditutup: ${behind.join(", ")}` : "Tidak ada yang tertinggal" },
    { ok: !costDrafts.length, t: "Tidak ada biaya yang masih Draft", d: costDrafts.length ? costDrafts.join(", ") : "Tagihan Biaya dan journal biaya sudah diposting atau dibatalkan" },
    { ok: !docDrafts.length, t: "Tidak ada dokumen produksi yang masih Draft", d: docDrafts.length ? docDrafts.join(", ") : "Grading, Assign, Mixing dan Packing sudah diposting atau dibatalkan" },
    {
      ok: !missing.length && !circular,
      t: "Account lengkap",
      d: missing.length ? `Belum diisi di Account Mapping: ${missing.join(", ")}` : circular ? "Biaya Produksi Dibebankan dan Varians Produksi tidak boleh menjadi account Jenis Biaya" : "Biaya Produksi Dibebankan dan Varians Produksi",
    },
  ];
}

// ---------------------------------------------------------------- the close

export type ProductionCloseResult = { ok: true; id?: number; journal?: JournalLineInput[] } | { ok: false; errors: Errors };

/**
 * Closes one period, irreversible. Inside one transaction: every posting of the year waits, the figures are read
 * and the checklist asked again, the close and its Lines are written, the variance is journalled on the period's last
 * day, a row per Line, and the period's cost accounts are locked. `dryRun` returns the journal and writes nothing.
 */
export async function runProductionClose(periodId: number, actorId: number, options: { dryRun?: boolean } = {}): Promise<ProductionCloseResult> {
  const p = await prisma.accFiscalPeriod.findUnique({ where: { id: periodId } });
  if (!p) return { ok: false, errors: { _form: "Fiscal period tidak ditemukan." } };
  const done = `${p.period_name} sudah ditutup biayanya.`;
  if (p.production_costed_at) return { ok: false, errors: { _form: done } };
  const date = isoDay(p.end_date);
  const day = await checkTransactionDate(date);
  if (!day.ok) return { ok: false, errors: { _form: day.message } };

  let id = 0;
  try {
    await prisma.$transaction(
      async (tx) => {
        // Exclusive: a production or cost posting on its way lands before the figures are read, or finds the period closed.
        await lockFiscalPeriod(tx, p.fiscal_year_id);
        await holdPostingPeriod(tx, date);
        const fresh = await tx.accFiscalPeriod.findUniqueOrThrow({ where: { id: periodId } });
        if (fresh.production_costed_at) throw new Refused({ _form: done });
        const inputs = await periodInputs(fresh, tx);
        const f = closeFigures(inputs.lines, inputs.costs);
        const bad = (await checklist(fresh, f, tx)).find((c) => !c.ok);
        if (bad) throw new Refused({ _form: `${bad.t}: ${bad.d}.` });

        const no = await nextDocumentNumber("PBP", p.end_date, async (series) => (await tx.prdCostClose.findFirst({ where: { close_no: { startsWith: series } }, orderBy: { close_no: "desc" }, select: { close_no: true } }))?.close_no ?? null);
        const close = await tx.prdCostClose.create({
          data: {
            close_no: no,
            fiscal_period_id: periodId,
            close_date: p.end_date,
            share_basis: f.basis,
            base_standard_amount: f.standard,
            base_actual_amount: f.actual,
            base_variance_amount: f.variance,
            closed_by: actorId,
            lines: {
              create: f.lines.map((l) => ({
                line_id: l.lineId,
                uom_id: l.uomId,
                base_issued_amount: l.issued,
                base_aux_amount: l.aux,
                base_scrap_amount: l.scrap,
                base_returned_amount: l.returned,
                base_output_amount: l.output,
                output_qty: l.outputQty,
                share_weight: l.weight,
                base_standard_amount: l.standard,
                base_actual_amount: l.actual,
                base_variance_amount: l.variance,
              })),
            },
            costs: { create: f.costs.map((c) => ({ account_id: c.accountId, base_amount: c.amount })) },
          },
        });
        id = close.id;
        await tx.auditLog.create({ data: { entity_key: TABLE, row_id: close.id, action: "TAMBAH", event: "create", by: actorId } });

        const accounts = await fallbackAccounts(["production_absorbed_account", "production_variance_account"] as const);
        const absorbed = accounts.production_absorbed_account!;
        const currency = await tx.refCurrency.findFirstOrThrow({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
        const line = (accountId: number, amount: number, description: string): JournalLineInput => ({ accountId, currencyId: currency.id, rate: 1, debit: Math.max(amount, 0), credit: Math.max(-amount, 0), description });
        const lines = [
          ...f.lines.filter((l) => l.variance !== 0).map((l) => line(accounts.production_variance_account!, l.variance, `${no} · Varians Produksi ${l.name} ${p.period_name}`)),
          ...(f.variance !== 0 ? [line(absorbed, -f.variance, `${no} · Selisih biaya aktual dan standar ${p.period_name}`)] : []),
        ];
        if (lines.length) {
          const type = await tx.sysDocType.findFirst({ where: { doc_table: TABLE }, select: { id: true } });
          if (!type) throw new Refused({ _form: `Tipe dokumen ${NAME} belum ada. Jalankan npm run db:seed.` });
          const journal = await postJournal(tx, { description: `${NAME} ${p.period_name}`, sourceDocTypeId: type.id, sourceDocId: close.id, postingDate: p.end_date, actorId, lines });
          await tx.prdCostClose.update({ where: { id: close.id }, data: { journal_id: journal.id } });
        }
        // The last write: the variance journal itself touches a locked account.
        await lockCostedPeriod(tx, periodId, [...(await costPoolAccountIds(tx)), absorbed], actorId);
        if (options.dryRun) throw new PostingDryRun(lines);
      },
      { timeout: 60_000 }
    );
  } catch (e) {
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines };
    if (e instanceof Refused) return { ok: false, errors: e.errors };
    if (e instanceof PeriodShut || e instanceof PeriodLockRefusal) return { ok: false, errors: { _form: e.message } };
    throw e;
  }
  return { ok: true, id };
}

/** The variance journal by dry run, for the confirmation (P103). */
export async function productionClosePreview(periodId: number, actorId: number): Promise<JournalPreviewResult> {
  const r = await runProductionClose(periodId, actorId, { dryRun: true });
  return r.ok ? { ok: true, lines: await describeJournalLines(r.journal ?? []) } : r;
}

export async function productionCloseNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdCostClose.findMany({ where: { id: { in: ids } }, select: { id: true, close_no: true } });
  return new Map(rows.map((r) => [r.id, r.close_no]));
}
