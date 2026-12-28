import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber, taxSeriesPrefix } from "./document-number";
import { formatQty } from "@/lib/format";
import { BASE_CURRENCY_LABEL } from "./currency";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { customerOrderNumbersByIds } from "./customer-order";
import {
  customerOrderIdsOfDeliveryOrders,
  deliveryOrderIdsOfCustomerOrders,
  deliveryNoteSources,
  lockDeliveryOrderScope,
  recordDeliveryOrderDelivery,
  type DeliveryNoteSource,
  type DeliveryNoteSourceLine,
} from "./delivery-order";
import { DEFAULT_DELIVERY_NOTE_PURPOSE, SOLD_PURPOSES, deliveryNotePurpose } from "./delivery-note-purposes";
import { carryOutDecision, decisionsToCarry, lockReturnDecision, type CarriedDecision } from "./return-decision";
import { RETURN_OUTCOMES, RETURN_OUTCOME_TEXT, outcomeShips } from "./return-decision-workflow";
import { lockReturnOrder, recordPurchaseReturnShipped, shippableReturns, type ShippableReturn } from "./purchase-return";
import { addressesOf } from "./sales-order";
import { returnReceiptDetails, type ReturnReceiptDetail } from "./receipt-note";
import { AVAILABLE_STATUS, InventoryRefusal, issueStock, locationLabelsByIds, lotOptions, lotTrackedItems, type LotOption } from "./inventory";
import { fallbackAccounts, transitWarehouseId } from "./system-settings";
import { accountsForItems } from "./item-account";
import {
  DELIVERY_NOTE_HOLDS_QTY,
  DELIVERY_NOTE_TRANSITIONS,
  deliveryNoteIsEditable,
  deliveryNoteTransitionAllowed,
  type DeliveryNoteAction,
  type DeliveryNoteStatus,
} from "./delivery-note-workflow";

/**
 * The Delivery Note module (P106; C28, U11–U15): its tables are
 * `log_delivery_note`, `log_delivery_note_line` and `log_delivery_note_tracking`,
 * and nothing else names them.
 *
 * **Standalone** (P106): the note belongs to no business module. Its purpose
 * (`delivery-note-purposes.ts`) says what its source is; the source is named by
 * the weak pair `source_doc_type_id` / `source_doc_id`, each line by
 * `source_doc_line_id`, and each line carries its own item, unit and factor.
 * Quantity and stock cost only — never a price or tax. The one purpose so far is
 * `sales_delivery`, described below; a purchase return will be the next.
 *
 * A Delivery Note is the document the goods leave on. It is made from one
 * issued Delivery Order — whose PO Customer, customer, warehouse and address
 * it copies — and takes a quantity of some of its lines; a Delivery Order may
 * be sent in several notes, never more than its lines in total. A Barang with
 * Kelola Stok is picked by bucket on the note (U15): lot, location and stock
 * status, in the item's base unit. **The tracking row is the detail and holds
 * the value; the line is its summary** (P268): the stock owns the value, so
 * what each bucket released is stored on its tracking row and the line keeps
 * only the sum. Posting issues every tracking row through the inventory module,
 * then runs **its purpose's own posting** (`PURPOSE_POSTING`): for a sale,
 * Dr Barang Terkirim Belum Ditagih / Cr Persediaan and what left written back to
 * the Delivery Order; its Invoice books HPP out of that account (P413).
 * **Cost of goods only** — Piutang is born at the Invoice, which will take this
 * note's lines whole.
 *
 * The Delivery Order is read through `deliveryNoteSources` and told what left
 * through `recordDeliveryOrderDelivery`; its PO Customer is locked through
 * `lockDeliveryOrderScope`, the same lock every document on the order takes.
 */

type Db = Prisma.TransactionClient | typeof prisma;

const SALES_DELIVERY = "sales_delivery";
const PURCHASE_RETURN = "purchase_return";
const RETURN_REDELIVERY = "return_redelivery";
/** The outcomes of a Keputusan Retur this note carries out. */
const SHIPPED_OUTCOMES = RETURN_OUTCOMES.filter(outcomeShips);

// ------------------------------------------------------------------ input

export type DeliveryNoteHeaderInput = {
  /** The purpose's key (P106); `sales_delivery` when omitted. */
  purpose?: string;
  /** The source document: for `sales_delivery` a Delivery Order. */
  source_doc_id: number | null;
  /** Chosen on the note only by a purpose whose source names no warehouse (`return_redelivery`). */
  warehouse_id?: number | null;
  dn_date: string;
  vehicle_no: string;
  driver_name: string;
  note: string;
};

/**
 * One bucket a line takes goods from — the stock picking (U15, P268): a lot,
 * the location it is taken from in a warehouse that has locations, and its
 * stock status, counted in the item's base unit.
 */
export type DeliveryNotePickInput = {
  tracking_id: number | null;
  location_id?: number | null;
  stock_status_id?: number | null;
  base_qty: number | string;
};

export type DeliveryNoteLineInput = {
  /** The source line: for `sales_delivery` a Delivery Order line. */
  source_doc_line_id: number | null;
  qty: number | string;
  note: string;
  /** Only for an item with Kelola Stok; empty for any other. */
  picks?: DeliveryNotePickInput[];
};

export type DeliveryNoteResult = { ok: true; id: number; dnNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;

/** Quantities are `Decimal(18, 4)`, compared in ten-thousandths. */
const QTY_SCALE = 10_000;
const units = (n: number) => Math.round(n * QTY_SCALE);
const fromUnits = (u: number) => u / QTY_SCALE;
const qtyText = formatQty;

async function docTypeId(db: Db, table: string): Promise<number> {
  const row = await db.sysDocType.findFirst({ where: { doc_table: table }, select: { id: true } });
  if (!row) throw new Error(`Jenis dokumen ${table} belum terdaftar. Jalankan db:seed.`);
  return row.id;
}

// ------------------------------------------------------------- quantities

/**
 * What other notes of the purpose — Draft or Posted, but not `exceptId` — hold
 * of each source line. Source line ids are only unique within a purpose's
 * source table, so the purpose is part of the question.
 */
async function heldByLines(db: Db, purpose: string, lineIds: number[], exceptId: number | null): Promise<Map<number, number>> {
  if (!lineIds.length) return new Map();
  const rows = await db.logDeliveryNoteLine.groupBy({
    by: ["source_doc_line_id"],
    where: {
      source_doc_line_id: { in: lineIds },
      delivery_note: { purpose, status: { in: DELIVERY_NOTE_HOLDS_QTY }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    },
    _sum: { qty: true },
  });
  return new Map(rows.map((r) => [r.source_doc_line_id, r._sum?.qty?.toNumber() ?? 0]));
}

// ---------------------------------------------------------------- options

export type DnSourceLine = DeliveryNoteSourceLine & {
  /** What other Delivery Notes hold of this line — sent or reserved by a Draft. */
  held: number;
  /** The item leaves by lot (Kelola Stok, U15): the line must be picked. */
  lotTracked: boolean;
  /** The item's base unit: what its tracking rows are counted in (P268). */
  baseUomLabel: string;
};

export type DnSourceOption = Omit<DeliveryNoteSource, "lines"> & {
  lines: DnSourceLine[];
  /** The lots each lot-tracked item may be picked from in this order's warehouse, by item id, earliest expiry first. */
  lots: Record<number, LotOption[]>;
};

export type DeliveryNoteOptions = { orders: DnSourceOption[] };

async function sourceOptions(
  db: Db,
  filter: { ids?: number[]; issuedOnly?: boolean },
  exceptId: number | null,
  /** Lots a stored note already names, kept readable whatever their status. */
  withLotIds: number[] = []
): Promise<DnSourceOption[]> {
  const sources = await deliveryNoteSources(filter, db);
  const held = await heldByLines(db, SALES_DELIVERY, sources.flatMap((s) => s.lines.map((l) => l.id)), exceptId);
  const itemIds = [...new Set(sources.flatMap((s) => s.lines.map((l) => l.itemId)))];
  const [tracked, baseUoms] = await Promise.all([
    lotTrackedItems(itemIds, db),
    db.mItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, base_uom: { select: { uom_label: true } } } }),
  ]);
  const baseUomOf = new Map(baseUoms.map((i) => [i.id, i.base_uom.uom_label]));
  // Every source's lots in one read, keyed by warehouse, instead of one per source.
  const lotsByWarehouse = await lotOptions(
    itemIds.filter((id) => tracked.has(id)),
    [...new Set(sources.map((s) => s.warehouseId))],
    db,
    withLotIds,
    deliveryNotePurpose(SALES_DELIVERY)!.statusLabels
  );
  const out: DnSourceOption[] = [];
  for (const s of sources) {
    const lotItems = new Set(s.lines.map((l) => l.itemId).filter((id) => tracked.has(id)));
    const lots = new Map([...(lotsByWarehouse.get(s.warehouseId) ?? new Map<number, LotOption[]>()).entries()].filter(([item]) => lotItems.has(item)));
    out.push({
      ...s,
      lines: s.lines.map((l) => ({
        ...l,
        held: held.get(l.id) ?? 0,
        lotTracked: tracked.has(l.itemId),
        baseUomLabel: baseUomOf.get(l.itemId) ?? l.uomLabel,
      })),
      lots: Object.fromEntries([...lots.entries()]),
    });
  }
  return out;
}

/**
 * What the form offers: every issued Delivery Order with something left to
 * send. `current` is the note being edited or shown — its own Delivery Order is
 * always included, whatever its status, and its own lines never count against
 * the room.
 */
export async function deliveryNoteOptions(
  current: { id: number; sourceId: number; lotIds?: number[] } | null = null
): Promise<DeliveryNoteOptions> {
  // A saved note's Delivery Order is locked: its page needs only that one.
  if (current) return { orders: await sourceOptions(prisma, { ids: [current.sourceId] }, current.id, current.lotIds ?? []) };
  const issued = (await sourceOptions(prisma, { issuedOnly: true }, null)).filter((o) => o.lines.some((l) => units(l.qty) > units(l.held)));
  return { orders: issued };
}

// ------------------------------------------------------------- validation

type CheckedPick = {
  pick_no: number;
  tracking_id: number;
  location_id: number | null;
  stock_status_id: number;
  tracking_no: string;
  expiry_date: Date | null;
  base_qty: number;
};

type CheckedLine = {
  line_no: number;
  source_doc_line_id: number;
  item_id: number;
  uom_id: number;
  uom_factor: number;
  qty: number;
  base_qty: number;
  note: string | null;
  picks: CheckedPick[];
};

/** What a `purchase_return` note knows of its source (P383). */
type ReturnContext = {
  ret: ShippableReturn;
  /** Receipt Note line → what it came in at, by the line it came back on. */
  details: Map<number, ReturnReceiptDetail>;
};

