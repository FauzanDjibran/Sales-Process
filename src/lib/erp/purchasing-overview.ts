import "server-only";

import type { QueueCell, QueueTileData } from "@/components/ui/queue-tile";
import { formatDate, formatNumber, formatQty, todayIso } from "@/lib/format";
import { purchaseInvoiceOptions } from "./ap-invoice";
import { receivedByRequestLines, requestLinesOnRunningOrders, type OrderLineToReceive } from "./purchase-order";
import type { PcnDecision } from "./ap-credit-note";
import { shippableReturns } from "./purchase-return";
import type { DecisionNote } from "./purchase-return-decision";
import type { RdSourceOption } from "./receipt-note";
import { RETURN_OUTCOME_TEXT } from "./return-decision-workflow";
import { PURCHASE_ORDER_KINDS } from "./purchase-order-workflow";
import { purchaseOrderSourceLines } from "./purchase-request";
import { PURCHASE_REQUEST_KINDS, kindOfItemType, type PurchaseRequestKind } from "./purchase-request-workflow";

/**
 * The work tiles above the Purchase Request, Purchase Order and Receipt Note
 * registers (`Purchasing-Overview-Plan.md`): what is still to be ordered or
 * received — never a count of documents by status (the user, 04/12/2026). A
 * tile lists everything open, never only what a date window catches (P414):
 * the date is a tag on the row. Composes the request and order modules (§3.1);
 * reads no table.
 */

/** How near a date counts as soon (the user, 04/12/2026). */
export const SOON_DAYS = 7;

const DAY = 86_400_000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);

/** The tag beside a date still to be met: late, today, or within the soon days. */
export function dueTag(date: string, today: string): QueueCell["tag"] {
  const days = Math.round((Date.parse(date) - Date.parse(today)) / DAY);
  if (days < 0) return { text: `Terlambat ${-days} hari`, tone: "t-bad" };
  if (days === 0) return { text: "Hari ini", tone: "t-warn" };
  if (days <= SOON_DAYS) return { text: `H-${days}`, tone: "t-warn" };
  return undefined;
}

export const qty = (n: number, uom: string): QueueCell => ({ text: `${formatQty(n)} ${uom}`, mono: true });
export const count = (keys: (string | number)[]) => new Set(keys).size;
export const plural = (n: number, noun: string) => `${formatNumber(n)} ${noun}`;

// ------------------------------------------------------------ Purchase Request

/** A request line with what was ordered and received of it, in base units. */
export type RequestProgress = {
  lineId: number;
  requestId: number;
  requestNo: string;
  requestOpen: boolean;
  itemLabel: string;
  itemName: string;
  uomLabel: string;
  neededDate: string;
  qty: number;
  ordered: number;
  received: number;
};

/** Lines still in progress: to be ordered (on an Open request) or ordered and not all received. */
export async function requestProgress(kind: PurchaseRequestKind): Promise<RequestProgress[]> {
  const itemType = PURCHASE_REQUEST_KINDS[kind].itemType;
  const lines = await purchaseOrderSourceLines({ itemType, ids: await requestLinesOnRunningOrders(itemType) });
  const received = await receivedByRequestLines(lines.map((l) => l.id));
  return lines
    .map((l) => ({
      lineId: l.id,
      requestId: l.requestId,
      requestNo: l.requestNo,
      requestOpen: l.requestOpen,
      itemLabel: l.itemLabel,
      itemName: l.itemName,
      uomLabel: l.uomLabel,
      neededDate: l.neededDate,
      qty: l.qty,
      ordered: l.ordered,
      received: received.get(l.id) ?? 0,
    }))
    .filter((l) => toOrder(l) || toReceive(l));
}

const toOrder = (l: RequestProgress) => l.requestOpen && l.ordered < l.qty;
const toReceive = (l: RequestProgress) => l.received < l.ordered;

