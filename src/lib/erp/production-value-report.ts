import "server-only";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { formatQty } from "@/lib/format";
import { finishGoodsIssues } from "./production-issue";
import { partaiLineType } from "./production-ledger";
import { processText, round6, wipBalanceReport, type ProductionItemRef, type WipFilter, type WipRow } from "./production-report";

/**
 * The value reports of production (P436): **Kartu Partai**, **Kartu Nilai
 * Produksi** and **Saldo Nilai Produksi**, for finance beside the quantity
 * reports of the floor. Every figure is a sum of `prd_ledger`; other tables give
 * names only. A document writes the goods it takes and the goods it makes as
 * separate rows, so what it did to a partai or a No. Stok is their net: a rate
 * charged is value without quantity, a loss is quantity without value.
 */

const iso = (d: Date) => d.toISOString().slice(0, 10);
const num = (d: Prisma.Decimal | null | undefined) => (d ? d.toNumber() : 0);
const uniq = <T,>(rows: (T | null | undefined)[]) => [...new Set(rows.filter((x): x is T => x != null))];

export type ValueSource = { table: string; id: number; no: string };

/** What each document that works goods is called where its row names no process. */
const WORK_DOCS: Record<string, string> = { prd_grading: "Grading", prd_assign: "Assign", prd_cleaning: "Cabut", prd_mixing: "Mixing", prd_job_order: "Job Order", prd_packing: "Packing" };

async function docTables() {
  const rows = await prisma.sysDocType.findMany({ where: { doc_table: { startsWith: "prd_" } }, select: { id: true, doc_table: true } });
  const byId = new Map(rows.map((d) => [d.id, d.doc_table]));
  // -1 names no document: a table that is not registered matches nothing.
  return { nameOf: (id: number) => byId.get(id) ?? "", idOf: (table: string) => rows.find((d) => d.doc_table === table)?.id ?? -1 };
}

// ---------------------------------------------------- Saldo Nilai Produksi

export type WipValueRow = WipRow & { value: number };

/** Saldo Produksi's rows with the value each holds; goods worth nothing (BJL) hold none and are Saldo Produksi's. */
export async function wipValueReport(asOf: string, f: WipFilter): Promise<WipValueRow[]> {
  const rows = await wipBalanceReport(asOf, f);
  if (!rows.length) return [];
  const sums = await prisma.prdLedger.groupBy({
    by: ["bucket_id"],
    where: { bucket_id: { in: rows.map((r) => r.bucketId) }, posting_date: { lte: new Date(`${asOf}T00:00:00Z`) } },
    _sum: { value_change: true },
  });
  const valueOf = new Map(sums.map((s) => [s.bucket_id, num(s._sum.value_change)]));
  return rows.map((r) => ({ ...r, value: valueOf.get(r.bucketId) ?? 0 })).filter((r) => r.value);
}

// ------------------------------------------------------------ Kartu Partai

export type PartaiCard = {
  id: number;
  no: string;
  /** `Persiapan`, or `Lanjutan <line>`. */
  kind: string;
  uomLabel: string;
  running: boolean;
  /** What is held now plus what left as a result (Packing, Finish Goods, the Mixing that ends a Persiapan). */
  qty: number;
  value: number;
};

export type PartaiEntry = {
  id: number;
  date: string;
  source: ValueSource;
  text: string;
  unitLabel: string;
  jobs: string[];
  lots: string[];
  /** Signed. */
  qty: number;
  value: number;
  /** The partai after this row. */
  qtyAfter: number;
  valueAfter: number;
};

/**
 * The partai that moved in the range, each at what it is worth on its last day.
 * Its life ends in Packing: what Packing made carries the partai's name but is
 * another product, and BJL names the partai while belonging to its losses.
 */