type Checked = {
  /** A sale's Delivery Order; absent on a purchase return, which carries `ret`. */
  source?: DnSourceOption;
  ret?: ReturnContext;
  decision?: CarriedDecision;
  data: {
    purpose: string;
    source_doc_type_id: number;
    source_doc_id: number;
    source_no: string;
    partner_id: number;
    warehouse_id: number;
    address_id: number;
    dn_date: Date;
    vehicle_no: string | null;
    driver_name: string | null;
    note: string | null;
  };
  lines: CheckedLine[];
};

/**
 * Every rule a Delivery Note must satisfy to be saved — and, run again inside
 * the posting transaction with the PO Customer locked and `forPosting`, to
 * be posted. A Draft may be picked in part; posting needs every lot-tracked
 * line picked in full (U15).
 */
export async function checkDeliveryNote(
  db: Db,
  header: DeliveryNoteHeaderInput,
  lines: DeliveryNoteLineInput[],
  selfId: number | null,
  forPosting = false
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};

  // The only purpose so far; a second one brings its own source reader here.
  const purpose = deliveryNotePurpose(header.purpose ?? DEFAULT_DELIVERY_NOTE_PURPOSE);
  if (purpose?.key === PURCHASE_RETURN) return checkReturnNote(db, header, lines, selfId, forPosting);
  if (purpose?.key === RETURN_REDELIVERY) return checkRedeliveryNote(db, header, lines, selfId, forPosting);
  if (purpose?.key !== SALES_DELIVERY) return { ok: false, errors: { purpose: "Tujuan Delivery Note tidak dikenal." } };

  const doId = Number(header.source_doc_id) || null;
  const source = doId ? (await sourceOptions(db, { ids: [doId] }, selfId))[0] : undefined;
  if (!doId) errors.source_doc_id = "Pilih Delivery Order.";
  else if (!source) errors.source_doc_id = "Delivery Order tidak ditemukan.";
  else if (source.status !== "Issued") errors.source_doc_id = "Delivery Order harus berstatus Diterbitkan.";
  else if (!source.customerActive) errors.source_doc_id = "Customer pada Delivery Order ini sudah nonaktif.";

  const dnDate = String(header.dn_date ?? "").trim();
  if (!DAY.test(dnDate)) errors.dn_date = "Tanggal kirim wajib diisi.";
  else if (source && dnDate < source.doDate) errors.dn_date = "Tidak boleh sebelum tanggal Delivery Order.";

  const raw = Array.isArray(lines) ? lines : [];
  const out: CheckedLine[] = [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu barang.";
  const byId = new Map((source?.lines ?? []).map((l) => [l.id, l]));
  const seen = new Set<number>();
  for (const [i, l] of raw.entries()) {
    const lineId = Number(l.source_doc_line_id) || null;
    const doLine = lineId ? byId.get(lineId) : undefined;
    if (!lineId) {
      errors[lineKey(i, "source_doc_line_id")] = "Pilih barang.";
      continue;
    }
    if (!doLine) {
      if (source) errors[lineKey(i, "source_doc_line_id")] = "Barang bukan bagian Delivery Order ini.";
      continue;
    }
    if (seen.has(lineId)) {
      errors[lineKey(i, "source_doc_line_id")] = `${doLine.itemLabel} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(lineId);
    const qty = Number(String(l.qty ?? "").replace(",", "."));
    const left = fromUnits(units(doLine.qty) - units(doLine.held));
    if (!Number.isFinite(qty) || !(qty > 0)) errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
    else if (Math.abs(qty * QTY_SCALE - units(qty)) > 1e-6) errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
    else if (units(qty) > units(left)) {
      errors[lineKey(i, "qty")] = `Melebihi sisa Delivery Order (${qtyText(left)} ${doLine.uomLabel}).`;
    } else {
      const baseQty = fromUnits(units(qty * doLine.uomFactor));
      const picks = checkPicks(l.picks, doLine, source!.lots[doLine.itemId] ?? [], baseQty, forPosting);
      if (!picks.ok) {
        errors[lineKey(i, "picks")] = picks.error;
        continue;
      }
      // The line carries its own item, unit and factor (P106), copied from the source.
      out.push({
        line_no: out.length + 1,
        source_doc_line_id: lineId,
        item_id: doLine.itemId,
        uom_id: doLine.uomId,
        uom_factor: doLine.uomFactor,
        qty: fromUnits(units(qty)),
        base_qty: baseQty,
        note: text(l.note),
        picks: picks.picks,
      });
    }
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) {
    errors._lines = "Ada baris yang perlu diperbaiki.";
  }

  if (Object.keys(errors).length || !source) return { ok: false, errors };
  return {
    ok: true,
    c: {
      source,
      data: {
        purpose: purpose.key,
        source_doc_type_id: await docTypeId(db, purpose.sourceTable),
        source_doc_id: source.id,
        source_no: source.doNo,
        partner_id: source.customerId,
        warehouse_id: source.warehouseId,
        address_id: source.addressId,
        dn_date: asDate(dnDate),
        vehicle_no: text(header.vehicle_no),
        driver_name: text(header.driver_name),
        note: text(header.note),
      },
      lines: out,
    },
  };
}

/**
 * A line's picking (U15, P268). A lot-tracked line takes buckets of its item in
 * the note's warehouse — lot, location, status — each once, each more than 0,
 * in the base unit, together never more than the line's base quantity — and,
 * to be posted, exactly it. Any other line takes none.
 */
function checkPicks(
  raw: DeliveryNotePickInput[] | undefined,
  line: DnSourceLine,
  lots: LotOption[],
  lineBaseQty: number,
  forPosting: boolean,
  noLot = `Lot tidak ada di gudang ini untuk ${line.itemLabel}. Pilih ulang lotnya.`
): { ok: true; picks: CheckedPick[] } | { ok: false; error: string } {
  const list = Array.isArray(raw) ? raw : [];
  if (!line.lotTracked) {
    // Only an item with Kelola Stok enters the stock books (P120); one without
    // it is not sold, so it may sit in a Draft but never leaves by posting.
    if (list.length) return { ok: false, error: `${line.itemLabel} tidak dikelola per lot.` };
    if (forPosting) return { ok: false, error: `${line.itemLabel} tidak dikelola stok (Kelola Stok tidak aktif), jadi tidak bisa dikeluarkan.` };
    return { ok: true, picks: [] };
  }
  // A pick is a bucket — a lot in a location and a status — so a lot kept in two places is two picks.
  const seen = new Set<string>();
  const picks: CheckedPick[] = [];
  let total = 0;
  const unit = line.baseUomLabel;
  for (const p of list) {
    const lot = lots.find(
      (o) =>
        o.id === Number(p.tracking_id) &&
        o.locationId === (Number(p.location_id) || null) &&
        (p.stock_status_id == null || o.statusId === Number(p.stock_status_id))
    );
    if (!lot) return { ok: false, error: noLot };
    const where = lot.locationLabel ? ` di ${lot.locationLabel}` : "";
    if (seen.has(lot.key)) return { ok: false, error: `Lot ${lot.lotNo}${where} dipilih lebih dari sekali.` };
    seen.add(lot.key);
    const qty = Number(String(p.base_qty ?? "").replace(",", "."));
    if (!Number.isFinite(qty) || !(qty > 0)) return { ok: false, error: `Isi jumlah lot ${lot.lotNo} lebih dari 0.` };
    if (Math.abs(qty * QTY_SCALE - units(qty)) > 1e-6) return { ok: false, error: "Jumlah lot paling banyak 4 angka desimal." };
    total += units(qty);
    picks.push({
      pick_no: picks.length + 1,
      tracking_id: lot.id,
      location_id: lot.locationId,
      stock_status_id: lot.statusId,
      tracking_no: lot.lotNo,
      expiry_date: lot.expiry ? asDate(lot.expiry) : null,
      base_qty: fromUnits(units(qty)),
    });
  }
  if (total > units(lineBaseQty)) {
    return { ok: false, error: `Lot yang dipilih (${qtyText(fromUnits(total))} ${unit}) melebihi Qty baris (${qtyText(lineBaseQty)} ${unit}).` };
  }
  if (forPosting && total !== units(lineBaseQty)) {
    return { ok: false, error: `${line.itemLabel}: lot baru ${qtyText(fromUnits(total))} dari ${qtyText(lineBaseQty)} ${unit}. Pilih lot sampai penuh.` };
  }
  return { ok: true, picks };
}

// ------------------------------------------------------- purchase return (P383)

/** What a return note may take from a return line: its base quantity less what notes — Draft or Posted — already hold. */
export type ReturnNoteSource = Omit<ShippableReturn, "lines"> & {
  warehouseId: number;
  warehouseLabel: string;
  /** The address the note goes to: the supplier's first (P106). */
  addressText: string;
  lines: (ShippableReturn["lines"][number] & { held: number; lots: LotOption[] })[];
};

/** The Open Purchase Returns with something left to send, each with the lots its goods can leave from. */
export async function returnNoteOptions(current: { id: number; sourceId: number } | null = null): Promise<{ returns: ReturnNoteSource[] }> {
  const rets = await shippableReturns(current ? { ids: [current.sourceId] } : { openOnly: true });
  const returns: ReturnNoteSource[] = [];
  for (const r of rets) {
    const details = await returnReceiptDetails(r.lines.map((l) => l.receiptNoteLineId));
    const held = await heldByLines(prisma, PURCHASE_RETURN, r.lines.map((l) => l.id), current?.id ?? null);
    const warehouseIds = [...new Set([...details.values()].map((d) => d.warehouseId))];
    const statuses = deliveryNotePurpose(PURCHASE_RETURN)!.statusLabels;
    const byWarehouse = await lotOptions(r.lines.map((l) => l.itemId), warehouseIds, prisma, [], statuses);
    const first = warehouseIds[0];
    const wh = first ? await prisma.refWarehouse.findUnique({ where: { id: first }, select: { warehouse_label: true } }) : null;
    const lines = r.lines.map((l) => {
      const d = details.get(l.receiptNoteLineId);
      const own = new Set(d?.trackingIds ?? []);
      const lots = d ? ((byWarehouse.get(d.warehouseId)?.get(l.itemId) ?? []).filter((o) => own.has(o.id))) : [];
      return { ...l, held: held.get(l.id) ?? 0, lots };
    });
    if (!current && !lines.some((l) => units(l.baseQty) > units(l.held))) continue;
    const address = (await addressesOf(prisma, [r.supplierId])).get(r.supplierId)?.[0];
    returns.push({ ...r, warehouseId: first ?? 0, warehouseLabel: wh?.warehouse_label ?? "", addressText: address?.text ?? "", lines });
  }
  return { returns };
}

async function checkReturnNote(
  db: Db,
  header: DeliveryNoteHeaderInput,
  lines: DeliveryNoteLineInput[],
  selfId: number | null,
  forPosting: boolean
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const retId = Number(header.source_doc_id) || null;
  const [ret] = retId ? await shippableReturns({ ids: [retId] }, db) : [];
  if (!retId) errors.source_doc_id = "Pilih Purchase Return.";
  else if (!ret) errors.source_doc_id = "Purchase Return tidak ditemukan.";
  else if (ret.status !== "Open") errors.source_doc_id = "Purchase Return harus berstatus Open.";

  const dnDate = String(header.dn_date ?? "").trim();
  if (!DAY.test(dnDate)) errors.dn_date = "Tanggal kirim wajib diisi.";
  else if (ret && dnDate < ret.returnDate) errors.dn_date = "Tidak boleh sebelum tanggal Purchase Return.";

  const details = ret ? await returnReceiptDetails(ret.lines.map((l) => l.receiptNoteLineId), db) : new Map<number, ReturnReceiptDetail>();
  const held = ret ? await heldByLines(db, PURCHASE_RETURN, ret.lines.map((l) => l.id), selfId) : new Map<number, number>();
  const statuses = deliveryNotePurpose(PURCHASE_RETURN)!.statusLabels;
  const warehouseIds = [...new Set([...details.values()].map((d) => d.warehouseId))];
  const lotsBy = ret ? await lotOptions(ret.lines.map((l) => l.itemId), warehouseIds, db, [], statuses) : new Map();

  const raw = Array.isArray(lines) ? lines : [];
  const out: CheckedLine[] = [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu barang.";
  const byId = new Map((ret?.lines ?? []).map((l) => [l.id, l]));
  const seen = new Set<number>();
  let warehouseId: number | null = null;
  for (const [i, l] of raw.entries()) {
    const lineId = Number(l.source_doc_line_id) || null;
    const rl = lineId ? byId.get(lineId) : undefined;
    if (!lineId) { errors[lineKey(i, "source_doc_line_id")] = "Pilih barang."; continue; }
    if (!rl) { if (ret) errors[lineKey(i, "source_doc_line_id")] = "Barang bukan bagian Purchase Return ini."; continue; }
    if (seen.has(lineId)) { errors[lineKey(i, "source_doc_line_id")] = `${rl.itemLabel} dipilih lebih dari sekali.`; continue; }
    seen.add(lineId);
    const rn = details.get(rl.receiptNoteLineId);
    if (!rn) { errors[lineKey(i, "source_doc_line_id")] = "Receipt Note barang ini belum diposting."; continue; }
    if (warehouseId && rn.warehouseId !== warehouseId) { errors[lineKey(i, "source_doc_line_id")] = "Satu Delivery Note hanya untuk satu gudang; barang ini masuk ke gudang lain."; continue; }
    warehouseId = rn.warehouseId;
    const qty = Number(String(l.qty ?? "").replace(",", "."));
    // What a return line still has to send; a rest below 0,0001 cannot be typed, so it is rounded to what can.
    const left = fromUnits(units(rl.baseQty) - units(held.get(lineId) ?? 0));
    if (!Number.isFinite(qty) || !(qty > 0)) errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
    else if (Math.abs(qty * QTY_SCALE - units(qty)) > 1e-6) errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
    else if (units(qty) > units(left) + 1) errors[lineKey(i, "qty")] = `Melebihi sisa Purchase Return (${qtyText(left)} ${rl.baseUomLabel}).`;
    else {
      const baseQty = fromUnits(units(qty));
      const own = new Set(rn.trackingIds);
      const lots = ((lotsBy.get(rn.warehouseId)?.get(rl.itemId) ?? []) as LotOption[]).filter((o) => own.has(o.id));
      const picks = checkPicks(l.picks, { itemLabel: rl.itemLabel, lotTracked: true, baseUomLabel: rl.baseUomLabel } as DnSourceLine, lots, baseQty, forPosting);
      if (!picks.ok) { errors[lineKey(i, "picks")] = picks.error; continue; }
      const uom = await db.mItem.findUniqueOrThrow({ where: { id: rl.itemId }, select: { base_uom_id: true } });
      out.push({ line_no: out.length + 1, source_doc_line_id: lineId, item_id: rl.itemId, uom_id: uom.base_uom_id, uom_factor: 1, qty: baseQty, base_qty: baseQty, note: text(l.note), picks: picks.picks });
    }
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !ret || !warehouseId) return { ok: false, errors };

  // A supplier has no shipping address on the return: its shipping one, else its first, goes on the note.
  const address = (await addressesOf(db, [ret.supplierId])).get(ret.supplierId)?.[0];
  if (!address) return { ok: false, errors: { source_doc_id: "Supplier belum punya alamat." } };
  return {
    ok: true,
    c: {
      ret: { ret, details },
      data: {
        purpose: PURCHASE_RETURN,
        source_doc_type_id: await docTypeId(db, "pur_return"),
        source_doc_id: ret.id,
        source_no: ret.returnNo,
        partner_id: ret.supplierId,
        warehouse_id: warehouseId,
        address_id: address.id,
        dn_date: asDate(dnDate),
        vehicle_no: text(header.vehicle_no),
        driver_name: text(header.driver_name),
        note: text(header.note),
      },
      lines: out,
    },
  };
}

// ------------------------------------------- goods sent on a Keputusan Retur (SR42, SR47)

/** A Keputusan Retur as the note's form reads it: each line with what other notes hold of it. */
export type RedeliveryNoteSource = Omit<CarriedDecision, "lines"> & {
  lines: (CarriedDecision["lines"][number] & { held: number })[];
};

export type RedeliveryNoteOptions = {
  decisions: RedeliveryNoteSource[];
  warehouses: { id: number; label: string; name: string }[];
  /** Warehouse → decision line → the buckets it may be sent from. */
  lots: Record<number, Record<number, LotOption[]>>;
};

/** Which buckets a decision line may leave from: another good one for *Ganti Barang*, only the returned lots for *Dikembalikan*. */
function lotsForDecisionLine(l: CarriedDecision["lines"][number], held: LotOption[]): LotOption[] {
  if (l.outcome === "SentBack") return held.filter((o) => l.trackingIds.includes(o.id));
  return held.filter((o) => o.statusLabel === AVAILABLE_STATUS);
}

/** Open decisions with goods still to send, each line with what other notes, Draft or Posted, hold of it. */
export async function decisionsToShip(current: { id: number; sourceId: number } | null = null): Promise<RedeliveryNoteSource[]> {
  const list = await decisionsToCarry(current ? { ids: [current.sourceId] } : { openOnly: true }, SHIPPED_OUTCOMES);
  const held = await heldByLines(prisma, RETURN_REDELIVERY, list.flatMap((r) => r.lines.map((l) => l.id)), current?.id ?? null);
  return list
    .map((r) => ({ ...r, lines: r.lines.map((l) => ({ ...l, held: held.get(l.id) ?? 0 })) }))
    .filter((r) => current || r.lines.some((l) => units(l.qty) > units(l.held)));
}

/**
 * Those decisions (or the note's own), the warehouses goods may leave from, and
 * the lots each may send per line.
 * shortcut: reads lots of every warehouse at once; load them per warehouse when there are many.
 */
export async function redeliveryNoteOptions(current: { id: number; sourceId: number } | null = null): Promise<RedeliveryNoteOptions> {
  const decisions = await decisionsToShip(current);
  const transit = await transitWarehouseId();
  const whs = await prisma.refWarehouse.findMany({
    where: { status: "Active", ...(transit ? { id: { not: transit } } : {}) },
    orderBy: { warehouse_label: "asc" },
    select: { id: true, warehouse_label: true, warehouse_name: true },
  });
  const lines = decisions.flatMap((r) => r.lines);
  const byWh = await lotOptions([...new Set(lines.map((l) => l.itemId))], whs.map((w) => w.id), prisma, [], deliveryNotePurpose(RETURN_REDELIVERY)!.statusLabels);
  const lots: RedeliveryNoteOptions["lots"] = {};
  for (const [wh, items] of byWh) lots[wh] = Object.fromEntries(lines.map((l) => [l.id, lotsForDecisionLine(l, items.get(l.itemId) ?? [])]));
  return { decisions, warehouses: whs.map((w) => ({ id: w.id, label: w.warehouse_label, name: w.warehouse_name })), lots };
}

async function checkRedeliveryNote(
  db: Db,
  header: DeliveryNoteHeaderInput,
  lines: DeliveryNoteLineInput[],
  selfId: number | null,
  forPosting: boolean
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const srcId = Number(header.source_doc_id) || null;
  const [src] = srcId ? await decisionsToCarry({ ids: [srcId] }, SHIPPED_OUTCOMES, db) : [];
  if (!srcId) errors.source_doc_id = "Pilih Keputusan Retur.";
  else if (!src) errors.source_doc_id = "Keputusan ini tidak punya barang yang dikirim.";
  else if (src.status !== "Open") errors.source_doc_id = "Keputusan Retur harus berstatus Open.";

  const warehouseId = Number(header.warehouse_id) || null;
  const transit = await transitWarehouseId(db);
  const wh = warehouseId ? await db.refWarehouse.findUnique({ where: { id: warehouseId }, select: { status: true } }) : null;
  if (!warehouseId) errors.warehouse_id = "Pilih gudang.";
  else if (!wh || wh.status !== "Active") errors.warehouse_id = "Gudang tidak ditemukan atau sudah nonaktif.";
  else if (warehouseId === transit) errors.warehouse_id = "Gudang Transit tidak dapat dipakai di dokumen ini.";

  const dnDate = String(header.dn_date ?? "").trim();
  if (!DAY.test(dnDate)) errors.dn_date = "Tanggal kirim wajib diisi.";
  else if (src && dnDate < src.decisionDate) errors.dn_date = "Tidak boleh sebelum tanggal Keputusan Retur.";

  const held = src ? await heldByLines(db, RETURN_REDELIVERY, src.lines.map((l) => l.id), selfId) : new Map<number, number>();
  const lotsBy = src && warehouseId && !errors.warehouse_id ? await lotOptions(src.lines.map((l) => l.itemId), [warehouseId], db, [], deliveryNotePurpose(RETURN_REDELIVERY)!.statusLabels) : new Map();

  const raw = Array.isArray(lines) ? lines : [];
  const out: CheckedLine[] = [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu barang.";
  const byId = new Map((src?.lines ?? []).map((l) => [l.id, l]));
  const seen = new Set<number>();
  for (const [i, l] of raw.entries()) {
    const lineId = Number(l.source_doc_line_id) || null;
    const d = lineId ? byId.get(lineId) : undefined;
    if (!lineId) { errors[lineKey(i, "source_doc_line_id")] = "Pilih barang."; continue; }
    if (!d) { if (src) errors[lineKey(i, "source_doc_line_id")] = "Barang bukan bagian Keputusan Retur ini."; continue; }
    if (seen.has(lineId)) { errors[lineKey(i, "source_doc_line_id")] = `${d.itemLabel} (${RETURN_OUTCOME_TEXT[d.outcome]}) dipilih lebih dari sekali.`; continue; }
    seen.add(lineId);
    // What the decision still has to send: other notes, Draft or Posted, hold their part.
    const left = fromUnits(units(d.qty) - units(held.get(lineId) ?? 0));
    const qty = Number(String(l.qty ?? "").replace(",", "."));
    if (!Number.isFinite(qty) || !(qty > 0)) errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
    else if (Math.abs(qty * QTY_SCALE - units(qty)) > 1e-6) errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
    else if (units(qty) > units(left)) errors[lineKey(i, "qty")] = `Melebihi sisa keputusan (${qtyText(left)} ${d.uomLabel}).`;
    else if (!warehouseId) continue;
    else {
      const baseQty = fromUnits(units(qty));
      const lots = lotsForDecisionLine(d, (lotsBy.get(warehouseId)?.get(d.itemId) ?? []) as LotOption[]);
      const noLot =
        d.outcome === "SentBack"
          ? `${d.itemLabel} dikembalikan hanya dari lot yang diterima ${src!.rnNo} dan masih ada di gudang ini.`
          : `${d.itemLabel} diganti hanya dari lot berstatus Tersedia di gudang ini.`;
      const picks = checkPicks(l.picks, { itemLabel: d.itemLabel, lotTracked: true, baseUomLabel: d.uomLabel } as DnSourceLine, lots, baseQty, forPosting, noLot);
      if (!picks.ok) { errors[lineKey(i, "picks")] = picks.error; continue; }
      const uom = await db.mItem.findUniqueOrThrow({ where: { id: d.itemId }, select: { base_uom_id: true } });
      out.push({ line_no: out.length + 1, source_doc_line_id: lineId, item_id: d.itemId, uom_id: uom.base_uom_id, uom_factor: 1, qty: baseQty, base_qty: baseQty, note: text(l.note), picks: picks.picks });
    }
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  // A decision that sends goods always names an address (checked when it was made).
  if (Object.keys(errors).length || !src || !warehouseId || !src.addressId) return { ok: false, errors };
  return {
    ok: true,
    c: {
      decision: src,
      data: {
        purpose: RETURN_REDELIVERY,
        source_doc_type_id: await docTypeId(db, "sal_return_decision"),
        source_doc_id: src.id,
        source_no: src.decisionNo,
        partner_id: src.customerId,
        warehouse_id: warehouseId,
        address_id: src.addressId,
        dn_date: asDate(dnDate),
        vehicle_no: text(header.vehicle_no),
        driver_name: text(header.driver_name),
        note: text(header.note),
      },
      lines: out,
    },
  };
}

// ------------------------------------------------------------------ writes

async function nextDnNo(db: Db, date: Date, isTaxable: boolean): Promise<string> {
  return nextDocumentNumber(taxSeriesPrefix("SJ", isTaxable), date, async (series) => {
    const row = await db.logDeliveryNote.findFirst({
      where: { dn_no: { startsWith: series } },
      orderBy: { id: "desc" },
      select: { dn_no: true },
    });
    return row?.dn_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "log_delivery_note", row_id: id, action, event, by } });
}

/** Rules failing inside a transaction roll it back and come out as errors. */
class Refused extends Error {
  constructor(readonly errors: Record<string, string>) {
    super("refused");
  }
}

async function refusable<T>(run: () => Promise<T>): Promise<T | { ok: false; errors: Record<string, string> }> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof Refused) return { ok: false, errors: e.errors };
    if (e instanceof PeriodShut) return { ok: false, errors: { _form: e.message } };
    if (e instanceof InventoryRefusal) return { ok: false, errors: { _form: `Belum bisa diposting: ${e.message}` } };
    // A dry run reached the end of the posting: its journal, with every write rolled back (P103).
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

export async function createDeliveryNote(
  header: DeliveryNoteHeaderInput,
  lines: DeliveryNoteLineInput[],
  actorId: number
): Promise<DeliveryNoteResult> {
  const sourceId = Number(header.source_doc_id) || null;
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      if (sourceId) await lockSource(tx, header.purpose, sourceId);
      const r = await checkDeliveryNote(tx, header, lines, null);
      if (!r.ok) throw new Refused(r.errors);
      const row = await tx.logDeliveryNote.create({
        data: {
          ...r.c.data,
          // A sale's note follows its PO Customer's series (P109).
          // Goods sent on a Keputusan Retur carry no tax, so they take the plain series.
          dn_no: await nextDnNo(tx, r.c.data.dn_date, (r.c.source?.isTaxable ?? r.c.ret?.ret.isTaxable ?? Boolean(r.c.decision))!),
          created_by: actorId,
          lines: { create: r.c.lines.map(({ picks, ...l }) => ({ ...l, trackings: { create: picks } })) },
        },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, dnNo: made.dn_no };
  });
}

export async function updateDeliveryNote(
  id: number,
  header: DeliveryNoteHeaderInput,
  lines: DeliveryNoteLineInput[],
  actorId: number
): Promise<DeliveryNoteResult> {
  const current = await prisma.logDeliveryNote.findUnique({
    where: { id },
    select: { status: true, dn_no: true, purpose: true, source_doc_id: true },
  });
  if (!current) return { ok: false, errors: { _form: "Delivery Note tidak ditemukan." } };
  if (!deliveryNoteIsEditable(current.status as DeliveryNoteStatus)) {
    return { ok: false, errors: { _form: "Delivery Note yang sudah diposting atau dibatalkan tidak dapat diubah." } };
  }
  if (Number(header.source_doc_id) !== current.source_doc_id || (header.purpose ?? current.purpose) !== current.purpose) {
    return {
      ok: false,
      errors: { source_doc_id: "Dokumen sumber tidak dapat diganti. Buat Delivery Note baru." },
    };
  }
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await lockSource(tx, current.purpose, current.source_doc_id);
      const r = await checkDeliveryNote(tx, { ...header, purpose: current.purpose }, lines, id);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.logDeliveryNote.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Delivery Note berubah saat diproses. Muat ulang halaman." });
      // A Draft's lines and picks are rewritten whole: nothing names them yet.
      await tx.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: id } } });
      await tx.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: id } });
      for (const { picks, ...l } of r.c.lines) {
        await tx.logDeliveryNoteLine.create({ data: { ...l, delivery_note_id: id, trackings: { create: picks } } });
      }
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, dnNo: current.dn_no };
  });
}

type StoredNote = Prisma.LogDeliveryNoteGetPayload<{ include: { lines: { include: { trackings: true } } } }>;
const WITH_PICKS = { lines: { include: { trackings: { orderBy: { pick_no: "asc" as const } } } } };

function asInput(n: StoredNote): {
  header: DeliveryNoteHeaderInput;
  lines: DeliveryNoteLineInput[];
} {
  return {
    header: {
      purpose: n.purpose,
      source_doc_id: n.source_doc_id,
      warehouse_id: n.warehouse_id,
      dn_date: isoDay(n.dn_date),
      vehicle_no: n.vehicle_no ?? "",
      driver_name: n.driver_name ?? "",
      note: n.note ?? "",
    },
    lines: [...n.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => ({
        source_doc_line_id: l.source_doc_line_id,
        qty: l.qty.toNumber(),
        note: l.note ?? "",
        picks: l.trackings.map((p) => ({
          tracking_id: p.tracking_id,
          location_id: p.location_id,
          stock_status_id: p.stock_status_id,
          base_qty: p.base_qty.toNumber(),
        })),
      })),
  };
}

// --------------------------------------------------------------- posting

/**
 * The journal Posting would write now, for the Posting dialog (P103):
 * `transitionDeliveryNote` run as a **dry run** — the PO Customer lock, the
 * recheck, every stock issue through the inventory module and the journal —
 * then rolled back. So the costs shown are what the inventory module returns
 * at posting, and a note that cannot post (short stock, lots not picked in
 * full, Account Mapping incomplete, a closed period) says why in Posting's own
 * words.
 */
export async function deliveryNotePreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  try {
    const r = await transitionDeliveryNote(id, "post", actorId, undefined, { dryRun: true });
    if (!r.ok) return r;
    return { ok: true, lines: await describeJournalLines(r.journal ?? []) };
  } catch (e) {
    // Whatever would make Posting fail is the dialog's reason not to offer it.
    if (e instanceof Error) return { ok: false, errors: { _form: e.message } };
    throw e;
  }
}

// --------------------------------------------------------------- lifecycle

export type DeliveryNoteTransitionResult =
  | { ok: true; closed?: string[]; /** Only on a dry run: the journal Posting would write. */ journal?: JournalLineInput[] }
  | { ok: false; errors: Record<string, string> };

/**
 * Runs one lifecycle step.
 *
 * **Posting**, in one transaction with the PO Customer locked: checks the
 * stored note again (Delivery Order still issued, quantities still within
 * what is left), issues every line through the inventory module and stores the
 * cost it returns, writes the purpose's journal dated Tanggal Kirim — for a sale
 * Dr Barang Terkirim Belum Ditagih / Cr Persediaan (P413) — and tells the Delivery Order what left — which may close it and its
 * Sales Orders. **Batalkan** (Draft only) asks for a reason and writes nothing
 * else. Every step is conditional on the status just read.
 */
export async function transitionDeliveryNote(
  id: number,
  action: DeliveryNoteAction,
  actorId: number,
  reason?: string,
  /** Run the whole posting, then roll it back and return its journal (P103). */
  options: { dryRun?: boolean } = {}
): Promise<DeliveryNoteTransitionResult> {
  const note = await prisma.logDeliveryNote.findUnique({ where: { id }, include: WITH_PICKS });
  if (!note) return { ok: false, errors: { _form: "Delivery Note tidak ditemukan." } };
  const t = DELIVERY_NOTE_TRANSITIONS[action];
  if (!deliveryNoteTransitionAllowed(action, note.status as DeliveryNoteStatus)) {
    return { ok: false, errors: { _form: `Delivery Note berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  const moved = "Delivery Note berubah saat diproses. Muat ulang halaman.";

  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      const done = await tx.logDeliveryNote.updateMany({
        where: { id, status: "Draft" },
        data: { status: "Cancelled", status_reason: why, updated_by: actorId },
      });
      if (done.count !== 1) throw new Error(moved);
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true };
  }

  const period = await checkTransactionDate(isoDay(note.dn_date));
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  const posting = PURPOSE_POSTING[note.purpose];
  if (!posting) return { ok: false, errors: { _form: "Tujuan Delivery Note ini belum bisa diposting." } };
  const ready = await posting.prepare([...new Set(note.lines.map((l) => l.item_id))]);
  if (!ready.ok) return { ok: false, errors: { _form: ready.error } };

  return refusable(async () => {
    const closed = await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(note.dn_date));
      await posting.lock(tx, note.source_doc_id);
      const input = asInput(note);
      const r = await checkDeliveryNote(tx, input.header, input.lines, id, true);
      if (!r.ok) {
        const first = Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines;
        throw new Refused({ _form: `Belum bisa diposting: ${first}` });
      }
      const done = await tx.logDeliveryNote.updateMany({ where: { id, status: "Draft" }, data: { status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: moved });

      // Common to every purpose: each tracking row leaves the stock on its own
      // and stores what its bucket released; the line and the header keep the sums.
      const typeId = await docTypeId(tx, "log_delivery_note");
      const source = { docTypeId: typeId, docId: id, no: note.dn_no };
      const issued: IssuedLine[] = [];
      for (const line of r.c.lines) {
        const where = { delivery_note_id_source_doc_line_id: { delivery_note_id: id, source_doc_line_id: line.source_doc_line_id } };
        const stored = await tx.logDeliveryNoteLine.findUniqueOrThrow({ where, select: { id: true } });
        let cost = 0;
        for (const p of line.picks) {
          const out = await issueStock(tx, {
            itemId: line.item_id,
            warehouseId: r.c.data.warehouse_id,
            locationId: p.location_id,
            lotId: p.tracking_id,
            statusId: p.stock_status_id,
            baseQty: p.base_qty,
            date: r.c.data.dn_date,
            source,
            actorId,
          });
          await tx.logDeliveryNoteTracking.update({
            where: { delivery_note_line_id_pick_no: { delivery_note_line_id: stored.id, pick_no: p.pick_no } },
            data: { base_cost_amount: out.cost },
          });
          cost += out.cost;
        }
        await tx.logDeliveryNoteLine.update({ where, data: {
            base_qty: line.base_qty,
            base_cost_amount: cost,
            // A sale waits on Barang Terkirim Belum Ditagih until its Invoice (P413).
            ...(note.purpose === SALES_DELIVERY ? { base_unbilled_amount: cost } : {}),
          },
        });
        issued.push({ line, cost });
      }
      const total = issued.reduce((s, l) => s + l.cost, 0);

      // The purpose's own books: its journal and what it writes back to its source.
      const settled = await posting.settle?.(tx, { issued, sourceId: note.source_doc_id, actorId });
      const booked = posting.journal({ checked: r.c, issued, dnNo: note.dn_no, accounts: ready.accounts, released: settled?.released });
      // Stock carried at no value leaves with no journal: nothing moves in the books.
      const journal = !booked.lines.length
        ? null
        : await postJournal(tx, {
            description: booked.description,
            sourceDocTypeId: typeId,
            sourceDocId: id,
            postingDate: r.c.data.dn_date,
            actorId,
            lines: booked.lines,
          });
      await tx.logDeliveryNote.update({ where: { id }, data: { journal_id: journal?.id ?? null, base_cost_amount: total } });
      await audit(tx, id, "UPDATE", "post", actorId);
      const closed = settled?.closed ?? await posting.writeBack?.(tx, { checked: r.c, issued, noteId: id, sourceId: note.source_doc_id, actorId });
      if (options.dryRun) throw new PostingDryRun(booked.lines);
      return closed;
    });
    return { ok: true as const, closed };
  });
}

