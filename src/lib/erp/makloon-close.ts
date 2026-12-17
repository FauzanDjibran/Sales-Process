import "server-only";

import { prisma } from "@/lib/prisma";
import { formatDate, formatQty, todayIso } from "@/lib/format";
import { nextDocumentNumber } from "./document-number";
import { checkTransactionDate, holdPostingPeriod } from "./fiscal";
import { assertMakloonPoolsEmptied, itemPools, revaluePool } from "./inventory";
import { accountsForItems } from "./item-account";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { fallbackAccounts } from "./system-settings";
import { deliveredQtyByItems, deliveryDaysOfItems, draftDeliveryNotesOfItems, salesDeliveriesOfItems } from "./delivery-note";
import { draftReturnReceiptsOfItems, returnedQtyByItems } from "./receipt-note";
import { lockMakloonPeriod } from "./period-lock";
import { audit, baseCurrencyId, docTypeId, isoDay, refusable, Refused, type Db, type Errors } from "./makloon-doc";
import { closeFigures, wipEndErrors, type CloseCostIn, type CloseFigures, type CloseGroupIn, type CloseItemIn } from "./makloon-close-shape";

/**
 * Penutupan HPP Makloon (Makloon-Plan.md step 5, M16, M17, M22): once a fiscal
 * period has ended, the material its Kelompok HPP used and the BOP it paid become
 * the value of the Barang Jadi Makloon it received, and what was sold becomes HPP.
 * One close per period, final; it locks the period for Makloon.
 */

const TABLE = "mkl_close";
const NAME = "Penutupan HPP Makloon";
const DAY = 86_400_000;

export type MakloonPeriodState = "Ditutup" | "Berjalan" | "Belum Dimulai" | "Tanpa Aktivitas" | "Siap Ditutup" | "Belum Bisa Ditutup";
export type CloseCheck = { ok: boolean; t: string; d: string };
type Period = { id: number; name: string; start: Date; end: Date; status: string; closedAt: Date | null };
export type CloseInputs = { groups: CloseGroupIn[]; items: CloseItemIn[]; costs: CloseCostIn[] };

const periodOf = (p: { id: number; period_name: string; start_date: Date; end_date: Date; status: string; makloon_closed_at: Date | null }): Period => ({
  id: p.id,
  name: p.period_name,
  start: p.start_date,
  end: p.end_date,
  status: p.status,
  closedAt: p.makloon_closed_at,
});
const num = (d: { toNumber(): number } | null | undefined) => d?.toNumber() ?? 0;

async function fgItems(db: Db) {
  return db.mItem.findMany({
    where: { is_makloon_fg: true, mkl_hpp_group_id: { not: null } },
    select: { id: true, item_label: true, item_name: true, mkl_hpp_group_id: true },
    orderBy: { item_label: "asc" },
  });
}

/** The days anything Makloon happened in [from, to]: its documents not cancelled, and sales of its finished goods. */
async function activeDays(from: Date, to: Date, db: Db): Promise<Date[]> {
  const live = { not: "Cancelled" as const };
  const [issues, receipts, pays, items] = await Promise.all([
    db.mklIssue.findMany({ where: { status: live, issue_date: { gte: from, lte: to } }, select: { issue_date: true }, distinct: ["issue_date"] }),
    db.mklReceipt.findMany({ where: { status: live, receipt_date: { gte: from, lte: to } }, select: { receipt_date: true }, distinct: ["receipt_date"] }),
    db.mklCostPayment.findMany({ where: { status: live, payment_date: { gte: from, lte: to } }, select: { payment_date: true }, distinct: ["payment_date"] }),
    fgItems(db),
  ]);
  const sales = await deliveryDaysOfItems(items.map((i) => i.id), from, to, db);
  return [...issues.map((d) => d.issue_date), ...receipts.map((d) => d.receipt_date), ...pays.map((d) => d.payment_date), ...sales];
}
const within = (p: Period, days: Date[]) => days.some((d) => d >= p.start && d <= p.end);