export function requestTiles(kind: PurchaseRequestKind, lines: RequestProgress[], today = todayIso()): QueueTileData[] {
  const path = PURCHASE_REQUEST_KINDS[kind].path;
  const goods = kind === "goods";
  const columns = [
    { label: "Purchase Request", width: 170 },
    { label: goods ? "Barang" : "Jasa" },
    { label: "Dibutuhkan", width: 190 },
    { label: "Diminta", num: true, width: 110 },
    { label: "Di-PO", num: true, width: 110 },
    { label: "Diterima", num: true, width: 110 },
  ];
  const rows = (list: RequestProgress[]) =>
    list.map((l) => ({
      key: String(l.lineId),
      cells: [
        { text: l.requestNo, href: `${path}/${l.requestId}` },
        { text: l.itemLabel, sub: l.itemName },
        { text: formatDate(l.neededDate), tag: l.received < l.qty ? dueTag(l.neededDate, today) : undefined },
        qty(l.qty, l.uomLabel),
        qty(l.ordered, l.uomLabel),
        qty(l.received, l.uomLabel),
      ],
    }));
  const ordering = lines.filter(toOrder);
  const receiving = lines.filter(toReceive);
  const subtitle = "Per baris: yang diminta, yang sudah masuk Purchase Order, dan yang sudah diterima";
  return [
    {
      key: "to-order",
      icon: "clip",
      tone: "t-info",
      label: "Belum di-PO",
      value: count(ordering.map((l) => l.requestId)),
      unit: "PR",
      detail: `${plural(ordering.length, "baris")} masih menunggu Purchase Order`,
      title: "Belum di-PO",
      subtitle,
      columns,
      rows: rows(ordering),
      empty: "Semua permintaan sudah masuk Purchase Order.",
    },
    {
      key: "to-receive",
      icon: goods ? "truck" : "check",
      tone: "t-vio",
      label: `Di-PO, ${goods ? "Barang" : "Jasa"} Belum Diterima`,
      value: count(receiving.map((l) => l.requestId)),
      unit: "PR",
      detail: `${plural(receiving.length, "baris")} menunggu penerimaan`,
      title: `Di-PO, ${goods ? "Barang" : "Jasa"} Belum Diterima`,
      subtitle,
      columns,
      rows: rows(receiving),
      empty: "Semua yang sudah dipesan sudah diterima.",
    },
  ];
}

// ------------------------------------------------------------ Purchase Order

/** Open request lines of one kind with something left to order: the queue a Purchase Order is made from. */
export async function requestsToOrder(kind: PurchaseRequestKind) {
  const lines = await purchaseOrderSourceLines({ itemType: PURCHASE_REQUEST_KINDS[kind].itemType });
  return lines.filter((l) => l.requestOpen && l.ordered < l.qty);
}

const arrivalColumns = (withWarehouse: boolean) => [
  { label: "Purchase Order", width: 170 },
  { label: "Supplier", width: 170 },
  ...(withWarehouse ? [{ label: "Gudang", width: 90 }] : []),
  { label: "Barang / Jasa" },
  { label: "Tgl Kirim", width: 190 },
  { label: "Dipesan", num: true, width: 100 },
  { label: "Diterima", num: true, width: 100 },
];

const arrivalRows = (list: OrderLineToReceive[], today: string, withWarehouse: boolean, canSeeOrders: boolean) =>
  list.map((l, i) => ({
    key: `${l.orderId}-${i}`,
    cells: [
      { text: l.orderNo, href: canSeeOrders ? `${PURCHASE_ORDER_KINDS[kindOfItemType(l.itemType)].path}/${l.orderId}` : undefined },
      { text: l.supplierLabel, sub: l.supplierName },
      ...(withWarehouse ? [{ text: l.warehouseLabel ?? "—" }] : []),
      { text: l.itemLabel, sub: l.itemName },
      { text: formatDate(l.deliveryDate), tag: dueTag(l.deliveryDate, today) },
      qty(l.qty, l.uomLabel),
      qty(l.received, l.uomLabel),
    ],
  }));

/** Every Open Purchase Order not received in full; the late ones are tagged and counted, not filtered. */
function waitingTile(label: string, lines: OrderLineToReceive[], today: string, withWarehouse: boolean, canSeeOrders: boolean): QueueTileData {
  const late = count(lines.filter((l) => l.deliveryDate < today).map((l) => l.orderId));
  return {
    key: "waiting",
    icon: "truck",
    tone: late ? "t-bad" : "t-info",
    label,
    value: count(lines.map((l) => l.orderId)),
    unit: "PO",
    detail: `${plural(count(lines.map((l) => l.supplierLabel)), "supplier")} · ${plural(lines.length, "baris")}${late ? ` · ${late} PO terlambat` : ""}`,
    title: label,
    subtitle: "Purchase Order Open yang masih bersisa untuk diterima, Tanggal Kirim terdekat lebih dulu",
    columns: arrivalColumns(withWarehouse),
    rows: arrivalRows(lines, today, withWarehouse, canSeeOrders),
    empty: "Tidak ada pesanan yang menunggu diterima.",
  };
}

