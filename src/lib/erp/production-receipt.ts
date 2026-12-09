import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { holdProductionPeriod } from "./production-period";
import { HandoverRefusal, deliver, type HandoverMessage } from "./handover";
import { Refused, asDate, docTypeId, isoDay, nextDailyNumber, refusable, unitSeries } from "./production-doc";
import { enterProduction, issueJob, jobsByIds, registerReceivedStock, stampReceived } from "./production-ledger";
import type { ProductionReceiptPurpose, ProductionReceiptStatus } from "./production-handover-shape";

/**
 * The Production Receipt (P317, P341): goods coming into production. Its tables are
 * `prd_receipt` and `prd_receipt_line`; the shipment it takes waits in
 * `connect_log_stock_issue(_line)`, which the ERP's Kirim writes and nothing here changes.
 *
 * The Unit makes it from one waiting shipment, whole (C-4, K4): a Draft names the
 * shipment and its day. **Terima** registers each No. Stok in Produksi's register, locks
 * the Standard Cost and the segment active that day (P347),
 * puts it in the Unit's Persiapan at the value the warehouse froze — bahan under a
 * No. Job of its own (W98), bahan penolong under none — with no journal (the value
 * became WIP at Kirim), and tells the ERP, which marks its Stock Issue Diterima.
 */

type Tx = Prisma.TransactionClient;
type Result = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };

async function audit(tx: Tx, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await tx.auditLog.create({ data: { entity_key: "prd_receipt", row_id: id, action, event, by } });
}

const purposeOf = (p: string): ProductionReceiptPurpose => (p === "auxiliary_issue" ? "auxiliary_issue" : "production_issue");

/** The ERP sent goods to a Unit: they wait in Produksi's connector. Said twice, it makes nothing new. */
export async function takeIssueSent(tx: Tx, m: Extract<HandoverMessage, { type: "IssueSent" }>): Promise<void> {
  if (await tx.connectLogStockIssue.findUnique({ where: { issue_no: m.no }, select: { id: true } })) return;
  const [unit, warehouse, line] = await Promise.all([
    tx.connectRefUnit.findUnique({ where: { unit_code: m.unitCode }, select: { id: true } }),
    tx.connectRefWarehouse.findUnique({ where: { warehouse_code: m.warehouseCode }, select: { id: true } }),
    m.lineCode ? tx.connectPrdLine.findUnique({ where: { line_code: m.lineCode }, select: { id: true } }) : null,
  ]);
  if (!unit) throw new HandoverRefusal(`Unit ${m.unitLabel} tidak dikenal di Produksi.`);
  if (!warehouse) throw new HandoverRefusal(`Gudang ${m.warehouseCode} tidak dikenal di Produksi.`);
  if (m.lineCode && !line) throw new HandoverRefusal(`Line ${m.lineCode} tidak dikenal di Produksi.`);
  const items = new Map((await tx.connectMItem.findMany({ where: { item_code: { in: m.lines.map((l) => l.itemCode) } }, select: { id: true, item_code: true } })).map((i) => [i.item_code, i.id]));
  for (const l of m.lines) if (!items.has(l.itemCode)) throw new HandoverRefusal(`Barang No. Stok ${l.trackingNo} tidak dikenal di Produksi.`);
  await tx.connectLogStockIssue.create({
    data: {
      issue_no: m.no,
      purpose: m.purpose,
      issue_date: asDate(m.date),
      unit_id: unit.id,
      warehouse_id: warehouse.id,
      line_id: line?.id ?? null,
      note: m.note,
      lines: {
        create: m.lines.map((l, n) => ({
          seq: n + 1,
          item_id: items.get(l.itemCode)!,
          tracking_no: l.trackingNo,
          expiry_date: l.expiry ? asDate(l.expiry) : null,
          base_qty: l.qty,
          base_cost_amount: l.value,
        })),
      },
    },
  });
}

export type ProductionReceiptInput = { source_id: number | string; receipt_date: string; note?: string | null };

const today = () => isoDay(new Date());

async function nextNo(tx: Tx, series: string) {
  const row = await tx.prdReceipt.findFirst({ where: { receipt_no: { startsWith: series } }, orderBy: { receipt_no: "desc" }, select: { receipt_no: true } });
  return nextDailyNumber(series, row?.receipt_no ?? null);
}

/** A Draft from one waiting shipment, whole. */
export async function createProductionReceipt(input: ProductionReceiptInput, actorId: number): Promise<Result> {
  const sourceId = Number(input.source_id) || 0;
  const date = String(input.receipt_date ?? "");
  const shipment = await prisma.connectLogStockIssue.findUnique({ where: { id: sourceId }, include: { unit: true, receipts: { where: { status: { not: "Cancelled" } }, select: { id: true } } } });
  if (!shipment) return { ok: false, errors: { source_id: "Pilih kiriman yang menunggu." } };
  if (shipment.receipts.length) return { ok: false, errors: { source_id: `Kiriman ${shipment.issue_no} sudah dibuatkan Production Receipt.` } };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, errors: { receipt_date: "Isi tanggal terima." } };
  if (date < isoDay(shipment.issue_date)) return { ok: false, errors: { receipt_date: "Tanggal terima tidak boleh sebelum tanggal kirim." } };
  if (date > today()) return { ok: false, errors: { receipt_date: "Tanggal terima tidak boleh di masa depan." } };
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      const row = await tx.prdReceipt.create({
        data: {
          receipt_no: await nextNo(tx, unitSeries("PRC", shipment.unit.unit_label, asDate(date))),
          connect_log_stock_issue_id: shipment.id,
          unit_id: shipment.unit_id,
          receipt_date: asDate(date),
          note: String(input.note ?? "").trim() || null,
          created_by: actorId,
        },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return { ok: true as const, id: row.id, no: row.receipt_no };
    })
  );
}