/** What one period's close reads: per group its WIP awal and material issued, per item its opening, production and net sales, and the BOP. */
async function periodInputs(p: Period, db: Db): Promise<CloseInputs> {
  const range = { gte: p.start, lte: p.end };
  const [groups, items, issued, priorIssued, priorUsed, produced, costs, prev] = await Promise.all([
    db.mklHppGroup.findMany({ include: { uom: { select: { uom_label: true } } }, orderBy: { hpp_group_label: "asc" } }),
    fgItems(db),
    db.mklIssue.groupBy({ by: ["hpp_group_id"], where: { status: "Posted", issue_date: range }, _sum: { base_cost_amount: true } }),
    db.mklIssue.groupBy({ by: ["hpp_group_id"], where: { status: "Posted", issue_date: { lt: p.start } }, _sum: { base_cost_amount: true } }),
    db.mklCloseLine.groupBy({ by: ["hpp_group_id"], where: { close: { period: { start_date: { lt: p.start } } } }, _sum: { base_material_amount: true } }),
    db.mklReceiptLine.groupBy({ by: ["item_id"], where: { receipt: { status: "Received", receipt_date: range } }, _sum: { base_qty: true } }),
    db.mklCostPaymentLine.groupBy({ by: ["cost_type_id"], where: { cost_payment: { status: "Posted", payment_date: range } }, _sum: { amount: true } }),
    // shortcut: the opening is the latest close before this period; a period between left unclosed is not replayed (the checklist refuses closing over one).
    db.mklClose.findFirst({ where: { period: { start_date: { lt: p.start } } }, orderBy: { period: { start_date: "desc" } }, include: { items: true } }),
  ]);
  const ids = items.map((i) => i.id);
  const [delivered, returned, types] = await Promise.all([
    deliveredQtyByItems(ids, p.start, p.end, db),
    returnedQtyByItems(ids, p.start, p.end, db),
    db.mklCostType.findMany({ where: { id: { in: costs.map((c) => c.cost_type_id) } }, select: { id: true, cost_type_label: true, cost_type_name: true } }),
  ]);
  const issuedBy = new Map(issued.map((r) => [r.hpp_group_id, num(r._sum.base_cost_amount)]));
  const priorBy = new Map(priorIssued.map((r) => [r.hpp_group_id, num(r._sum.base_cost_amount)]));
  const usedBy = new Map(priorUsed.map((r) => [r.hpp_group_id, num(r._sum.base_material_amount)]));
  const prodBy = new Map(produced.map((r) => [r.item_id, num(r._sum.base_qty)]));
  const openBy = new Map((prev?.items ?? []).map((i) => [i.item_id, { Q: num(i.end_qty), V: num(i.base_end_amount) }]));
  const typeBy = new Map(types.map((t) => [t.id, t]));
  return {
    groups: groups.map((g) => ({
      id: g.id,
      label: g.hpp_group_label,
      name: g.hpp_group_name,
      uomId: g.uom_id,
      uom: g.uom.uom_label,
      active: g.status === "Active",
      wipOpen: (priorBy.get(g.id) ?? 0) - (usedBy.get(g.id) ?? 0),
      issued: issuedBy.get(g.id) ?? 0,
    })),
    items: items.map((i) => ({
      id: i.id,
      label: i.item_label,
      name: i.item_name,
      groupId: i.mkl_hpp_group_id!,
      openQ: openBy.get(i.id)?.Q ?? 0,
      openV: openBy.get(i.id)?.V ?? 0,
      prod: prodBy.get(i.id) ?? 0,
      sold: Math.round(((delivered.get(i.id) ?? 0) - (returned.get(i.id) ?? 0)) * 1e6) / 1e6,
    })),
    costs: costs
      .map((c) => ({ costTypeId: c.cost_type_id, label: typeBy.get(c.cost_type_id)?.cost_type_label ?? "", name: typeBy.get(c.cost_type_id)?.cost_type_name ?? "", amount: num(c._sum.amount) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}

/** What a close read, from its stored rows: the same inputs give the same figures. */
async function storedInputs(closeId: number, db: Db): Promise<{ inputs: CloseInputs; typed: Record<number, number> }> {
  const c = await db.mklClose.findUniqueOrThrow({
    where: { id: closeId },
    include: {
      lines: { include: { hpp_group: true, uom: { select: { uom_label: true } } } },
      costs: { include: { cost_type: { select: { cost_type_label: true, cost_type_name: true } } } },
      items: { include: { item: { select: { item_label: true, item_name: true } } } },
    },
  });
  return {
    inputs: {
      groups: c.lines
        .map((l) => ({ id: l.hpp_group_id, label: l.hpp_group.hpp_group_label, name: l.hpp_group.hpp_group_name, uomId: l.uom_id, uom: l.uom.uom_label, active: true, wipOpen: num(l.base_wip_open_amount), issued: num(l.base_issued_amount) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      items: c.items
        .map((i) => ({ id: i.item_id, label: i.item.item_label, name: i.item.item_name, groupId: i.hpp_group_id, openQ: num(i.opening_qty), openV: num(i.base_opening_amount), prod: num(i.produced_qty), sold: num(i.sold_qty) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      costs: c.costs.map((x) => ({ costTypeId: x.cost_type_id, label: x.cost_type.cost_type_label, name: x.cost_type.cost_type_name, amount: num(x.base_amount) })).sort((a, b) => a.label.localeCompare(b.label)),
    },
    typed: Object.fromEntries(c.lines.map((l) => [l.hpp_group_id, num(l.base_wip_end_amount)])),
  };
}

/** The checklist a period must pass before it closes (the artifact's `checklist`). */
async function checklist(p: Period, f: CloseFigures, db: Db): Promise<CloseCheck[]> {
  const today = todayIso();
  const ended = isoDay(p.end) < today;
  const items = await fgItems(db);
  const ids = items.map((i) => i.id);
  const earlier = await db.accFiscalPeriod.findMany({ where: { start_date: { lt: p.start }, makloon_closed_at: null }, orderBy: { start_date: "asc" } });
  const days = earlier.length ? await activeDays(earlier[0].start_date, new Date(p.start.getTime() - DAY), db) : [];
  const behind = earlier.map(periodOf).filter((x) => within(x, days));
  const range = { gte: p.start, lte: p.end };
  const [issues, receipts, pays, dns, returns] = await Promise.all([
    db.mklIssue.findMany({ where: { status: "Draft", issue_date: range }, select: { issue_no: true } }),
    db.mklReceipt.findMany({ where: { status: "Draft", receipt_date: range }, select: { receipt_no: true } }),
    db.mklCostPayment.findMany({ where: { status: "Draft", payment_date: range }, select: { payment_no: true } }),
    draftDeliveryNotesOfItems(ids, p.end, db),
    draftReturnReceiptsOfItems(ids, p.end, db),
  ]);
  const drafts = [...issues.map((d) => d.issue_no), ...receipts.map((d) => d.receipt_no), ...pays.map((d) => d.payment_no), ...dns, ...returns];
  // What moved after the period: the pool now less that is the period's end.
  const far = new Date(Date.UTC(9999, 11, 31));
  const after = new Date(p.end.getTime() + DAY);
  const [pools, later, laterDelivered, laterReturned] = await Promise.all([
    itemPools(ids, db),
    db.mklReceiptLine.groupBy({ by: ["item_id"], where: { item_id: { in: ids }, receipt: { status: "Received", receipt_date: { gte: after } } }, _sum: { base_qty: true } }),
    deliveredQtyByItems(ids, after, far, db),
    returnedQtyByItems(ids, after, far, db),
  ]);
  const laterIn = new Map(later.map((r) => [r.item_id, num(r._sum.base_qty)]));
  const endQ = new Map(f.items.map((i) => [i.id, i.endQ]));
  const off = items.filter((i) => {
    const net = (laterIn.get(i.id) ?? 0) - (laterDelivered.get(i.id) ?? 0) + (laterReturned.get(i.id) ?? 0);
    return Math.abs((pools.get(i.id)?.qty ?? 0) - (endQ.get(i.id) ?? 0) - net) > 1e-6;
  });
  const bopAccount = (await fallbackAccounts(["makloon_bop_applied_account"] as const)).makloon_bop_applied_account;
  const fallback = (await fallbackAccounts(["inventory_account"] as const)).inventory_account;
  const byCategory = await accountsForItems(f.items.map((i) => i.id), db);
  const noInventory = f.items.filter((i) => !(byCategory.get(i.id)?.inventory ?? fallback));
  const missing = [...(f.bop && !bopAccount ? ["Account BOP Makloon Dibebankan (Account Mapping)"] : []), ...noInventory.map((i) => `Account Persediaan ${i.label}`)];
  return [
    { ok: ended, t: "Fiscal period sudah berakhir", d: ended ? `Berakhir ${formatDate(p.end)}` : `Baru berakhir ${formatDate(p.end)}` },
    { ok: p.status === "Open", t: "Fiscal period masih Open", d: p.status === "Open" ? "Journal penutupan dapat diposting" : "Buka kunci fiscal period dulu" },
    { ok: !behind.length, t: "Fiscal period sebelumnya sudah ditutup", d: behind.length ? `Belum ditutup: ${behind.map((x) => x.name).join(", ")}` : "Tidak ada yang tertinggal" },
    {
      ok: !drafts.length,
      t: "Tidak ada Draft bertanggal di period ini",
      d: drafts.length ? drafts.join(", ") : "Dokumen Makloon dan Delivery Note barang jadi makloon sudah diposting atau dibatalkan",
    },
    { ok: f.tq > 0, t: "Ada barang jadi yang diterima", d: f.tq > 0 ? `${formatQty(f.tq)} dari Penerimaan Barang Jadi` : "Belum ada Penerimaan Barang Jadi di period ini" },
    { ok: !off.length, t: "Qty persediaan cocok dengan stok", d: off.length ? off.map((i) => i.item_label).join(", ") : "Awal + hasil − terjual sama dengan stok tiap barang jadi" },
    { ok: !missing.length, t: "Account lengkap", d: missing.length ? `Belum diisi: ${missing.join(", ")}` : "Persediaan barang jadi, WIP dan HPP tiap kelompok, BOP Makloon Dibebankan" },
  ];
}

function stateOf(p: Period, active: boolean, checks: CloseCheck[] | null): MakloonPeriodState {
  const today = todayIso();
  if (p.closedAt) return "Ditutup";
  if (isoDay(p.start) > today) return "Belum Dimulai";
  if (isoDay(p.end) >= today) return "Berjalan";
  if (!active) return "Tanpa Aktivitas";
  return checks?.every((c) => c.ok) ? "Siap Ditutup" : "Belum Bisa Ditutup";
}

// ------------------------------------------------------------------ reads

export type MakloonCloseRow = {
  periodId: number;
  name: string;
  state: MakloonPeriodState;
  figures: { cost: number; wipEnd: number; tq: number; sold: number; hpp: number; endV: number } | null;
  journal: { id: number; no: string } | null;
};

/** The fiscal years to choose from, newest first, and the one holding today. */
export async function makloonCloseYears() {
  const years = await prisma.accFiscalYear.findMany({ orderBy: { start_date: "desc" }, select: { id: true, year_name: true, start_date: true, end_date: true } });
  const today = new Date(`${todayIso()}T00:00:00Z`);
  const current = years.find((y) => y.start_date <= today && y.end_date >= today) ?? years[0] ?? null;
  return { years: years.map((y) => ({ id: y.id, name: y.year_name })), current: current?.id ?? null };
}

/** Every period of a fiscal year with its state and, where it has any, its figures. */
export async function listMakloonCloses(fiscalYearId: number): Promise<MakloonCloseRow[]> {
  const rows = await prisma.accFiscalPeriod.findMany({ where: { fiscal_year_id: fiscalYearId }, orderBy: { start_date: "asc" }, include: { mkl_close: { select: { id: true, journal_id: true } } } });
  if (!rows.length) return [];
  const periods = rows.map(periodOf);
  const days = await activeDays(periods[0].start, periods[periods.length - 1].end, prisma);
  const journals = await journalNumbersByIds(rows.flatMap((r) => (r.mkl_close?.journal_id ? [r.mkl_close.journal_id] : [])));
  const out: MakloonCloseRow[] = [];
  for (const [k, p] of periods.entries()) {
    const close = rows[k].mkl_close;
    const active = within(p, days);
    const started = isoDay(p.start) <= todayIso();
    let f: CloseFigures | null = null;
    let checks: CloseCheck[] | null = null;
    if (close) {
      const s = await storedInputs(close.id, prisma);
      f = closeFigures(s.inputs.groups, s.inputs.items, s.inputs.costs, s.typed);
    } else if (started && active) {
      const inputs = await periodInputs(p, prisma);
      f = closeFigures(inputs.groups, inputs.items, inputs.costs);
      if (isoDay(p.end) < todayIso()) checks = await checklist(p, f, prisma);
    }
    out.push({
      periodId: p.id,
      name: p.name,
      state: stateOf(p, active, checks),
      figures: f ? { cost: f.cost, wipEnd: f.wipEnd, tq: f.tq, sold: f.sold, hpp: f.hpp, endV: f.endV } : null,
      journal: close?.journal_id ? { id: close.journal_id, no: journals.get(close.journal_id) ?? "" } : null,
    });
  }
  return out;
}

export type MakloonCloseDocs = {
  issues: { id: number; no: string; date: string; group: string; value: number }[];
  pays: { id: number; no: string; date: string; payee: string | null; amount: number }[];
  receipts: { id: number; no: string; date: string; items: string; qty: number }[];
  deliveries: { id: number; no: string; date: string; partner: string; items: string; qty: number }[];
};

export type MakloonClosePage = {
  period: { id: number; name: string; start: string; end: string };
  state: MakloonPeriodState;
  checks: CloseCheck[] | null;
  inputs: CloseInputs;
  typed: Record<number, number>;
  close: { id: number; no: string; date: string; note: string; closedAt: string; journal: { id: number; no: string } | null } | null;
  docs: MakloonCloseDocs;
};

/** One period's close page: stored when closed, otherwise worked out as it stands. */
export async function getMakloonClosePage(periodId: number): Promise<MakloonClosePage | null> {
  const row = await prisma.accFiscalPeriod.findUnique({ where: { id: periodId }, include: { mkl_close: true } });
  if (!row) return null;
  const p = periodOf(row);
  const close = row.mkl_close;
  let inputs: CloseInputs;
  let typed: Record<number, number> = {};
  let checks: CloseCheck[] | null = null;
  if (close) ({ inputs, typed } = await storedInputs(close.id, prisma));
  else {
    inputs = await periodInputs(p, prisma);
    checks = await checklist(p, closeFigures(inputs.groups, inputs.items, inputs.costs), prisma);
  }
  const days = close ? [] : await activeDays(p.start, p.end, prisma);
  const journals = close?.journal_id ? await journalNumbersByIds([close.journal_id]) : new Map<number, string>();
  return {
    period: { id: p.id, name: p.name, start: isoDay(p.start), end: isoDay(p.end) },
    state: stateOf(p, close ? true : within(p, days), checks),
    checks,
    inputs,
    typed,
    close: close
      ? {
          id: close.id,
          no: close.close_no,
          date: isoDay(close.close_date),
          note: close.note,
          closedAt: close.closed_at.toISOString(),
          journal: close.journal_id ? { id: close.journal_id, no: journals.get(close.journal_id) ?? "" } : null,
        }
      : null,
    docs: await periodDocs(p),
  };
}

// ------------------------------------------------------------------ Laporan HPP Makloon per Fiscal Period (step 6)

export type MakloonHppPeriod = { id: number; name: string; closed: boolean; figures: CloseFigures };

/** Every fiscal period, for the report's Dari / Sampai, with its year. */
export async function makloonReportPeriods() {
  const rows = await prisma.accFiscalPeriod.findMany({ orderBy: { start_date: "asc" }, select: { id: true, period_name: true, fiscal_year_id: true } });
  return rows.map((r) => ({ id: r.id, name: r.period_name, yearId: r.fiscal_year_id }));
}

/**
 * The periods from `fromId` to `toId`: a closed one as its close stored it, a
 * started one with Makloon activity worked out as it stands (*Sementara*), by
 * the same arithmetic the close posts with. Periods with nothing are left out.
 */
export async function makloonHppReport(fromId: number, toId: number): Promise<MakloonHppPeriod[]> {
  const [a, b] = await Promise.all([fromId, toId].map((id) => prisma.accFiscalPeriod.findUnique({ where: { id }, select: { start_date: true, end_date: true } })));
  if (!a || !b) return [];
  const rows = await prisma.accFiscalPeriod.findMany({
    where: { start_date: { gte: a.start_date }, end_date: { lte: b.end_date } },
    orderBy: { start_date: "asc" },
    include: { mkl_close: { select: { id: true } } },
  });
  if (!rows.length) return [];
  const periods = rows.map(periodOf);
  const days = await activeDays(periods[0].start, periods[periods.length - 1].end, prisma);
  const out: MakloonHppPeriod[] = [];
  for (const [k, p] of periods.entries()) {
    const close = rows[k].mkl_close;
    let inputs: CloseInputs;
    let typed: Record<number, number> = {};
    if (close) ({ inputs, typed } = await storedInputs(close.id, prisma));
    else if (isoDay(p.start) <= todayIso() && within(p, days)) inputs = await periodInputs(p, prisma);
    else continue;
    out.push({ id: p.id, name: p.name, closed: Boolean(close), figures: closeFigures(inputs.groups, inputs.items, inputs.costs, typed) });
  }
  return out;
}

async function periodDocs(p: Period): Promise<MakloonCloseDocs> {
  const range = { gte: p.start, lte: p.end };
  const items = await fgItems(prisma);
  const label = new Map(items.map((i) => [i.id, i.item_name]));
  const [issues, pays, receipts, deliveries] = await Promise.all([
    prisma.mklIssue.findMany({ where: { status: "Posted", issue_date: range }, include: { hpp_group: { select: { hpp_group_name: true } } }, orderBy: { issue_no: "asc" } }),
    prisma.mklCostPayment.findMany({ where: { status: "Posted", payment_date: range }, orderBy: { payment_no: "asc" } }),
    prisma.mklReceipt.findMany({ where: { status: "Received", receipt_date: range }, include: { lines: { include: { item: { select: { item_name: true } } } } }, orderBy: { receipt_no: "asc" } }),
    salesDeliveriesOfItems(items.map((i) => i.id), p.start, p.end),
  ]);
  return {
    issues: issues.map((d) => ({ id: d.id, no: d.issue_no, date: isoDay(d.issue_date), group: d.hpp_group.hpp_group_name, value: num(d.base_cost_amount) })),
    pays: pays.map((d) => ({ id: d.id, no: d.payment_no, date: isoDay(d.payment_date), payee: d.payee_name, amount: num(d.total_amount) })),
    receipts: receipts.map((d) => ({ id: d.id, no: d.receipt_no, date: isoDay(d.receipt_date), items: [...new Set(d.lines.map((l) => l.item.item_name))].join(", "), qty: d.lines.reduce((s, l) => s + num(l.base_qty), 0) })),
    deliveries: deliveries.map((d) => ({
      id: d.id,
      no: d.no,
      date: isoDay(d.date),
      partner: d.partner,
      items: [...new Set(d.lines.map((l) => label.get(l.itemId) ?? ""))].join(", "),
      qty: d.lines.reduce((s, l) => s + l.qty, 0),
    })),
  };
}

export async function makloonClosePeriodOf(closeId: number): Promise<number | null> {
  return (await prisma.mklClose.findUnique({ where: { id: closeId }, select: { fiscal_period_id: true } }))?.fiscal_period_id ?? null;
}

export async function makloonCloseNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.mklClose.findMany({ where: { id: { in: ids } }, select: { id: true, close_no: true } });
  return new Map(rows.map((r) => [r.id, r.close_no]));
}

// ------------------------------------------------------------------ the close

export type MakloonCloseResult = { ok: true; id?: number; journal?: JournalLineInput[] } | { ok: false; errors: Errors };

/**
 * Closes one period (M16, M17, M22), irreversible. Inside one transaction: the
 * checklist again, the figures from the WIP Akhir typed, the close's rows, per
 * item two value-only rows on its pool (+ modal, − HPP), one journal dated the
 * period's last day, and the period's Makloon lock. `dryRun` returns the journal.
 */
export async function runMakloonClose(
  periodId: number,
  typedRaw: Record<number, string | number | null | undefined>,
  noteRaw: string,
  actorId: number,
  options: { dryRun?: boolean } = {}
): Promise<MakloonCloseResult> {
  const note = String(noteRaw ?? "").trim();
  const row = await prisma.accFiscalPeriod.findUnique({ where: { id: periodId } });
  if (!row) return { ok: false, errors: { _form: "Fiscal period tidak ditemukan." } };
  if (row.makloon_closed_at) return { ok: false, errors: { _form: `${row.period_name} sudah ditutup HPP Makloon.` } };
  const p = periodOf(row);
  const date = isoDay(p.end);
  const typed: Record<number, number | null> = {};
  for (const [g, v] of Object.entries(typedRaw)) {
    const s = String(v ?? "").trim();
    typed[Number(g)] = s === "" ? null : Number(s.replace(/\./g, "").replace(",", "."));
  }
  if (!options.dryRun && !note) return { ok: false, errors: { note: "Catatan Penutupan wajib diisi: dasar angka WIP Akhir." } };
  const period = await checkTransactionDate(date);
  if (!period.ok) return { ok: false, errors: { _form: period.message } };

  return refusable(async () => {
    let id = 0;
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mkl_close'))`;
        await holdPostingPeriod(tx, date);
        const fresh = await tx.accFiscalPeriod.findUniqueOrThrow({ where: { id: periodId }, select: { makloon_closed_at: true } });
        if (fresh.makloon_closed_at) throw new Refused({ _form: `${p.name} sudah ditutup HPP Makloon.` });
        const inputs = await periodInputs(p, tx);
        const f = closeFigures(inputs.groups, inputs.items, inputs.costs, typed);
        const bad = (await checklist(p, f, tx)).find((c) => !c.ok);
        if (bad) throw new Refused({ _form: `${bad.t}: ${bad.d}.` });
        const wipErrors = wipEndErrors(f);
        for (const r of f.rows) if (wipErrors[r.group.id]) throw new Refused({ [`wip.${r.group.id}`]: wipErrors[r.group.id], _form: `${r.group.name}: ${wipErrors[r.group.id]}` });

        const closeDate = p.end;
        const no = await nextDocumentNumber("MKH", closeDate, async (series) => {
          const last = await tx.mklClose.findFirst({ where: { close_no: { startsWith: series } }, orderBy: { close_no: "desc" }, select: { close_no: true } });
          return last?.close_no ?? null;
        });
        const close = await tx.mklClose.create({
          data: {
            close_no: no,
            fiscal_period_id: periodId,
            close_date: closeDate,
            bop_amount: f.bop,
            note: note || "(dry run)",
            closed_by: actorId,
            lines: {
              create: f.rows.map((r) => ({
                hpp_group_id: r.group.id,
                uom_id: r.group.uomId,
                base_wip_open_amount: r.wipOpen,
                base_issued_amount: r.issued,
                base_wip_end_amount: r.wipEnd,
                base_material_amount: r.used,
                base_bop_amount: r.bop,
                base_cost_amount: r.cost,
                produced_qty: r.q,
                opening_qty: r.openQ,
                base_opening_amount: r.openV,
                sold_qty: r.sold,
                base_hpp_amount: r.hpp,
              })),
            },
            costs: { create: f.costs.map((c) => ({ cost_type_id: c.costTypeId, base_amount: c.amount })) },
            items: {
              create: f.items.map((i) => ({
                item_id: i.id,
                hpp_group_id: i.groupId,
                opening_qty: i.openQ,
                base_opening_amount: i.openV,
                produced_qty: i.prod,
                base_cost_amount: i.cost,
                sold_qty: i.sold,
                base_hpp_amount: i.hpp,
                end_qty: i.endQ,
                base_end_amount: i.endV,
              })),
            },
          },
        });
        id = close.id;
        await audit(tx, TABLE, close.id, "TAMBAH", "create", actorId);

        const typeId = await docTypeId(tx, TABLE, NAME);
        const source = { docTypeId: typeId, docId: close.id, no };
        for (const i of f.items) {
          await revaluePool(tx, { itemId: i.id, value: i.cost, date: closeDate, source, actorId, makloonClose: true });
          await revaluePool(tx, { itemId: i.id, value: -i.hpp, date: closeDate, source, actorId, makloonClose: true });
        }
        await assertMakloonPoolsEmptied(tx, f.items.map((i) => i.id));

        const groups = await tx.mklHppGroup.findMany({ where: { id: { in: f.rows.map((r) => r.group.id) } }, select: { id: true, wip_account_id: true, hpp_account_id: true } });
        const acc = new Map(groups.map((g) => [g.id, g]));
        const bopAccount = (await fallbackAccounts(["makloon_bop_applied_account"] as const)).makloon_bop_applied_account;
        const fallback = (await fallbackAccounts(["inventory_account"] as const)).inventory_account;
        const byCategory = await accountsForItems(f.items.map((i) => i.id), tx);
        const currencyId = await baseCurrencyId(tx);
        const lines: JournalLineInput[] = [];
        const add = (accountId: number, amount: number, description: string) => {
          if (!amount) return;
          lines.push({ accountId, currencyId, rate: 1, debit: amount > 0 ? amount : 0, credit: amount < 0 ? -amount : 0, description });
        };
        const inventoryOf = (itemId: number) => (byCategory.get(itemId)?.inventory ?? fallback)!;
        const perAccount = (k: "cost" | "hpp") => {
          const m = new Map<number, number>();
          for (const i of f.items) m.set(inventoryOf(i.id), (m.get(inventoryOf(i.id)) ?? 0) + i[k]);
          return m;
        };
        for (const [a, v] of perAccount("cost")) add(a, v, `${no} · Biaya produksi makloon ${p.name}`);
        for (const r of f.rows) add(acc.get(r.group.id)!.wip_account_id, -r.used, `${no} · Bahan terpakai ${r.group.name} ${p.name}`);
        if (f.bop) add(bopAccount!, -f.bop, `${no} · BOP Makloon ${p.name}`);
        for (const r of f.rows) add(acc.get(r.group.id)!.hpp_account_id, r.hpp, `${no} · HPP ${r.group.name} ${p.name}`);
        for (const [a, v] of perAccount("hpp")) add(a, -v, `${no} · Barang jadi terjual ${p.name}`);
        if (lines.length) {
          const journal = await postJournal(tx, { description: `${NAME} ${p.name}`, sourceDocTypeId: typeId, sourceDocId: close.id, postingDate: closeDate, actorId, lines });
          await tx.mklClose.update({ where: { id: close.id }, data: { journal_id: journal.id } });
        }
        const costAccounts = (await tx.mklCostType.findMany({ select: { expense_account_id: true } })).map((c) => c.expense_account_id);
        await lockMakloonPeriod(tx, periodId, [...costAccounts, ...groups.map((g) => g.wip_account_id), ...(bopAccount ? [bopAccount] : [])], actorId);
        if (options.dryRun) throw new PostingDryRun(lines);
      },
      { timeout: 60_000 }
    );
    return { ok: true as const, id };
  });
}

/** Why a fiscal year may not close: a period of it with Makloon activity is not closed HPP Makloon. Composed by the year-end closing's caller. */
export async function unclosedMakloonPeriodRefusal(fiscalYearId: number): Promise<string | null> {
  const rows = await prisma.accFiscalPeriod.findMany({ where: { fiscal_year_id: fiscalYearId, makloon_closed_at: null }, orderBy: { start_date: "asc" } });
  if (!rows.length) return null;
  const periods = rows.map(periodOf);
  const days = await activeDays(periods[0].start, periods[periods.length - 1].end, prisma);
  const open = periods.find((p) => within(p, days));
  return open ? `Fiscal period ${open.name} belum ditutup HPP Makloon.` : null;
}

/** The close's journal by dry run, for its confirmation (P103). */
export async function makloonClosePreview(periodId: number, typed: Record<number, string | number | null | undefined>, actorId: number): Promise<JournalPreviewResult> {
  const r = await runMakloonClose(periodId, typed, "", actorId, { dryRun: true });
  return r.ok ? { ok: true, lines: await describeJournalLines(r.journal ?? []) } : r;
}