export function orderTiles(
  kind: PurchaseRequestKind,
  requests: Awaited<ReturnType<typeof requestsToOrder>>,
  lines: OrderLineToReceive[],
  today = todayIso()
): QueueTileData[] {
  const path = PURCHASE_REQUEST_KINDS[kind].path;
  const nearest = requests.reduce<string | null>((m, l) => (m === null || l.neededDate < m ? l.neededDate : m), null);
  const queue: QueueTileData = {
    key: "requests",
    icon: "clip",
    tone: "t-info",
    label: "Purchase Request Belum di-PO",
    value: count(requests.map((l) => l.requestId)),
    unit: "PR",
    detail: nearest ? `${plural(requests.length, "baris")} · terdekat ${formatDate(nearest)}` : undefined,
    title: "Purchase Request Belum di-PO",
    subtitle: "Baris Purchase Request Open yang masih bersisa untuk dipesan, kebutuhan terdekat lebih dulu",
    columns: [
      { label: "Purchase Request", width: 170 },
      { label: kind === "goods" ? "Barang" : "Jasa" },
      { label: "Dibutuhkan", width: 190 },
      { label: "Diminta", num: true, width: 110 },
      { label: "Sudah di-PO", num: true, width: 110 },
      { label: "Sisa", num: true, width: 110 },
    ],
    rows: requests.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.requestNo, href: `${path}/${l.requestId}` },
        { text: l.itemLabel, sub: l.itemName },
        { text: formatDate(l.neededDate), tag: dueTag(l.neededDate, today) },
        qty(l.qty, l.uomLabel),
        qty(l.ordered, l.uomLabel),
        qty(l.qty - l.ordered, l.uomLabel),
      ],
    })),
    empty: "Semua Purchase Request sudah dipesan.",
  };
  return [queue, waitingTile("PO Belum Diterima", lines, today, false, true)];
}

// ------------------------------------------------------------ Receipt Note

export function receiptTiles(lines: OrderLineToReceive[], canSeeOrders: boolean, today = todayIso()): QueueTileData[] {
  return [waitingTile("PO Menunggu Diterima", lines, today, true, canSeeOrders)];
}

/** Something still left: quantities carry four decimals (P359), so dust below that is none. */
export const hasRest = (qty: number, done: number) => qty - done > 0.00005;

// ------------------------------------------------------------ Invoice Pembelian

/** A posted Receipt Note line no live Invoice Pembelian bills yet: Finance's queue (P128). */
export type ReceiptLineToBill = {
  lineId: number;
  receiptNoteId: number;
  rnNo: string;
  rnDate: string;
  orderId: number;
  orderNo: string;
  itemType: "Barang" | "Jasa";
  supplierLabel: string;
  supplierName: string;
  itemLabel: string;
  itemName: string;
  uomLabel: string;
  qty: number;
};

export async function receiptLinesToBill(): Promise<ReceiptLineToBill[]> {
  const { orders } = await purchaseInvoiceOptions();
  return orders
    .flatMap((o) =>
      o.receiptLines
        .filter((l) => !l.billedBy)
        .map((l) => ({
          lineId: l.id,
          receiptNoteId: l.receiptNoteId,
          rnNo: l.rnNo,
          rnDate: l.rnDate,
          orderId: o.id,
          orderNo: o.orderNo,
          itemType: o.itemType,
          supplierLabel: o.supplierLabel,
          supplierName: o.supplierName,
          itemLabel: l.itemLabel,
          itemName: l.itemName,
          uomLabel: l.uomLabel,
          qty: l.qty,
        }))
    )
    .sort((a, b) => a.rnDate.localeCompare(b.rnDate));
}