// ------------------------------------------------------- posting per purpose

/** One line as it left: its checked content and what its tracking rows released. */
type IssuedLine = { line: CheckedLine; cost: number };

type ItemAccounts = Map<number, { debit: number; credit: number; diff?: number | null; holding?: number | null }>;

/**
 * What one purpose does at Posting (P268). The stock leaving is the same for
 * every purpose; what it is booked against and what it tells its source is
 * not — a sale books its clearing account and tells its Delivery Order what
 * left, a purchase return books against the supplier at its receipt's value. So each
 * purpose brings its own posting rather than sharing one forced logic.
 */
type PurposePosting = {
  /** The accounts it needs, read before the transaction; a missing one refuses. */
  prepare(itemIds: number[]): Promise<{ ok: true; accounts: ItemAccounts } | { ok: false; error: string }>;
  /** The lock every document on the source takes. */
  lock(tx: Prisma.TransactionClient, sourceId: number): Promise<void>;
  /** For a source whose waiting value the journal needs: what left is told to it first, and what that released. */
  settle?(tx: Prisma.TransactionClient, c: { issued: IssuedLine[]; sourceId: number; actorId: number }): Promise<{ released: Map<number, number | null>; closed: string[] }>;
  journal(c: { checked: Checked; issued: IssuedLine[]; dnNo: string; accounts: ItemAccounts; released?: Map<number, number | null> }): {
    description: string;
    lines: JournalLineInput[];
  };
  writeBack?(tx: Prisma.TransactionClient, c: { checked: Checked; issued: IssuedLine[]; noteId: number; sourceId: number; actorId: number }): Promise<string[] | undefined>;
};