export async function partaiCards(partaiIds: number[], range: { from: string; to: string }): Promise<PartaiCard[]> {
  const docs = await docTables();
  const packing = docs.idOf("prd_packing");
  const issue = docs.idOf("prd_issue");
  const sent = await prisma.prdLedger.findMany({
    where: { source_doc_type_id: issue, partai_id: partaiIds.length ? { in: partaiIds } : { not: null }, posting_date: { lte: new Date(`${range.to}T00:00:00Z`) } },
    distinct: ["source_doc_id"],
    select: { source_doc_id: true },
  });
  // -1 names no document: an empty list would not be valid SQL.
  const finished = [-1, ...(await finishGoodsIssues(sent.map((s) => s.source_doc_id)))];
  const rows = await prisma.$queryRaw<{ id: number; partai_no: string; line_type: string; line_label: string; uom: string; held_qty: Prisma.Decimal; held_value: Prisma.Decimal; out_qty: Prisma.Decimal; out_value: Prisma.Decimal }[]>`
    WITH d AS (
      SELECT l.partai_id, l.source_doc_type_id AS t, l.source_doc_id AS doc, SUM(l.qty_change) AS q, SUM(l.value_change) AS v,
             bool_or(l.movement = 'Produced') AS made, MAX(l.posting_date) AS last, MIN(u.uom_label) AS uom
        FROM prd_ledger l JOIN connect_m_item i ON i.id = l.item_id JOIN connect_ref_uom u ON u.id = i.base_uom_id
       WHERE l.partai_id IS NOT NULL AND l.posting_date <= ${range.to}::date AND NOT i.is_bjl
         ${partaiIds.length ? Prisma.sql`AND l.partai_id IN (${Prisma.join(partaiIds)})` : Prisma.empty}
         AND NOT EXISTS (SELECT 1 FROM prd_ledger p WHERE p.tracking_id = l.tracking_id AND p.movement = 'Produced' AND p.source_doc_type_id = ${packing})
       GROUP BY 1, 2, 3),
    r AS (
      SELECT d.*, p.partai_no, p.partai_date, ln.line_type::text AS line_type, ln.line_label,
             (d.t = ${packing}
              OR (d.t = ${docs.idOf("prd_mixing")} AND NOT d.made AND ln.line_type = 'Start')
              OR (d.t = ${issue} AND d.doc IN (${Prisma.join(finished)}))) AS result
        FROM d JOIN prd_partai p ON p.id = d.partai_id JOIN connect_prd_line ln ON ln.id = p.line_id)
    SELECT partai_id AS id, partai_no, line_type, line_label, MIN(uom) AS uom, SUM(q) AS held_qty, SUM(v) AS held_value,
           COALESCE(-SUM(q) FILTER (WHERE result), 0) AS out_qty, COALESCE(-SUM(v) FILTER (WHERE result), 0) AS out_value
      FROM r GROUP BY partai_id, partai_no, partai_date, line_type, line_label
     ${partaiIds.length ? Prisma.empty : Prisma.sql`HAVING MAX(last) >= ${range.from}::date`}
     ORDER BY partai_date, partai_id`;
  return rows.map((r) => ({
    id: r.id,
    no: r.partai_no,
    kind: r.line_type === "Start" ? "Persiapan" : `Lanjutan ${r.line_label}`,
    uomLabel: r.uom,
    running: num(r.held_qty) > 0,
    qty: round6(num(r.held_qty) + num(r.out_qty)),
    value: num(r.held_value) + num(r.out_value),
  }));
}

/**
 * A partai's history up to a date. A row is one document and No. Job; Mixing and
 * Job Order rewrite the No. Job, so theirs is one row. A Grading or Mixing does
 * two things — it charges its rate and it loses quantity — and gets a row for
 * each. The loss is one per document, whose BJL are read by the document: one
 * document holds one partai.
 */
