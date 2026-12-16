import "server-only";

import type { QueueCell, QueueTileData } from "@/components/ui/queue-tile";
import { formatDate, formatNumber, formatQty, todayIso } from "@/lib/format";
import type { PurchaseAdvanceListRow } from "./ap-advance";
import { purchaseInvoiceOptions } from "./ap-invoice";
import { receivedByRequestLines, requestLinesOnRunningOrders, type OrderLineToReceive } from "./purchase-order";
import { shippableReturns } from "./purchase-return";
import { PURCHASE_ORDER_KINDS } from "./purchase-order-workflow";
import { purchaseOrderSourceLines } from "./purchase-request";
import { PURCHASE_REQUEST_KINDS, kindOfItemType, type PurchaseRequestKind } from "./purchase-request-workflow";

/**
 * The work tiles above the Purchase Request, Purchase Order and Receipt Note
 * registers (`Purchasing-Overview-Plan.md`): what is still to be ordered or
 * received and by when — never a count of documents by status (the user,
 * 04/12/2026). Composes the request and order modules (§3.1); reads no table.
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
  const soon = addDays(today, SOON_DAYS);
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
  const urgent = lines.filter((l) => l.neededDate <= soon);
  const late = urgent.filter((l) => l.neededDate < today).length;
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
    {
      key: "urgent",
      icon: "clock",
      tone: late ? "t-bad" : "t-warn",
      label: `Dibutuhkan ≤ ${SOON_DAYS} Hari`,
      value: urgent.length,
      unit: "baris",
      detail: late ? `${plural(late, "baris")} sudah lewat tanggal` : "Belum ada yang lewat tanggal",
      title: `Dibutuhkan ≤ ${SOON_DAYS} Hari`,
      subtitle: "Baris yang belum diterima seluruhnya dan dibutuhkan paling lambat tujuh hari lagi",
      columns,
      rows: rows(urgent),
      empty: "Tidak ada permintaan yang mendesak.",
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

function arrivalTiles(lines: OrderLineToReceive[], today: string, withWarehouse: boolean, canSeeOrders: boolean): QueueTileData[] {
  const soon = addDays(today, SOON_DAYS);
  const columns = arrivalColumns(withWarehouse);
  const rows = (list: OrderLineToReceive[]) => arrivalRows(list, today, withWarehouse, canSeeOrders);
  const late = lines.filter((l) => l.deliveryDate < today);
  const coming = lines.filter((l) => l.deliveryDate >= today && l.deliveryDate <= soon);
  return [
    {
      key: "late",
      icon: "warn",
      tone: "t-bad",
      label: "Terlambat Datang",
      value: count(late.map((l) => l.orderId)),
      unit: "PO",
      detail: `${plural(count(late.map((l) => l.supplierLabel)), "supplier")} · ${plural(late.length, "baris")}`,
      title: "Terlambat Datang",
      subtitle: "Purchase Order Open yang lewat Tanggal Kirim dan belum diterima seluruhnya",
      columns,
      rows: rows(late),
      empty: "Tidak ada pesanan yang terlambat.",
    },
    {
      key: "coming",
      icon: "cal",
      tone: "t-warn",
      label: `Datang ≤ ${SOON_DAYS} Hari`,
      value: count(coming.map((l) => l.orderId)),
      unit: "PO",
      detail: `${plural(coming.filter((l) => l.deliveryDate === today).length, "PO")} dijadwalkan hari ini`,
      title: `Datang ≤ ${SOON_DAYS} Hari`,
      subtitle: "Purchase Order Open yang dijadwalkan datang mulai hari ini sampai tujuh hari lagi",
      columns,
      rows: rows(coming),
      empty: "Tidak ada pesanan yang dijadwalkan datang.",
    },
  ];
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
  return [queue, ...arrivalTiles(lines, today, false, true)];
}

// ------------------------------------------------------------ Receipt Note

export function receiptTiles(lines: OrderLineToReceive[], canSeeOrders: boolean, today = todayIso()): QueueTileData[] {
  const waiting: QueueTileData = {
    key: "waiting",
    icon: "truck",
    tone: "t-info",
    label: "PO Menunggu Diterima",
    value: count(lines.map((l) => l.orderId)),
    unit: "PO",
    detail: `${plural(count(lines.map((l) => l.supplierLabel)), "supplier")} · ${plural(lines.length, "baris")}`,
    title: "PO Menunggu Diterima",
    subtitle: "Purchase Order Open yang masih bersisa untuk diterima, Tanggal Kirim terdekat lebih dulu",
    columns: arrivalColumns(true),
    rows: arrivalRows(lines, today, true, canSeeOrders),
    empty: "Tidak ada pesanan yang menunggu diterima.",
  };
  return [waiting, ...arrivalTiles(lines, today, true, canSeeOrders)];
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

// ------------------------------------------------------------ Uang Muka Pembelian

/** The Draft bills a Purchase Order's approval made (P388): purchasing hands them to Finance to issue. */
export function plannedAdvanceTile(rows: PurchaseAdvanceListRow[], planned: Set<number>, today = todayIso()): QueueTileData {
  const list = rows.filter((r) => r.status === "Draft" && planned.has(r.id)).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return {
    key: "planned",
    icon: "clip",
    tone: "t-info",
    label: "Dari PO, Menunggu Diterbitkan",
    value: list.length,
    unit: "tagihan",
    detail: `${plural(count(list.map((r) => r.supplierLabel)), "supplier")}`,
    title: "Uang Muka dari Purchase Order",
    subtitle: "Tagihan Draft yang dibuat saat Purchase Order disetujui, menunggu diperiksa dan diterbitkan Finance",
    columns: [
      { label: "Uang Muka", width: 170 },
      { label: "Purchase Order", width: 170 },
      { label: "Supplier" },
      { label: "Jatuh Tempo", width: 190 },
    ],
    rows: list.map((r) => ({
      key: String(r.id),
      cells: [
        { text: r.advanceNo, href: `/finance/advance/purchase/${r.id}` },
        { text: r.orderNo },
        { text: r.supplierLabel, sub: r.supplierName },
        { text: formatDate(r.dueDate), tag: dueTag(r.dueDate, today) },
      ],
    })),
    empty: "Tidak ada uang muka dari Purchase Order yang menunggu.",
  };
}