let baseCurrencyId: number | null = null;
async function baseCurrency(): Promise<number | null> {
  baseCurrencyId ??= (await prisma.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } }))?.id ?? null;
  return baseCurrencyId;
}

/**
 * Goods leaving to a customer: Persediaan per item from its Kategori Item, or
 * Account Mapping where the category names none (P122), against the clearing
 * account of a sale or, for goods sent on a Keputusan Retur, the item's HPP.
 */
async function prepareCustomerIssue(itemIds: number[], against: "clearing" | "cogs"): ReturnType<PurposePosting["prepare"]> {
  const fallback = await fallbackAccounts(["goods_delivered_account", "cogs_account", "inventory_account"] as const);
  const byCategory = await accountsForItems(itemIds);
  const accounts: ItemAccounts = new Map();
  for (const [itemId, c] of byCategory) {
    const debit = against === "clearing" ? fallback.goods_delivered_account : (c.cogs ?? fallback.cogs_account);
    const inventory = c.inventory ?? fallback.inventory_account;
    if (!debit || !inventory) {
      const missing = [!debit && (against === "clearing" ? "Account Barang Terkirim Belum Ditagih" : "Account HPP"), !inventory && "Account Persediaan"];
      return { ok: false, error: `Lengkapi Account Mapping atau Account Kategori Item dulu: ${missing.filter(Boolean).join(", ")}.` };
    }
    accounts.set(itemId, { debit, credit: inventory });
  }
  if (!(await baseCurrency())) return { ok: false, error: "Mata uang dasar tidak ditemukan." };
  return { ok: true, accounts };
}