export async function partaiEntries(partaiId: number, to: string): Promise<PartaiEntry[]> {
  const [docs, lineType, all] = await Promise.all([
    docTables(),
    partaiLineType(partaiId),
    // shortcut: a partai's whole life is read at once; page it if one ever holds tens of thousands of rows.
    prisma.prdLedger.findMany({
      where: { partai_id: partaiId, posting_date: { lte: new Date(`${to}T00:00:00Z`) } },
      orderBy: [{ posting_date: "asc" }, { id: "asc" }],
      include: {
        item: { select: { is_bjl: true, base_uom: { select: { uom_label: true } } } },
        unit: { select: { unit_label: true } },
        job: { select: { job_no: true } },
        tracking: { select: { tracking_no: true } },
        bucket: { select: { step: { select: { process: true } } } },
      },
    }),
  ]);
  if (!lineType) return [];
  const packing = docs.idOf("prd_packing");
  const packed = new Set(all.filter((r) => r.movement === "Produced" && r.source_doc_type_id === packing).map((r) => r.tracking_id));
  const own = all.filter((r) => !r.item.is_bjl && !packed.has(r.tracking_id));
  type Row = (typeof own)[number];
  const sum = (rows: Row[], f: (r: Row) => Prisma.Decimal) => round6(rows.reduce((s, r) => s + num(f(r)), 0));

  const [bjl, finished] = await Promise.all([
    prisma.prdLedger.findMany({
      where: { source_doc_type_id: { in: [docs.idOf("prd_grading"), docs.idOf("prd_mixing")] }, source_doc_id: { in: uniq(own.map((r) => r.source_doc_id)) }, movement: "Produced", item: { is_bjl: true } },
      select: { source_doc_type_id: true, source_doc_id: true, qty_change: true },
    }),
    finishGoodsIssues(uniq(own.filter((r) => r.source_doc_type_id === docs.idOf("prd_issue")).map((r) => r.source_doc_id))),
  ]);

  const groups = new Map<string, Row[]>();
  for (const r of own) {
    const perJob = !["prd_mixing", "prd_job_order", "prd_packing", "prd_line_transfer", "prd_receipt"].includes(docs.nameOf(r.source_doc_type_id));
    const key = [r.source_doc_type_id, r.source_doc_id, iso(r.posting_date), perJob ? r.job_id : ""].join("|");
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  type Draft = Omit<PartaiEntry, "qtyAfter" | "valueAfter">;
  const out: (Draft & { doc: string })[] = [];
  const losses = new Map<string, Draft & { doc: string; uom: string; key: [number, number] }>();
  for (const g of groups.values()) {
    const first = g[0];
    const table = docs.nameOf(first.source_doc_type_id);
    const qty = sum(g, (r) => r.qty_change);
    const value = sum(g, (r) => r.value_change);
    const consumed = g.filter((r) => r.movement === "Consumed");
    const produced = g.filter((r) => r.movement === "Produced");
    const uom = first.item.base_uom.uom_label;
    const taken = `${formatQty(-sum(consumed, (r) => r.qty_change))} ${uom}`;
    const process = processText(consumed.find((r) => r.bucket.step)?.bucket.step?.process) ?? WORK_DOCS[table];
    const work = table !== "prd_packing" && table in WORK_DOCS;
    const failed = table === "prd_qc_check" && produced.some((r) => r.stage === "Preparation");
    // Moving to another stage or Unit changes neither figure; a QC that failed is why the next cost comes.
    if (!work && !failed && !qty && !value) continue;
    const text = failed
      ? `QC tidak lolos ${taken}`
      : g.some((r) => r.movement === "Issued")
        ? "Dari gudang"
        : table === "prd_line_transfer"
          ? "Transfer Line"
          : table === "prd_issue"
            ? finished.has(first.source_doc_id) ? "Ke Finish Goods" : "Keluar produksi"
            : table === "prd_packing"
              ? "Ke Packing"
              : work && !produced.length
                ? table === "prd_mixing" && lineType === "Start" ? "Dilebur di Mixing" : `${process}: semua hasil BJL`
                : work ? `${process} ${taken}` : "";
    const named = table === "prd_mixing" || !produced.length ? g : produced;
    const row = {
      id: first.id,
      doc: `${first.source_doc_type_id}|${first.source_doc_id}|${iso(first.posting_date)}`,
      date: iso(first.posting_date),
      source: { table, id: first.source_doc_id, no: first.source_no },
      text,
      unitLabel: first.unit.unit_label,
      jobs: uniq(named.map((r) => r.job?.job_no)),
      lots: uniq((produced.length ? produced : g).map((r) => r.tracking.tracking_no)),
      qty,
      value,
    };
    if (!work || !produced.length || !qty) {
      out.push(row);
      continue;
    }
    out.push({ ...row, qty: 0 });
    const loss = losses.get(row.doc);
    if (loss) Object.assign(loss, { qty: round6(loss.qty + qty), jobs: uniq([...loss.jobs, ...row.jobs]), lots: uniq([...loss.lots, ...row.lots]) });
    else losses.set(row.doc, { ...row, value: 0, uom, key: [first.source_doc_type_id, first.source_doc_id] });
  }
  for (const { uom, key, ...loss } of losses.values()) {
    const asBjl = round6(bjl.filter((b) => b.source_doc_type_id === key[0] && b.source_doc_id === key[1]).reduce((s, b) => s + num(b.qty_change), 0));
    const lost = round6(-loss.qty - asBjl);
    const part = (label: string, n: number) => (n ? [`${label} ${formatQty(n)} ${uom}`] : []);
    // A row of its own, after the last charge of its document; its id is negative so it never meets a ledger row's.
    out.splice(out.findLastIndex((r) => r.doc === loss.doc) + 1, 0, { ...loss, id: -loss.id, text: [...part("Susut", lost), ...part("BJL", asBjl)].join(" · ") });
  }
  let qtyAfter = 0;
  let valueAfter = 0;
  return out.map(({ id, date, source, text, unitLabel, jobs, lots, ...r }) => ({ id, date, source, text, unitLabel, jobs, lots, qty: r.qty, value: r.value, qtyAfter: (qtyAfter = round6(qtyAfter + r.qty)), valueAfter: (valueAfter = round6(valueAfter + r.value)) }));
}

// ---------------------------------------------------- Kartu Nilai Produksi

export type ProductionValueCard = {
  id: number;
  no: string;
  item: ProductionItemRef;
  openingQty: number;
  openingValue: number;
  valueIn: number;
  valueOut: number;
  closingValue: number;
  entryCount: number;
};

export type ProductionValueEntry = {
  id: number;
  date: string;
  source: ValueSource;
  text: string;
  unit: { label: string; name: string };
  partai: { id: number; no: string } | null;
  jobNo: string | null;
  qty: number;
  value: number;
};

const VALUE_CARD_LIMIT = 300;

/** A card per No. Stok, gathered under its item. Goods worth nothing (BJL) and bahan penolong come only when their number is asked for. */
export async function productionValueCards(f: { itemIds: number[]; lotIds: number[] }, range: { from: string; to: string }): Promise<{ cards: ProductionValueCard[]; truncated: boolean }> {
  const qc = (await docTables()).idOf("prd_qc_check");
  const typed = f.lotIds.length > 0;
  const rows = await prisma.$queryRaw<
    { id: number; tracking_no: string; item_id: number; item_label: string; item_name: string; uom_label: string; opening_qty: Prisma.Decimal; opening_value: Prisma.Decimal; value_in: Prisma.Decimal; value_out: Prisma.Decimal; closing_value: Prisma.Decimal; n: bigint }[]
  >`
    WITH e AS (
      SELECT l.tracking_id, l.item_id, l.posting_date, SUM(l.qty_change) AS q, SUM(l.value_change) AS v,
             bool_or(l.source_doc_type_id = ${qc} AND l.movement = 'Produced' AND l.stage = 'Preparation') AS failed
        FROM prd_ledger l ${typed ? Prisma.empty : Prisma.sql`JOIN prd_balance b ON b.id = l.bucket_id AND NOT b.auxiliary`}
       WHERE l.posting_date <= ${range.to}::date
         ${f.itemIds.length ? Prisma.sql`AND l.item_id IN (${Prisma.join(f.itemIds)})` : Prisma.empty}
         ${typed ? Prisma.sql`AND l.tracking_id IN (${Prisma.join(f.lotIds)})` : Prisma.empty}
       GROUP BY l.tracking_id, l.item_id, l.source_doc_type_id, l.source_doc_id, l.posting_date),
    c AS (
      SELECT tracking_id, item_id,
             COALESCE(SUM(q) FILTER (WHERE posting_date < ${range.from}::date), 0) AS opening_qty,
             COALESCE(SUM(v) FILTER (WHERE posting_date < ${range.from}::date), 0) AS opening_value,
             COALESCE(SUM(GREATEST(v, 0)) FILTER (WHERE posting_date >= ${range.from}::date), 0) AS value_in,
             COALESCE(SUM(GREATEST(-v, 0)) FILTER (WHERE posting_date >= ${range.from}::date), 0) AS value_out,
             SUM(v) AS closing_value,
             COUNT(*) FILTER (WHERE posting_date >= ${range.from}::date AND (q <> 0 OR v <> 0 OR failed)) AS n
        FROM e GROUP BY tracking_id, item_id)
    SELECT c.*, t.id, t.tracking_no, i.item_label, i.item_name, u.uom_label
      FROM c JOIN prd_tracking t ON t.id = c.tracking_id JOIN connect_m_item i ON i.id = c.item_id JOIN connect_ref_uom u ON u.id = i.base_uom_id
     WHERE ${typed ? Prisma.sql`c.n > 0 OR c.opening_qty <> 0` : Prisma.sql`c.opening_value <> 0 OR c.value_in <> 0`}
     ORDER BY i.item_label, i.id, t.id LIMIT ${VALUE_CARD_LIMIT + 1}`;
  return {
    truncated: rows.length > VALUE_CARD_LIMIT,
    cards: rows.slice(0, VALUE_CARD_LIMIT).map((r) => ({
      id: r.id,
      no: r.tracking_no,
      item: { id: r.item_id, label: r.item_label, name: r.item_name, uomLabel: r.uom_label },
      openingQty: num(r.opening_qty),
      openingValue: num(r.opening_value),
      valueIn: num(r.value_in),
      valueOut: num(r.value_out),
      closingValue: num(r.closing_value),
      entryCount: Number(r.n),
    })),
  };
}

/** A No. Stok's rows over a range, one per document and day. Moving to another stage or Unit changes neither figure and is left out. */
export async function productionValueEntries(lotId: number, range: { from: string; to: string }): Promise<ProductionValueEntry[]> {
  const [docs, rows] = await Promise.all([
    docTables(),
    prisma.prdLedger.findMany({
      where: { tracking_id: lotId, posting_date: { gte: new Date(`${range.from}T00:00:00Z`), lte: new Date(`${range.to}T00:00:00Z`) } },
      orderBy: [{ posting_date: "asc" }, { id: "asc" }],
      include: {
        unit: { select: { unit_label: true, unit_name: true } },
        partai: { select: { id: true, partai_no: true } },
        job: { select: { job_no: true } },
        bucket: { select: { step: { select: { process: true } } } },
      },
    }),
  ]);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = [r.source_doc_type_id, r.source_doc_id, iso(r.posting_date)].join("|");
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].flatMap((g) => {
    const first = g[0];
    const table = docs.nameOf(first.source_doc_type_id);
    const has = (m: string) => g.some((r) => r.movement === m);
    const qty = round6(g.reduce((s, r) => s + num(r.qty_change), 0));
    const value = round6(g.reduce((s, r) => s + num(r.value_change), 0));
    const failed = table === "prd_qc_check" && g.some((r) => r.movement === "Produced" && r.stage === "Preparation");
    if (!qty && !value && !failed) return [];
    const process = table === "prd_line_transfer" ? "Transfer Line" : (WORK_DOCS[table] ?? "");
    const text = failed ? "QC tidak lolos" : has("Issued") ? "Dari gudang" : has("Released") ? "Ke gudang" : !qty ? process : qty > 0 ? `Hasil ${process}` : `Dipakai ${process}`;
    return [
      {
        id: first.id,
        date: iso(first.posting_date),
        source: { table, id: first.source_doc_id, no: first.source_no },
        text,
        unit: { label: first.unit.unit_label, name: first.unit.unit_name },
        partai: first.partai ? { id: first.partai.id, no: first.partai.partai_no } : null,
        jobNo: first.job?.job_no ?? null,
        qty,
        value,
      },
    ];
  });
}