/** Terima, by the Unit. */
export async function receiveProductionReceipt(id: number, actorId: number): Promise<Result> {
  const r = await prisma.prdReceipt.findUnique({ where: { id }, include: { shipment: { include: { lines: { orderBy: { seq: "asc" } } } } } });
  if (!r) return { ok: false, errors: { _form: "Dokumen tidak ditemukan." } };
  if (r.status !== "Draft") return { ok: false, errors: { _form: "Dokumen ini sudah diterima atau dibatalkan. Muat ulang." } };
  const day = isoDay(r.receipt_date);
  if (day > today()) return { ok: false, errors: { _form: "Tanggal terima di masa depan: Terima pada hari itu atau sesudahnya." } };
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, day);
      const date = r.receipt_date;
      const done = await tx.prdReceipt.updateMany({ where: { id, status: "Draft" }, data: { status: "Received", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Dokumen ini berubah saat diproses. Muat ulang." });
      const source = { docTypeId: await docTypeId(tx, "prd_receipt"), docId: id, no: r.receipt_no };
      const auxiliary = r.shipment.purpose === "auxiliary_issue";
      for (const l of r.shipment.lines) {
        const tracking = await registerReceivedStock(tx, { trackingNo: l.tracking_no, itemId: l.item_id, expiry: l.expiry_date, date, sourceNo: r.receipt_no, actorId });
        // The No. Stok takes the Line its Stock Issue named and the routings active the day it comes in (Line-Rate-Plan §3.1).
        if (!auxiliary) {
          if (!r.shipment.line_id) throw new Refused({ _form: `Stock Issue ${r.shipment.issue_no} tidak menyebut Line.` });
          await stampReceived(tx, { lotId: tracking.id, lineId: r.shipment.line_id, date, actorId });
        }
        const job = auxiliary ? null : await issueJob(tx, { unitId: r.unit_id, lotId: tracking.id, date, source, actorId });
        const entered = await enterProduction(tx, { jobId: job?.id ?? null, lotId: tracking.id, itemId: l.item_id, unitId: r.unit_id, baseQty: l.base_qty, value: l.base_cost_amount, auxiliary, date, source, actorId });
        await tx.prdReceiptLine.create({ data: { receipt_id: id, connect_log_stock_issue_line_id: l.id, tracking_id: tracking.id, job_id: job?.id ?? null, bucket_id: entered.bucketId } });
      }
      await deliver(tx, { type: "IssueReceived", no: r.shipment.issue_no, receiptNo: r.receipt_no, date: day }, actorId);
      await audit(tx, id, "UPDATE", "receive", actorId);
      return { ok: true as const, id, no: r.receipt_no };
    })
  );
}

/** Batalkan a Draft: the shipment waits again. */
export async function cancelProductionReceipt(id: number, reason: string, actorId: number): Promise<Result> {
  const why = reason.trim();
  if (!why) return { ok: false, errors: { reason: "Isi alasan pembatalan." } };
  const done = await prisma.prdReceipt.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
  if (done.count !== 1) return { ok: false, errors: { _form: "Hanya Draft yang dapat dibatalkan. Muat ulang." } };
  await audit(prisma, id, "UPDATE", "cancel", actorId);
  const r = await prisma.prdReceipt.findUniqueOrThrow({ where: { id }, select: { receipt_no: true } });
  return { ok: true, id, no: r.receipt_no };
}

// -------------------------------------------------------------------- reads

/** One shipment line, read: what the warehouse sent. No value on a Produksi screen (P275). */
export type ShipmentLine = { lineNo: number; lotNo: string; itemLabel: string; itemName: string; uomLabel: string; qty: number; jobNo: string | null };

/** A shipment waiting in the connector, or the one a receipt takes. */
export type Shipment = {
  id: number;
  no: string;
  purpose: ProductionReceiptPurpose;
  date: string;
  unitId: number;
  unitLabel: string;
  warehouseName: string;
  note: string | null;
  lines: ShipmentLine[];
};

const SHIPMENT_INCLUDE = { unit: true, warehouse: true, lines: { orderBy: { seq: "asc" as const }, include: { item: { include: { base_uom: true } } } } };
type ShipmentRow = Prisma.ConnectLogStockIssueGetPayload<{ include: typeof SHIPMENT_INCLUDE }>;