const SALES_DELIVERY_POSTING: PurposePosting = {
  prepare: (itemIds) => prepareCustomerIssue(itemIds, "clearing"),
  lock: (tx, sourceId) => lockDeliveryOrderScope(tx, sourceId),
  // Dr Barang Terkirim Belum Ditagih (the customer) / Cr Persediaan per line, at what
  // its tracking rows released; HPP waits for the Invoice (P413, SR33).
  journal({ checked, issued, dnNo, accounts }) {
    const source = checked.source!;
    const byId = new Map(source.lines.map((l) => [l.id, l]));
    const currencyId = baseCurrencyId!;
    const lines = issued.flatMap(({ line, cost }) => {
      if (cost <= 0) return [];
      const d = byId.get(line.source_doc_line_id)!;
      const a = accounts.get(line.item_id)!;
      const what = `${d.itemLabel} · ${qtyText(line.qty)} ${d.uomLabel}`;
      return [
        { accountId: a.debit, partnerId: checked.data.partner_id, currencyId, rate: 1, debit: cost, credit: 0, description: `Terkirim, belum ditagih ${what}` },
        { accountId: a.credit, currencyId, rate: 1, debit: 0, credit: cost, description: `Keluar ${source.warehouseLabel} · ${what}` },
      ];
    });
    return { description: `${dnNo} · Pengiriman ${source.doNo} — ${source.customerName}`, lines };
  },
  // What left, told to the Delivery Order — which may close it and its Sales Orders.
  writeBack: (tx, { issued, sourceId, actorId }) =>
    recordDeliveryOrderDelivery(tx, sourceId, new Map(issued.map(({ line }) => [line.source_doc_line_id, line.qty])), actorId),
};

const PURCHASE_RETURN_POSTING: PurposePosting = {
  // At what the goods came in at: Dr Barang Diterima Belum Ditagih while they are not billed, or
  // Dr Penampung Retur Pembelian once they are, where the value waits for its Keputusan Retur
  // Pembelian (P423) / Cr Persediaan at what the stock released; the difference goes to Selisih
  // Retur Pembelian (P383, PR4 A).
  async prepare(itemIds) {
    const fallback = await fallbackAccounts(["goods_received_account", "purchase_return_holding_account", "inventory_account", "purchase_return_difference_account"] as const);
    if (!fallback.goods_received_account) return { ok: false, error: "Lengkapi Account Mapping dulu: Account Barang Diterima Belum Ditagih." };
    const byCategory = await accountsForItems(itemIds);
    const accounts: ItemAccounts = new Map();
    for (const itemId of byCategory.keys()) {
      const inventory = byCategory.get(itemId)!.inventory ?? fallback.inventory_account;
      if (!inventory) return { ok: false, error: "Lengkapi Account Mapping atau Account Kategori Item dulu: Account Persediaan." };
      accounts.set(itemId, { debit: fallback.goods_received_account, credit: inventory, holding: fallback.purchase_return_holding_account, diff: fallback.purchase_return_difference_account });
    }
    if (!(await baseCurrency())) return { ok: false, error: "Mata uang dasar tidak ditemukan." };
    return { ok: true, accounts };
  },
  lock: (tx, sourceId) => lockReturnOrder(tx, sourceId),
  journal({ checked, issued, dnNo, accounts }) {
    const { ret } = checked.ret!;
    const currencyId = baseCurrencyId!;
    const lines = issued.flatMap(({ line, cost }) => {
      const { d, billed, received } = returnedValue(checked.ret!, line);
      if (received <= 0 && cost <= 0) return [];
      const a = accounts.get(line.item_id)!;
      const what = `${d.itemLabel} · ${qtyText(line.qty)} ${d.baseUomLabel}`;
      const out: JournalLineInput[] = [];
      if (billed && !a.holding) throw new Refused({ _form: "Lengkapi Account Mapping dulu: Account Penampung Retur Pembelian." });
      if (received > 0) out.push({ accountId: billed ? a.holding! : a.debit, partnerId: ret.supplierId, currencyId, rate: 1, debit: received, credit: 0, description: `${billed ? "Menunggu keputusan" : "Retur"} ${what}` });
      if (cost > 0) out.push({ accountId: a.credit, currencyId, rate: 1, debit: 0, credit: cost, description: `Keluar ${what}` });
      const diff = cost - received;
      if (diff !== 0) {
        if (!a.diff) throw new Refused({ _form: "Lengkapi Account Mapping dulu: Account Selisih Retur Pembelian." });
        out.push({ accountId: a.diff, currencyId, rate: 1, debit: diff > 0 ? diff : 0, credit: diff < 0 ? -diff : 0, description: `Selisih retur ${what}` });
      }
      return out;
    });
    return { description: `${dnNo} · Retur ${ret.returnNo} — ${ret.supplierName}`, lines };
  },
  writeBack: async (tx, { checked, issued, noteId, actorId }) => {
    for (const { line } of issued) {
      const { billed, received } = returnedValue(checked.ret!, line);
      await tx.logDeliveryNoteLine.update({
        where: { delivery_note_id_source_doc_line_id: { delivery_note_id: noteId, source_doc_line_id: line.source_doc_line_id } },
        data: { is_invoiced: billed, base_held_amount: billed ? received : null },
      });
    }
    return recordPurchaseReturnShipped(tx, new Map(issued.map(({ line }) => [line.source_doc_line_id, line.base_qty])), actorId);
  },
};