export function purchaseBillingTile(lines: ReceiptLineToBill[], today = todayIso()): QueueTileData {
  const old = lines.filter((l) => l.rnDate < addDays(today, -SOON_DAYS)).length;
  return {
    key: "to-bill",
    icon: "file",
    tone: old ? "t-warn" : "t-info",
    label: "Receipt Note Belum Ditagih",
    value: count(lines.map((l) => l.receiptNoteId)),
    unit: "RN",
    detail: `${plural(count(lines.map((l) => l.supplierLabel)), "supplier")} · ${plural(lines.length, "baris")}${old ? ` · ${old} lewat ${SOON_DAYS} hari` : ""}`,
    title: "Receipt Note Belum Ditagih",
    subtitle: "Barang dan jasa yang sudah diterima tetapi belum masuk Invoice Pembelian, terlama lebih dulu",
    columns: [
      { label: "Receipt Note", width: 170 },
      { label: "Tgl Terima", width: 110 },
      { label: "Purchase Order", width: 170 },
      { label: "Supplier", width: 170 },
      { label: "Barang / Jasa" },
      { label: "Qty", num: true, width: 110 },
    ],
    rows: lines.map((l) => ({
      key: String(l.lineId),
      cells: [
        { text: l.rnNo, href: `/inventory/receipt-note/${l.receiptNoteId}` },
        { text: formatDate(l.rnDate) },
        { text: l.orderNo, href: `${PURCHASE_ORDER_KINDS[kindOfItemType(l.itemType)].path}/${l.orderId}` },
        { text: l.supplierLabel, sub: l.supplierName },
        { text: l.itemLabel, sub: l.itemName },
        qty(l.qty, l.uomLabel),
      ],
    })),
    empty: "Semua yang diterima sudah ditagih.",
  };
}

// ------------------------------------------------------------ Purchase Return

/** Open Purchase Return lines not all sent back yet (P384). */
export async function purchaseReturnsToShip() {
  const returns = await shippableReturns({ openOnly: true });
  return returns.flatMap((r) => r.lines.filter((l) => hasRest(l.baseQty, l.shippedBaseQty)).map((l) => ({ ...l, ret: r })));
}

export function purchaseReturnTile(lines: Awaited<ReturnType<typeof purchaseReturnsToShip>>, label: string): QueueTileData {
  return {
    key: "return-to-ship",
    icon: "truck",
    tone: "t-vio",
    label,
    value: count(lines.map((l) => l.ret.id)),
    unit: "retur",
    detail: `${plural(count(lines.map((l) => l.ret.supplierLabel)), "supplier")} · ${plural(lines.length, "baris")}`,
    title: label,
    subtitle: "Purchase Return Open yang barangnya belum dikirim seluruhnya ke supplier",
    columns: [
      { label: "Purchase Return", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "Purchase Order", width: 170 },
      { label: "Supplier", width: 170 },
      { label: "Barang" },
      { label: "Diretur", num: true, width: 100 },
      { label: "Dikirim", num: true, width: 100 },
    ],
    rows: lines.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.ret.returnNo, href: `/purchasing/return/${l.ret.id}` },
        { text: formatDate(l.ret.returnDate) },
        { text: l.ret.orderNo, href: `${PURCHASE_ORDER_KINDS.goods.path}/${l.ret.orderId}` },
        { text: l.ret.supplierLabel, sub: l.ret.supplierName },
        { text: l.itemLabel, sub: l.itemName },
        qty(l.baseQty, l.baseUomLabel),
        qty(l.shippedBaseQty, l.baseUomLabel),
      ],
    })),
    empty: "Tidak ada retur yang menunggu dikirim.",
  };
}

// ------------------------------------------------------------ Keputusan Retur Pembelian (P423)

const DECISION_PATH = "/purchasing/return-decision";