const shipmentOf = (s: ShipmentRow): Shipment => ({
  id: s.id,
  no: s.issue_no,
  purpose: purposeOf(s.purpose),
  date: isoDay(s.issue_date),
  unitId: s.unit_id,
  unitLabel: s.unit.unit_label,
  warehouseName: s.warehouse.warehouse_name,
  note: s.note,
  lines: s.lines.map((l) => ({ lineNo: l.seq, lotNo: l.tracking_no, itemLabel: l.item.item_label, itemName: l.item.item_name, uomLabel: l.item.base_uom.uom_label, qty: l.base_qty.toNumber(), jobNo: null })),
});

/** What waits for a Unit's Production Receipt: shipments with no live receipt. `units`: the actor's, or null for all. */
export async function waitingShipments(units: number[] | null = null): Promise<Shipment[]> {
  const rows = await prisma.connectLogStockIssue.findMany({
    where: { receipts: { none: { status: { not: "Cancelled" } } }, ...(units ? { unit_id: { in: units } } : {}) },
    orderBy: [{ issue_date: "asc" }, { id: "asc" }],
    include: SHIPMENT_INCLUDE,
  });
  return rows.map(shipmentOf);
}

export async function getShipment(id: number): Promise<Shipment | null> {
  const s = await prisma.connectLogStockIssue.findUnique({ where: { id }, include: SHIPMENT_INCLUDE });
  return s ? shipmentOf(s) : null;
}

export type ProductionReceiptRow = {
  id: number;
  no: string;
  purpose: ProductionReceiptPurpose;
  date: string;
  status: ProductionReceiptStatus;
  unitId: number;
  unitLabel: string;
  warehouseName: string;
  lines: number;
};

/** `units`: the actor's (P260), or null for all. */
export async function listProductionReceipts(units: number[] | null = null): Promise<ProductionReceiptRow[]> {
  const rows = await prisma.prdReceipt.findMany({
    where: units ? { unit_id: { in: units } } : undefined,
    orderBy: [{ receipt_date: "desc" }, { id: "desc" }],
    include: { unit: true, shipment: { include: { warehouse: true, _count: { select: { lines: true } } } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.receipt_no,
    purpose: purposeOf(r.shipment.purpose),
    date: isoDay(r.receipt_date),
    status: r.status,
    unitId: r.unit_id,
    unitLabel: r.unit.unit_label,
    warehouseName: r.shipment.warehouse.warehouse_name,
    lines: r.shipment._count.lines,
  }));
}

export type ProductionReceiptView = ProductionReceiptRow & {
  shipmentNo: string;
  sentDate: string;
  note: string | null;
  statusReason: string | null;
  items: ShipmentLine[];
};

export async function getProductionReceipt(id: number): Promise<ProductionReceiptView | null> {
  const r = await prisma.prdReceipt.findUnique({ where: { id }, include: { unit: true, lines: true, shipment: { include: SHIPMENT_INCLUDE } } });
  if (!r) return null;
  const s = shipmentOf(r.shipment);
  const jobs = await jobsByIds(r.lines.flatMap((l) => (l.job_id ? [l.job_id] : [])));
  const jobOf = new Map(r.lines.map((l) => [l.connect_log_stock_issue_line_id, l.job_id ? (jobs.get(l.job_id)?.no ?? null) : null]));
  return {
    id: r.id,
    no: r.receipt_no,
    purpose: s.purpose,
    date: isoDay(r.receipt_date),
    status: r.status,
    unitId: r.unit_id,
    unitLabel: r.unit.unit_label,
    warehouseName: s.warehouseName,
    lines: s.lines.length,
    shipmentNo: s.no,
    sentDate: s.date,
    note: r.note,
    statusReason: r.status_reason,
    items: r.shipment.lines.map((l, i) => ({ ...s.lines[i], jobNo: jobOf.get(l.id) ?? null })),
  };
}

/** The Unit a receipt goes to: Terima is that Unit's (P260). */
export async function productionReceiptUnit(id: number): Promise<number | null> {
  return (await prisma.prdReceipt.findUnique({ where: { id }, select: { unit_id: true } }))?.unit_id ?? null;
}

/** The Unit a waiting shipment goes to. */
export async function shipmentUnit(id: number): Promise<number | null> {
  return (await prisma.connectLogStockIssue.findUnique({ where: { id }, select: { unit_id: true } }))?.unit_id ?? null;
}

export async function productionReceiptNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdReceipt.findMany({ where: { id: { in: ids } }, select: { id: true, receipt_no: true } });
  return new Map(rows.map((r) => [r.id, r.receipt_no]));
}

/** Buat and Terima at once for the shipment of a Stock Issue: what the form's Simpan & Terima does, for scripts and tests. */
export async function takeInShipment(issueNo: string, actorId: number, date = today()): Promise<Result> {
  const s = await prisma.connectLogStockIssue.findUnique({ where: { issue_no: issueNo }, select: { id: true } });
  if (!s) return { ok: false, errors: { _form: `Kiriman ${issueNo} tidak ditemukan di Produksi.` } };
  const made = await createProductionReceipt({ source_id: s.id, receipt_date: date }, actorId);
  return made.ok ? receiveProductionReceipt(made.id, actorId) : made;
}