/** What a purchase return's line came in at, and whether it was billed — judged here, the Purchase Order locked, so an Invoice cannot land in between. */
function returnedValue({ ret, details }: ReturnContext, line: CheckedLine) {
  const d = ret.lines.find((l) => l.id === line.source_doc_line_id)!;
  const rn = details.get(d.receiptNoteLineId)!;
  return { d, billed: rn.billed, received: cumulativeValue(rn.baseCostAmount, rn.baseQty, d.sentOfReceiptLine, line.base_qty) };
}

/**
 * Goods sent on a Keputusan Retur (SR42, SR44, SR47), with no Invoice: Dr
 * Penampung Retur Penjualan at what waited there / Cr Persediaan at what the
 * stock released, the difference to Selisih Retur Penjualan. Goods whose return
 * reversed HPP itself (before the account existed) are Dr HPP instead. A Barang
 * Jadi Makloon moves at no value and writes nothing.
 */
const REDELIVERY_POSTING: PurposePosting = {
  prepare: async (itemIds) => {
    const r = await prepareCustomerIssue(itemIds, "cogs");
    if (!r.ok) return r;
    const fallback = await fallbackAccounts(["return_holding_account", "sales_return_difference_account"] as const);
    for (const a of r.accounts.values()) Object.assign(a, { holding: fallback.return_holding_account, diff: fallback.sales_return_difference_account });
    return r;
  },
  lock: (tx, sourceId) => lockReturnDecision(tx, sourceId),
  settle: (tx, { issued, sourceId, actorId }) => carryOutDecision(tx, sourceId, new Map(issued.map(({ line }) => [line.source_doc_line_id, line.base_qty])), actorId),
  journal({ checked, issued, dnNo, accounts, released }) {
    const r = checked.decision!;
    const byId = new Map(r.lines.map((l) => [l.id, l]));
    const currencyId = baseCurrencyId!;
    const lines = issued.flatMap(({ line, cost }) => {
      const d = byId.get(line.source_doc_line_id)!;
      const a = accounts.get(line.item_id)!;
      const held = released?.get(line.source_doc_line_id) ?? null;
      const what = `${RETURN_OUTCOME_TEXT[d.outcome]} ${d.itemLabel} · ${qtyText(line.qty)} ${d.uomLabel}`;
      const out: JournalLineInput[] = [];
      if (held === null) {
        if (cost > 0) out.push({ accountId: a.debit, currencyId, rate: 1, debit: cost, credit: 0, description: `HPP ${what}` });
      } else {
        const diff = cost - held;
        const missing = [held > 0 && !a.holding && "Account Penampung Retur Penjualan", diff !== 0 && !a.diff && "Account Selisih Retur Penjualan"].filter(Boolean);
        if (missing.length) throw new Refused({ _form: `Lengkapi Account Mapping dulu: ${missing.join(", ")}.` });
        if (held > 0) out.push({ accountId: a.holding!, partnerId: checked.data.partner_id, currencyId, rate: 1, debit: held, credit: 0, description: what });
        if (diff !== 0) out.push({ accountId: a.diff!, currencyId, rate: 1, debit: diff > 0 ? diff : 0, credit: diff < 0 ? -diff : 0, description: `Selisih ${what}` });
      }
      if (cost > 0) out.push({ accountId: a.credit, currencyId, rate: 1, debit: 0, credit: cost, description: `Keluar ${what}` });
      return out;
    });
    return { description: `${dnNo} · Keputusan Retur ${r.decisionNo} — ${r.customerName}`, lines };
  },
};

const PURPOSE_POSTING: Record<string, PurposePosting> = {
  [SALES_DELIVERY]: SALES_DELIVERY_POSTING,
  [PURCHASE_RETURN]: PURCHASE_RETURN_POSTING,
  [RETURN_REDELIVERY]: REDELIVERY_POSTING,
};

/** The lock every document on a purpose's source takes. */
function lockSource(tx: Prisma.TransactionClient, purpose: string | undefined, sourceId: number): Promise<void> {
  if (purpose === PURCHASE_RETURN) return lockReturnOrder(tx, sourceId);
  if (purpose === RETURN_REDELIVERY) return lockReturnDecision(tx, sourceId);
  return lockDeliveryOrderScope(tx, sourceId);
}

/** A cumulative share of `total` for the quantity after `before` — rounded once each side (P112). */
function cumulativeValue(total: number, whole: number, before: number, qty: number): number {
  if (!(whole > 0)) return 0;
  const upTo = (q: number) => Math.round((total * Math.min(q, whole)) / whole);
  return upTo(before + qty) - upTo(before);
}

/**
 * Why a Delivery Order may not be closed yet, or null: a Delivery Note on it is
 * still Draft. Handed to the Delivery Order's Tutup by the action that composes
 * the two, so neither module reads the other's tables.
 */
export async function liveDeliveryNoteRefusal(tx: Prisma.TransactionClient, deliveryOrderId: number): Promise<string | null> {
  const live = await tx.logDeliveryNote.findMany({
    where: { purpose: SALES_DELIVERY, source_doc_id: deliveryOrderId, status: "Draft" },
    orderBy: { id: "asc" },
    select: { dn_no: true },
  });
  if (!live.length) return null;
  const names = live.map((n) => n.dn_no);
  return `Masih ada Delivery Note Draft: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` dan ${names.length - 3} lainnya` : ""}. Posting atau batalkan dulu.`;
}

/** Why a Purchase Return may not be closed yet, or null: a Delivery Note on it is still Draft. Handed to its Tutup by the action. */
export async function liveReturnNoteRefusal(tx: Prisma.TransactionClient, returnId: number): Promise<string | null> {
  const live = await tx.logDeliveryNote.findMany({ where: { purpose: PURCHASE_RETURN, source_doc_id: returnId, status: "Draft" }, orderBy: { id: "asc" }, select: { dn_no: true } });
  if (!live.length) return null;
  const names = live.map((n) => n.dn_no);
  return `Masih ada Delivery Note Draft: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` dan ${names.length - 3} lainnya` : ""}. Posting atau batalkan dulu.`;
}

/** Why a Keputusan Retur may not be closed yet, or null: a Delivery Note on it is still Draft. Handed to its Tutup by the action. */
export async function liveDecisionNoteRefusal(tx: Prisma.TransactionClient, decisionId: number): Promise<string | null> {
  const live = await tx.logDeliveryNote.findMany({ where: { purpose: RETURN_REDELIVERY, source_doc_id: decisionId, status: "Draft" }, orderBy: { id: "asc" }, select: { dn_no: true } });
  if (!live.length) return null;
  const names = live.map((n) => n.dn_no);
  return `Masih ada Delivery Note Draft: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` dan ${names.length - 3} lainnya` : ""}. Posting atau batalkan dulu.`;
}

/** The Delivery Notes made from a Keputusan Retur, for its own page. */
export async function decisionDeliveryNotes(decisionId: number): Promise<{ id: number; dnNo: string; dnDate: string; status: DeliveryNoteStatus }[]> {
  const rows = await prisma.logDeliveryNote.findMany({ where: { purpose: RETURN_REDELIVERY, source_doc_id: decisionId }, orderBy: [{ dn_date: "asc" }, { id: "asc" }] });
  return rows.map((r) => ({ id: r.id, dnNo: r.dn_no, dnDate: isoDay(r.dn_date), status: r.status as DeliveryNoteStatus }));
}

// ------------------------------------------------------------------- reads

export type DeliveryNoteListRow = {
  id: number;
  dnNo: string;
  dnDate: string;
  status: DeliveryNoteStatus;
  purpose: string;
  sourceId: number;
  sourceNo: string;
  customerOrderNo: string;
  customerLabel: string;
  customerName: string;
  warehouseLabel: string;
  lines: number;
  cost: number;
};

export async function listDeliveryNotes(): Promise<DeliveryNoteListRow[]> {
  const rows = await prisma.logDeliveryNote.findMany({
    orderBy: [{ dn_date: "desc" }, { id: "desc" }],
    include: { partner: true, warehouse: true, _count: { select: { lines: true } } },
  });
  // Numbers only: a list shows which orders, not the orders themselves. A note
  // names its Delivery Order; the PO Customer behind it is asked for (P106).
  const coOf = await customerOrderIdsOfDeliveryOrders([
    ...new Set(rows.filter((r) => r.purpose === SALES_DELIVERY).map((r) => r.source_doc_id)),
  ]);
  const orderNos = await customerOrderNumbersByIds([...new Set(coOf.values())]);
  return rows.map((r) => ({
    id: r.id,
    dnNo: r.dn_no,
    dnDate: isoDay(r.dn_date),
    status: r.status as DeliveryNoteStatus,
    purpose: r.purpose,
    sourceId: r.source_doc_id,
    sourceNo: r.source_no,
    customerOrderNo: orderNos.get(coOf.get(r.source_doc_id) ?? 0) ?? "",
    customerLabel: r.partner.partner_label,
    customerName: r.partner.partner_name,
    warehouseLabel: r.warehouse.warehouse_label,
    lines: r._count.lines,
    cost: r.base_cost_amount.toNumber(),
  }));
}

export type DeliveryNoteView = {
  id: number;
  dnNo: string;
  status: DeliveryNoteStatus;
  /** Copied from its source, never chosen: what a printout names (P429). */
  partnerId: number;
  addressId: number;
  sourceNo: string;
  header: DeliveryNoteHeaderInput;
  lines: (DeliveryNoteLineInput & {
    /** The stored line's id — what an Invoice names (U17). */
    id: number;
    itemId: number;
    uomId: number;
    uomFactor: number;
    baseQty: number;
    /** Σ its tracking rows' cost — the summary of what the stock released. */
    cost: number;
    /** The tracking rows, as stored on the note (snapshotted lot no and expiry): the detail and its value. */
    pickedLots: {
      lotId: number;
      locationId: number | null;
      locationLabel: string | null;
      statusId: number;
      statusLabel: string;
      statusName: string;
      lotNo: string;
      expiry: string | null;
      baseQty: number;
      cost: number;
    }[];
  })[];
  cost: number;
  journalId: number | null;
  journalNo: string | null;
  cancelReason: string | null;
};