/** Goods sent back after billing that no decision settles yet. */
export function purchaseReturnDecisionTile(notes: DecisionNote[], label: string): QueueTileData {
  const lines = notes.flatMap((n) => n.lines.filter((l) => hasRest(l.sent, l.held)).map((l) => ({ ...l, n })));
  return {
    key: "return-to-decide",
    icon: "clip",
    tone: "t-vio",
    label,
    value: count(lines.map((l) => l.n.id)),
    unit: "delivery note",
    detail: `${plural(count(lines.map((l) => l.n.supplierId)), "supplier")} · ${plural(lines.length, "baris")}`,
    title: label,
    subtitle: "Barang yang dikirim ke supplier setelah ditagih dan belum diputuskan hasilnya",
    columns: [
      { label: "Delivery Note", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "Purchase Return", width: 170 },
      { label: "Supplier", width: 170 },
      { label: "Barang" },
      { label: "Dikirim", num: true, width: 110 },
      { label: "Belum Diputuskan", num: true, width: 140 },
    ],
    rows: lines.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.n.dnNo, href: `/inventory/delivery-note/${l.n.id}` },
        { text: formatDate(l.n.dnDate) },
        { text: l.n.returnNo, href: `/purchasing/return/${l.n.purchaseReturnId}` },
        { text: l.n.supplierLabel, sub: l.n.supplierName },
        { text: l.itemLabel, sub: l.itemName },
        qty(l.sent, l.uomLabel),
        qty(l.sent - l.held, l.uomLabel),
      ],
    })),
    empty: "Tidak ada barang retur yang menunggu keputusan.",
  };
}

/** Ganti Uang lines of Open decisions no Credit Note Pembelian takes yet. */
export function purchaseDecisionCreditTile(decisions: PcnDecision[], label: string): QueueTileData {
  const lines = decisions.flatMap((d) => d.invoices.flatMap((i) => i.lines.map((l) => ({ ...l, d, i }))));
  return {
    key: "decision-to-credit",
    icon: "coin",
    tone: "t-vio",
    label,
    value: count(lines.map((l) => l.d.id)),
    unit: "keputusan",
    detail: `${plural(count(lines.map((l) => l.i.supplierId)), "supplier")} · ${plural(lines.length, "baris")}`,
    title: label,
    subtitle: "Barang retur yang diputuskan Ganti Uang dan belum ada Credit Note-nya",
    columns: [
      { label: "Keputusan Retur", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "Invoice", width: 170 },
      { label: "Supplier", width: 170 },
      { label: "Barang" },
      { label: "Qty", num: true, width: 110 },
    ],
    rows: lines.map((l) => ({
      key: String(l.credit.decisionLineId),
      cells: [
        { text: l.d.decisionNo, href: `${DECISION_PATH}/${l.d.id}` },
        { text: formatDate(l.d.decisionDate) },
        { text: l.i.invoiceNo, href: `/finance/invoice/purchase/${l.i.id}` },
        { text: l.i.supplierLabel, sub: l.i.supplierName },
        { text: l.itemLabel, sub: l.itemName },
        qty(l.credit.qty, l.uomLabel),
      ],
    })),
    empty: "Tidak ada keputusan Ganti Uang yang menunggu Credit Note.",
  };
}

/** Goods of Open decisions still to come from the supplier, with their outcome. */
export function purchaseDecisionReceiveTile(decisions: RdSourceOption[], label: string): QueueTileData {
  const lines = decisions.flatMap((d) => d.lines.filter((l) => hasRest(l.qty, l.held)).map((l) => ({ ...l, d })));
  return {
    key: "decision-to-receive",
    icon: "box",
    tone: "t-vio",
    label,
    value: count(lines.map((l) => l.d.id)),
    unit: "keputusan",
    detail: `${plural(count(lines.map((l) => l.d.note.supplierId)), "supplier")} · ${plural(lines.length, "baris")}`,
    title: label,
    subtitle: "Barang pengganti dan barang yang dikembalikan supplier, belum dibuatkan Receipt Note",
    columns: [
      { label: "Keputusan Retur", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "Supplier", width: 170 },
      { label: "Barang" },
      { label: "Hasil", width: 130 },
      { label: "Diputuskan", num: true, width: 110 },
      { label: "Belum Diterima", num: true, width: 130 },
    ],
    rows: lines.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.d.decisionNo, href: `${DECISION_PATH}/${l.d.id}` },
        { text: formatDate(l.d.decisionDate) },
        { text: l.d.note.supplierLabel, sub: l.d.note.supplierName },
        { text: l.from.itemLabel, sub: l.from.itemName },
        { text: RETURN_OUTCOME_TEXT[l.outcome] },
        qty(l.qty, l.from.uomLabel),
        qty(l.qty - l.held, l.from.uomLabel),
      ],
    })),
    empty: "Tidak ada barang dari Keputusan Retur Pembelian yang menunggu diterima.",
  };
}