export async function getDeliveryNote(id: number): Promise<DeliveryNoteView | null> {
  const n = await prisma.logDeliveryNote.findUnique({
    where: { id },
    include: {
      lines: { include: { trackings: { orderBy: { pick_no: "asc" }, include: { stock_status: { select: { status_label: true, status_name: true } } } } } },
    },
  });
  if (!n) return null;
  const input = asInput(n);
  const sorted = [...n.lines].sort((a, b) => a.line_no - b.line_no);
  const journalNo = n.journal_id ? ((await journalNumbersByIds([n.journal_id])).get(n.journal_id) ?? null) : null;
  const locations = await locationLabelsByIds(n.lines.flatMap((l) => l.trackings.flatMap((p) => (p.location_id ? [p.location_id] : []))));
  return {
    id: n.id,
    dnNo: n.dn_no,
    status: n.status as DeliveryNoteStatus,
    partnerId: n.partner_id,
    addressId: n.address_id,
    sourceNo: n.source_no,
    header: input.header,
    lines: input.lines.map((l, i) => ({
      ...l,
      id: sorted[i].id,
      itemId: sorted[i].item_id,
      uomId: sorted[i].uom_id,
      uomFactor: sorted[i].uom_factor.toNumber(),
      baseQty: sorted[i].base_qty.toNumber(),
      cost: sorted[i].base_cost_amount.toNumber(),
      pickedLots: sorted[i].trackings.map((p) => ({
        lotId: p.tracking_id,
        locationId: p.location_id,
        locationLabel: p.location_id ? (locations.get(p.location_id) ?? null) : null,
        statusId: p.stock_status_id,
        statusLabel: p.stock_status.status_label,
        statusName: p.stock_status.status_name,
        lotNo: p.tracking_no,
        expiry: p.expiry_date ? isoDay(p.expiry_date) : null,
        baseQty: p.base_qty.toNumber(),
        cost: p.base_cost_amount.toNumber(),
      })),
    })),
    cost: n.base_cost_amount.toNumber(),
    journalId: n.journal_id,
    journalNo,
    cancelReason: n.status_reason,
  };
}

/** Delivery Note numbers by id, for the audit panel. */
/**
 * For the Lokasi Gudang master (P267): how many Draft Delivery Notes take
 * goods out of the warehouse, and which of the locations named a pick of any
 * note takes goods from.
 */
export async function deliveryNoteLocationUse(warehouseId: number, locationIds: number[]): Promise<{ drafts: number; named: Set<number> }> {
  const [drafts, named] = await Promise.all([
    prisma.logDeliveryNote.count({ where: { warehouse_id: warehouseId, status: "Draft" } }),
    locationIds.length
      ? prisma.logDeliveryNoteTracking.findMany({ where: { location_id: { in: locationIds } }, distinct: ["location_id"], select: { location_id: true } })
      : [],
  ]);
  return { drafts, named: new Set(named.flatMap((r) => (r.location_id ? [r.location_id] : []))) };
}

export async function deliveryNoteNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.logDeliveryNote.findMany({ where: { id: { in: ids } }, select: { id: true, dn_no: true } });
  return new Map(rows.map((r) => [r.id, r.dn_no]));
}

/**
 * A Delivery Order's shipping, for its own page: the notes made from it, and
 * per line what they hold (sent or reserved by a Draft) and what has left. The
 * Delivery Order's page composes this with its own record.
 */
export type DeliveryOrderNotes = {
  notes: { id: number; dnNo: string; dnDate: string; status: DeliveryNoteStatus }[];
  lines: DnSourceLine[];
};

export async function deliveryOrderNotes(deliveryOrderId: number): Promise<DeliveryOrderNotes> {
  const [rows, [source]] = await Promise.all([
    prisma.logDeliveryNote.findMany({
      where: { purpose: SALES_DELIVERY, source_doc_id: deliveryOrderId },
      orderBy: [{ dn_date: "asc" }, { id: "asc" }],
    }),
    sourceOptions(prisma, { ids: [deliveryOrderId] }, null),
  ]);
  return {
    notes: rows.map((r) => ({ id: r.id, dnNo: r.dn_no, dnDate: isoDay(r.dn_date), status: r.status as DeliveryNoteStatus })),
    lines: source?.lines ?? [],
  };
}

// ------------------------------------------------------------- for the Invoice

/**
 * A Delivery Note line as an Invoice Penjualan reads it (U17): a quantity that
 * left, of one PO Customer line, on a posted note with its Tanggal Kirim.
 * The Invoice takes the line whole; it names it by id and prices it from the
 * PO Customer line. A posted note never changes, so what an Invoice bills
 * does not move.
 */
export type InvoiceSourceLine = {
  id: number;
  deliveryNoteId: number;
  dnNo: string;
  dnDate: string;
  status: DeliveryNoteStatus;
  customerOrderId: number;
  customerOrderLineId: number;
  salesOrderNo: string;
  itemLabel: string;
  itemName: string;
  uomLabel: string;
  /** What is left to bill: what left less what posted returns brought back (P287 step 3). */
  qty: number;
  /** What posted returns brought back, in the line's unit. */
  returnedQty: number;
  /** The item and the base quantity that left — what a Sales Return takes back (P287). */
  itemId: number;
  baseQty: number;
  /** The lots it left from, as printed on the note. */
  lots: string[];
};

/**
 * Lines of posted notes — of the orders named, or every order — or the lines
 * named, whatever their note's status, for a stored Invoice.
 */
/**
 * Every posted note line, as ids only, with its PO Customer — cheap enough
 * to read whole, so the Invoice form can find the orders that still have
 * something to bill before it loads any order in full.
 */
export async function postedNoteLineIds(db: Db = prisma): Promise<{ id: number; customerOrderId: number }[]> {
  const rows = await db.logDeliveryNoteLine.findMany({
    // A line returned in full has nothing left to bill or to return (P287).
    where: { delivery_note: { purpose: SALES_DELIVERY, status: "Posted" }, returned_qty: { lt: prisma.logDeliveryNoteLine.fields.base_qty } },
    select: { id: true, delivery_note: { select: { source_doc_id: true } } },
  });
  const coOf = await customerOrderIdsOfDeliveryOrders([...new Set(rows.map((r) => r.delivery_note.source_doc_id))], db);
  return rows.map((r) => ({ id: r.id, customerOrderId: coOf.get(r.delivery_note.source_doc_id) ?? 0 }));
}

export async function invoiceSourceLines(
  filter: { customerOrderIds?: number[]; lineIds?: number[] },
  db: Db = prisma
): Promise<InvoiceSourceLine[]> {
  // A sale's notes name their Delivery Order; the orders' Delivery Orders are asked for (P106).
  const doIds = filter.customerOrderIds ? await deliveryOrderIdsOfCustomerOrders(filter.customerOrderIds, db) : null;
  const notes = await db.logDeliveryNote.findMany({
    where: filter.lineIds
      ? { purpose: SALES_DELIVERY, lines: { some: { id: { in: filter.lineIds } } } }
      : { purpose: SALES_DELIVERY, status: "Posted", ...(doIds ? { source_doc_id: { in: doIds } } : {}) },
    orderBy: [{ dn_date: "asc" }, { id: "asc" }],
    include: { lines: { include: { trackings: { orderBy: { pick_no: "asc" } } }, orderBy: { line_no: "asc" } } },
  });
  if (!notes.length) return [];
  const sources = await deliveryNoteSources({ ids: [...new Set(notes.map((n) => n.source_doc_id))] }, db);
  const coOf = new Map(sources.map((s) => [s.id, s.customerOrderId]));
  const doLine = new Map(sources.flatMap((s) => s.lines.map((l) => [l.id, l] as const)));
  return notes.flatMap((n) =>
    n.lines
      .filter((l) => !filter.lineIds || filter.lineIds.includes(l.id))
      .map((l) => {
        const d = doLine.get(l.source_doc_line_id);
        return {
          id: l.id,
          deliveryNoteId: n.id,
          dnNo: n.dn_no,
          dnDate: isoDay(n.dn_date),
          status: n.status as DeliveryNoteStatus,
          customerOrderId: coOf.get(n.source_doc_id) ?? 0,
          customerOrderLineId: d?.customerOrderLineId ?? 0,
          salesOrderNo: d?.salesOrderNo ?? "",
          itemLabel: d?.itemLabel ?? "",
          itemName: d?.itemName ?? "",
          uomLabel: d?.uomLabel ?? "",
          // Sales sell in the base unit (P108), so the factor is 1; divided anyway to stay in the line's unit.
          qty: l.qty.toNumber() - l.returned_qty.toNumber() / l.uom_factor.toNumber(),
          returnedQty: l.returned_qty.toNumber() / l.uom_factor.toNumber(),
          itemId: l.item_id,
          baseQty: l.base_qty.toNumber(),
          lots: l.trackings.map((p) => p.tracking_no),
        };
      })
  );
}

// ------------------------------------------------- for a sales return (P288)

/**
 * What left on a posted note line, bucket by bucket, as a returning Receipt
 * Note reads it: each tracking row's lot, location, status, base quantity and
 * the value it left at (P114), with the note's warehouse.
 */
export type ReturnSourceTracking = {
  id: number;
  deliveryNoteLineId: number;
  trackingId: number;
  trackingNo: string;
  expiryDate: string;
  locationId: number | null;
  baseQty: number;
  cost: number;
  statusId: number;
};

export async function returnSourceTrackings(
  lineIds: number[],
  db: Db = prisma
): Promise<{ warehouseOf: Map<number, number>; trackings: ReturnSourceTracking[] }> {
  if (!lineIds.length) return { warehouseOf: new Map(), trackings: [] };
  const lines = await db.logDeliveryNoteLine.findMany({
    where: { id: { in: lineIds }, delivery_note: { purpose: SALES_DELIVERY, status: "Posted" } },
    include: { delivery_note: { select: { warehouse_id: true } }, trackings: { orderBy: { pick_no: "asc" } } },
  });
  return {
    warehouseOf: new Map(lines.map((l) => [l.id, l.delivery_note.warehouse_id])),
    trackings: lines.flatMap((l) =>
      l.trackings.map((t) => ({
        id: t.id,
        deliveryNoteLineId: l.id,
        trackingId: t.tracking_id,
        trackingNo: t.tracking_no,
        expiryDate: isoDay(t.expiry_date),
        locationId: t.location_id,
        baseQty: t.base_qty.toNumber(),
        cost: t.base_cost_amount.toNumber(),
        statusId: t.stock_status_id,
      }))
    ),
  };
}

// ------------------------------- for the Keputusan Retur Pembelian (P423)

/** A posted Delivery Note `purchase_return` as its decision reads it: each line, whether it was billed when it left, what of it still waits, and the lots it left as. */
export type PostedPurchaseReturnNote = {
  id: number;
  dnNo: string;
  dnDate: string;
  warehouseId: number;
  purchaseReturnId: number;
  returnNo: string;
  supplierReturnNo: string | null;
  purchaseOrderId: number;
  orderNo: string;
  supplierId: number;
  supplierLabel: string;
  supplierName: string;
  lines: {
    id: number;
    receiptNoteLineId: number;
    itemId: number;
    itemLabel: string;
    itemName: string;
    uomId: number;
    uomLabel: string;
    hasExpiry: boolean;
    baseQty: number;
    invoiced: boolean;
    held: number;
    trackings: ReturnSourceTracking[];
  }[];
};

/**
 * Those notes: the ones named, a Purchase Return's, or every one.
 * shortcut: without a filter it reads every posted purchase return; filter by date once they pile up.
 */
export async function postedPurchaseReturnNotes(filter: { ids?: number[]; purchaseReturnId?: number }, db: Db = prisma): Promise<PostedPurchaseReturnNote[]> {
  const rows = await db.logDeliveryNote.findMany({
    where: { purpose: PURCHASE_RETURN, status: "Posted", ...(filter.ids ? { id: { in: filter.ids } } : {}), ...(filter.purchaseReturnId ? { source_doc_id: filter.purchaseReturnId } : {}) },
    orderBy: [{ dn_date: "asc" }, { id: "asc" }],
    include: { lines: { orderBy: { line_no: "asc" }, include: { item: true, uom: true, trackings: { orderBy: { pick_no: "asc" } } } } },
  });
  if (!rows.length) return [];
  const returns = new Map((await shippableReturns({ ids: [...new Set(rows.map((r) => r.source_doc_id))] }, db)).map((r) => [r.id, r]));
  return rows.flatMap((n) => {
    const ret = returns.get(n.source_doc_id);
    if (!ret) return [];
    const from = new Map(ret.lines.map((l) => [l.id, l.receiptNoteLineId]));
    return [
      {
        id: n.id,
        dnNo: n.dn_no,
        dnDate: isoDay(n.dn_date),
        warehouseId: n.warehouse_id,
        purchaseReturnId: ret.id,
        returnNo: ret.returnNo,
        supplierReturnNo: ret.supplierReturnNo,
        purchaseOrderId: ret.orderId,
        orderNo: ret.orderNo,
        supplierId: ret.supplierId,
        supplierLabel: ret.supplierLabel,
        supplierName: ret.supplierName,
        lines: n.lines.map((l) => ({
          id: l.id,
          receiptNoteLineId: from.get(l.source_doc_line_id) ?? 0,
          itemId: l.item_id,
          itemLabel: l.item.item_label,
          itemName: l.item.item_name,
          uomId: l.uom_id,
          uomLabel: l.uom.uom_label,
          hasExpiry: l.item.has_expiry,
          baseQty: l.base_qty.toNumber(),
          invoiced: l.is_invoiced === true,
          held: l.base_held_amount?.toNumber() ?? 0,
          trackings: l.trackings.map((t) => ({
            id: t.id,
            deliveryNoteLineId: l.id,
            trackingId: t.tracking_id,
            trackingNo: t.tracking_no,
            expiryDate: isoDay(t.expiry_date),
            locationId: t.location_id,
            baseQty: t.base_qty.toNumber(),
            cost: t.base_cost_amount.toNumber(),
            statusId: t.stock_status_id,
          })),
        })),
      },
    ];
  });
}

/**
 * What a Keputusan Retur Pembelian's line takes off Penampung Retur Pembelian as
 * it is carried out: its share of what still waits on the Delivery Note line,
 * the last one taking all of it, as `releaseHeldReturn` does for a customer's.
 * The caller holds the Purchase Order's lock.
 */
export async function releaseHeldPurchaseReturn(tx: Prisma.TransactionClient, lineId: number, qty: number, before: number): Promise<number> {
  const row = await tx.logDeliveryNoteLine.findUniqueOrThrow({ where: { id: lineId }, select: { base_held_amount: true, base_qty: true } });
  const held = row.base_held_amount?.toNumber() ?? 0;
  const left = units(row.base_qty.toNumber()) - units(before);
  const out = units(qty) >= left ? held : Math.round((held * units(qty)) / left);
  if (out) await tx.logDeliveryNoteLine.update({ where: { id: lineId }, data: { base_held_amount: { decrement: out } } });
  return out;
}

/**
 * Whether these note lines were billed, and what of their cost still waits on
 * Barang Terkirim Belum Ditagih (P413) — read inside a return's posting, the PO
 * Customer locked, so an Invoice cannot land in between.
 */
export async function noteLineClearing(tx: Prisma.TransactionClient, lineIds: number[]): Promise<Map<number, { billed: boolean; unbilled: number }>> {
  const rows = await tx.logDeliveryNoteLine.findMany({ where: { id: { in: lineIds } }, select: { id: true, billed_qty: true, base_unbilled_amount: true } });
  return new Map(rows.map((r) => [r.id, { billed: r.billed_qty.toNumber() > 0, unbilled: r.base_unbilled_amount.toNumber() }]));
}

/**
 * Records what a posted return brought back of these note lines (P288), inside
 * its posting transaction, with the value it took off the clearing account
 * (`cleared`, 0 for goods already billed); the CHECKs keep both within what left.
 */
export async function recordDeliveryNoteReturned(tx: Prisma.TransactionClient, back: Map<number, { qty: number; cleared: number }>): Promise<void> {
  for (const [lineId, b] of back) {
    await tx.logDeliveryNoteLine.update({
      where: { id: lineId },
      data: { returned_qty: { increment: b.qty }, base_unbilled_amount: { decrement: b.cleared } },
    });
  }
}

/** What an Invoice takes off the clearing account for one note line: its HPP (P413). */
export type BilledNoteLine = { itemId: number; what: string; cost: number };

/**
 * An Invoice posting bills these note lines (P413, SR33): what is left of each
 * after returns is billed, and whatever still waits on Barang Terkirim Belum
 * Ditagih is released whole for the Invoice to book as HPP. A line posted before
 * P413, or carried at no value, waits with nothing and releases nothing.
 */
export async function billDeliveryNoteLines(tx: Prisma.TransactionClient, lineIds: number[]): Promise<BilledNoteLine[]> {
  const rows = await tx.logDeliveryNoteLine.findMany({
    where: { id: { in: lineIds } },
    orderBy: { id: "asc" },
    include: { item: { select: { item_label: true, base_uom: { select: { uom_label: true } } } } },
  });
  const out: BilledNoteLine[] = [];
  for (const r of rows) {
    const left = r.base_qty.minus(r.returned_qty);
    await tx.logDeliveryNoteLine.update({ where: { id: r.id }, data: { billed_qty: left, base_unbilled_amount: 0 } });
    const cost = r.base_unbilled_amount.toNumber();
    if (cost > 0) out.push({ itemId: r.item_id, what: `${r.item.item_label} · ${qtyText(left.toNumber())} ${r.item.base_uom.uom_label}`, cost });
  }
  return out;
}

/** Posted note lines some of which came back (P292): where a Credit Note may start. */
export async function returnedNoteLineIds(db: Db = prisma): Promise<number[]> {
  const rows = await db.logDeliveryNoteLine.findMany({
    where: { delivery_note: { purpose: SALES_DELIVERY, status: "Posted" }, returned_qty: { gt: 0 } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Drafts dated up to a day — the month-end close's checklist (R28). */
export async function draftDeliveryNotesUpTo(to: Date, db: Db = prisma): Promise<number> {
  return db.logDeliveryNote.count({ where: { status: "Draft", dn_date: { lte: to } } });
}

/**
 * What posted sales Delivery Notes took of each item, in its base unit, dated
 * from–to inclusive — the qty sold Penutupan HPP Makloon reads (M18).
 */
export async function deliveredQtyByItems(itemIds: number[], from: Date, to: Date, db: Db = prisma): Promise<Map<number, number>> {
  if (!itemIds.length) return new Map();
  const rows = await db.logDeliveryNoteLine.groupBy({
    by: ["item_id"],
    where: { item_id: { in: itemIds }, delivery_note: { purpose: { in: SOLD_PURPOSES }, status: "Posted", dn_date: { gte: from, lte: to } } },
    _sum: { base_qty: true },
  });
  return new Map(rows.map((r) => [r.item_id, r._sum.base_qty?.toNumber() ?? 0]));
}

/** Posted sales Delivery Notes of these items in [from, to], with what each took of them (Penutupan HPP Makloon's documents). */
export async function salesDeliveriesOfItems(itemIds: number[], from: Date, to: Date, db: Db = prisma) {
  if (!itemIds.length) return [];
  const rows = await db.logDeliveryNote.findMany({
    where: { purpose: { in: SOLD_PURPOSES }, status: "Posted", dn_date: { gte: from, lte: to }, lines: { some: { item_id: { in: itemIds } } } },
    select: { id: true, dn_no: true, dn_date: true, partner: { select: { partner_label: true, partner_name: true } }, lines: { where: { item_id: { in: itemIds } }, select: { item_id: true, base_qty: true } } },
    orderBy: [{ dn_date: "asc" }, { dn_no: "asc" }],
  });
  return rows.map((r) => ({ id: r.id, no: r.dn_no, date: r.dn_date, partner: r.partner?.partner_name ?? "", lines: r.lines.map((l) => ({ itemId: l.item_id, qty: l.base_qty.toNumber() })) }));
}

/** The days sales Delivery Notes, Draft or Posted, moved any of these items in [from, to] (Penutupan HPP Makloon's activity). */
export async function deliveryDaysOfItems(itemIds: number[], from: Date, to: Date, db: Db = prisma): Promise<Date[]> {
  if (!itemIds.length) return [];
  const rows = await db.logDeliveryNote.findMany({
    where: { purpose: { in: SOLD_PURPOSES }, status: { in: ["Draft", "Posted"] }, dn_date: { gte: from, lte: to }, lines: { some: { item_id: { in: itemIds } } } },
    select: { dn_date: true },
    distinct: ["dn_date"],
  });
  return rows.map((r) => r.dn_date);
}

/** Drafts of sales Delivery Notes holding any of these items, dated up to a day (Penutupan HPP Makloon's checklist). */
export async function draftDeliveryNotesOfItems(itemIds: number[], to: Date, db: Db = prisma): Promise<string[]> {
  if (!itemIds.length) return [];
  const rows = await db.logDeliveryNote.findMany({
    where: { status: "Draft", dn_date: { lte: to }, lines: { some: { item_id: { in: itemIds } } } },
    select: { dn_no: true },
    orderBy: { dn_no: "asc" },
  });
  return rows.map((r) => r.dn_no);
}

export type LotDelivery = { lotId: number; noteId: number; noteNo: string; date: string; partnerLabel: string; partnerName: string; baseQty: number };

/** Posted Delivery Notes that took these lots — where goods went to the customer (Telusur Produksi, R27). */
export async function deliveriesOfLots(lotIds: number[]): Promise<LotDelivery[]> {
  if (!lotIds.length) return [];
  const rows = await prisma.logDeliveryNoteTracking.findMany({
    where: { tracking_id: { in: lotIds }, line: { delivery_note: { status: "Posted" } } },
    include: { line: { include: { delivery_note: { include: { partner: { select: { partner_label: true, partner_name: true } } } } } } },
  });
  return rows.map((r) => ({
    lotId: r.tracking_id,
    noteId: r.line.delivery_note.id,
    noteNo: r.line.delivery_note.dn_no,
    date: r.line.delivery_note.dn_date.toISOString().slice(0, 10),
    partnerLabel: r.line.delivery_note.partner.partner_label,
    partnerName: r.line.delivery_note.partner.partner_name,
    baseQty: r.base_qty.toNumber(),
  }));
}
