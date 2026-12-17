import "server-only";

import type { QueueTileData } from "@/components/ui/queue-tile";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { invoiceOptions } from "./ar-invoice";
import { creditNoteOptions, creditRoom } from "./ar-credit-note";
import { deliveryNoteSources, deliveryOrderOptions } from "./delivery-order";
import { SOON_DAYS, addDays, count, dueTag, hasRest, plural, qty } from "./purchasing-overview";
import { salesOrderOptions } from "./sales-order";
import { returnReceiptSources } from "./sales-return";
import type { requestsAwaitingRealization } from "./permit-realization";
import type { unbilledRealizations } from "./permit-invoice";

/**
 * The work tiles above the sales registers and the documents that follow them —
 * PO Customer, Sales Order, Delivery Order, Delivery Note, Invoice Penjualan,
 * Sales Return and the Receipt Note's returns (`Kotak-Kerja-Plan.md`). The same
 * rules as the purchasing tiles (P369): each tile is work still to do, read from
 * the source modules' own figures; reads no table.
 */

const custCell = (label: string, name: string) => ({ text: label, sub: name });

// ------------------------------------------------------------ PO Customer → Sales Order

/** PO Customer lines with quantity not yet released to a Sales Order. */
export async function linesToSchedule() {
  const { orders } = await salesOrderOptions();
  return orders.flatMap((o) => o.lines.filter((l) => hasRest(l.qty, l.held)).map((l) => ({ ...l, order: o })));
}

export function scheduleTile(lines: Awaited<ReturnType<typeof linesToSchedule>>, label: string): QueueTileData {
  return {
    key: "to-schedule",
    icon: "clip",
    tone: "t-info",
    label,
    value: count(lines.map((l) => l.order.id)),
    unit: "PO",
    detail: `${plural(count(lines.map((l) => l.order.customerId)), "customer")} · ${plural(lines.length, "baris")}`,
    title: "PO Customer Belum Dijadwalkan",
    subtitle: "Baris PO Customer Open yang qty-nya belum seluruhnya masuk Sales Order",
    columns: [
      { label: "PO Customer", width: 170 },
      { label: "Customer", width: 190 },
      { label: "Barang" },
      { label: "Qty", num: true, width: 110 },
      { label: "Sudah di-SO", num: true, width: 110 },
      { label: "Sisa", num: true, width: 110 },
    ],
    rows: lines.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.order.orderNo, href: `/sales/customer-order/${l.order.id}` },
        custCell(l.order.customerLabel, l.order.customerName),
        { text: l.itemLabel, sub: l.itemName },
        qty(l.qty, l.uomLabel),
        qty(l.held, l.uomLabel),
        qty(l.qty - l.held, l.uomLabel),
      ],
    })),
    empty: "Semua PO Customer sudah dijadwalkan.",
  };
}

// ------------------------------------------------------------ Sales Order → Delivery Order

/** Open Sales Order lines, with what Delivery Orders hold and what was delivered. */
export async function salesOrderLinesOpen() {
  const { orders } = await deliveryOrderOptions();
  return orders
    .flatMap((o) => o.lines.filter((l) => l.salesOrderStatus === "Open").map((l) => ({ ...l, order: o })))
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
}
type SoLine = Awaited<ReturnType<typeof salesOrderLinesOpen>>[number];

const soColumns = (third: string) => [
  { label: "Sales Order", width: 170 },
  { label: "Customer", width: 190 },
  { label: "Barang" },
  { label: "Tgl Kirim", width: 190 },
  { label: "Qty SO", num: true, width: 100 },
  { label: third, num: true, width: 100 },
];

function soTile(key: string, list: SoLine[], o: { icon: QueueTileData["icon"]; tone: QueueTileData["tone"]; label: string; subtitle: string; third: "Di-DO" | "Terkirim"; empty: string }, today: string): QueueTileData {
  return {
    key,
    icon: o.icon,
    tone: o.tone,
    label: o.label,
    value: count(list.map((l) => l.salesOrderId)),
    unit: "SO",
    detail: `${plural(count(list.map((l) => l.order.customerId)), "customer")} · ${plural(list.length, "baris")}`,
    title: o.label,
    subtitle: o.subtitle,
    columns: soColumns(o.third),
    rows: list.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.salesOrderNo, href: `/sales/order/${l.salesOrderId}` },
        custCell(l.order.customerLabel, l.order.customerName),
        { text: l.itemLabel, sub: l.itemName },
        { text: formatDate(l.deliveryDate), tag: dueTag(l.deliveryDate, today) },
        qty(l.qty, l.uomLabel),
        qty(o.third === "Di-DO" ? l.held : l.delivered, l.uomLabel),
      ],
    })),
    empty: o.empty,
  };
}

/** Sales Order register: what is due soon with no Delivery Order yet, and what is late. */
export function salesOrderTiles(lines: SoLine[], today = todayIso()): QueueTileData[] {
  const soon = addDays(today, SOON_DAYS);
  const notOrdered = lines.filter((l) => hasRest(l.qty, l.held));
  return [
    soTile(
      "soon",
      notOrdered.filter((l) => l.deliveryDate <= soon),
      { icon: "cal", tone: "t-warn", label: `Kirim ≤ ${SOON_DAYS} Hari, Belum di-DO`, subtitle: "Sales Order Open yang Tanggal Kirimnya paling lambat tujuh hari lagi dan qty-nya belum seluruhnya masuk Delivery Order", third: "Di-DO", empty: "Tidak ada yang mendesak." },
      today
    ),
    soTile(
      "late",
      lines.filter((l) => l.deliveryDate < today && hasRest(l.qty, l.delivered)),
      { icon: "warn", tone: "t-bad", label: "Terlambat Kirim", subtitle: "Sales Order Open yang lewat Tanggal Kirim dan belum terkirim seluruhnya", third: "Terkirim", empty: "Tidak ada yang terlambat." },
      today
    ),
  ];
}

/** Delivery Order register's incoming queue: Sales Order lines not yet on a Delivery Order. */
export function salesOrderQueueTile(lines: SoLine[], today = todayIso()): QueueTileData {
  const list = lines.filter((l) => hasRest(l.qty, l.held));
  const nearest = list[0]?.deliveryDate;
  return {
    ...soTile(
      "to-order",
      list,
      { icon: "clip", tone: "t-info", label: "Sales Order Belum di-DO", subtitle: "Baris Sales Order Open yang qty-nya belum seluruhnya masuk Delivery Order, Tanggal Kirim terdekat lebih dulu", third: "Di-DO", empty: "Semua Sales Order sudah masuk Delivery Order." },
      today
    ),
    detail: nearest ? `${plural(list.length, "baris")} · terdekat ${formatDate(nearest)}` : undefined,
  };
}

// ------------------------------------------------------------ Delivery Order → Delivery Note

/** Issued Delivery Order lines not all sent yet, earliest Tanggal Kirim first. */
export async function deliveryLinesToSend() {
  const sources = await deliveryNoteSources({ issuedOnly: true });
  return sources
    .flatMap((d) => d.lines.filter((l) => hasRest(l.qty, l.delivered)).map((l) => ({ ...l, doc: d })))
    .sort((a, b) => a.doc.deliveryDate.localeCompare(b.doc.deliveryDate));
}
type DoLine = Awaited<ReturnType<typeof deliveryLinesToSend>>[number];

const doColumns = [
  { label: "Delivery Order", width: 170 },
  { label: "Customer", width: 170 },
  { label: "Gudang", width: 90 },
  { label: "Barang" },
  { label: "Tgl Kirim", width: 190 },
  { label: "Qty DO", num: true, width: 100 },
  { label: "Terkirim", num: true, width: 100 },
];

function doTile(key: string, list: DoLine[], o: { icon: QueueTileData["icon"]; tone: QueueTileData["tone"]; label: string; subtitle: string; empty: string; detail?: string }, today: string): QueueTileData {
  return {
    key,
    icon: o.icon,
    tone: o.tone,
    label: o.label,
    value: count(list.map((l) => l.doc.id)),
    unit: "DO",
    detail: o.detail ?? `${plural(count(list.map((l) => l.doc.customerId)), "customer")} · ${plural(list.length, "baris")}`,
    title: o.label,
    subtitle: o.subtitle,
    columns: doColumns,
    rows: list.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.doc.doNo, href: `/sales/delivery-order/${l.doc.id}` },
        custCell(l.doc.customerLabel, l.doc.customerName),
        { text: l.doc.warehouseLabel },
        { text: l.itemLabel, sub: l.itemName },
        { text: formatDate(l.doc.deliveryDate), tag: dueTag(l.doc.deliveryDate, today) },
        qty(l.qty, l.uomLabel),
        qty(l.delivered, l.uomLabel),
      ],
    })),
    empty: o.empty,
  };
}

/** Late and due-soon Delivery Orders: the Delivery Order and Delivery Note registers share them. */
export function deliveryDueTiles(lines: DoLine[], today = todayIso()): QueueTileData[] {
  const soon = addDays(today, SOON_DAYS);
  const coming = lines.filter((l) => l.doc.deliveryDate >= today && l.doc.deliveryDate <= soon);
  return [
    doTile("late", lines.filter((l) => l.doc.deliveryDate < today), { icon: "warn", tone: "t-bad", label: "Terlambat Kirim", subtitle: "Delivery Order Diterbitkan yang lewat Tanggal Kirim dan belum terkirim seluruhnya", empty: "Tidak ada pengiriman yang terlambat." }, today),
    doTile(
      "coming",
      coming,
      {
        icon: "cal",
        tone: "t-warn",
        label: `Kirim ≤ ${SOON_DAYS} Hari`,
        subtitle: "Delivery Order Diterbitkan yang dijadwalkan kirim mulai hari ini sampai tujuh hari lagi",
        empty: "Tidak ada pengiriman yang dijadwalkan.",
        detail: `${plural(count(coming.filter((l) => l.doc.deliveryDate === today).map((l) => l.doc.id)), "DO")} dijadwalkan hari ini`,
      },
      today
    ),
  ];
}

export function deliveryWaitingTile(lines: DoLine[], today = todayIso()): QueueTileData {
  return doTile("waiting", lines, { icon: "truck", tone: "t-info", label: "DO Menunggu Dikirim", subtitle: "Delivery Order Diterbitkan yang masih bersisa untuk dikirim, Tanggal Kirim terdekat lebih dulu", empty: "Tidak ada Delivery Order yang menunggu dikirim." }, today);
}

// ------------------------------------------------------------ Delivery Note → Invoice Penjualan

/** Posted Delivery Note lines no live Invoice Penjualan bills yet, oldest first. */
export async function noteLinesToBill() {
  const { orders } = await invoiceOptions();
  return orders
    .flatMap((o) => o.noteLines.filter((l) => !l.billedBy && l.qty > 0).map((l) => ({ ...l, order: o })))
    .sort((a, b) => a.dnDate.localeCompare(b.dnDate));
}

export function salesBillingTile(lines: Awaited<ReturnType<typeof noteLinesToBill>>, label: string, today = todayIso()): QueueTileData {
  const old = lines.filter((l) => l.dnDate < addDays(today, -SOON_DAYS)).length;
  return {
    key: "to-bill",
    icon: "file",
    tone: old ? "t-warn" : "t-info",
    label,
    value: count(lines.map((l) => l.deliveryNoteId)),
    unit: "SJ",
    detail: `${plural(count(lines.map((l) => l.order.customerId)), "customer")} · ${plural(lines.length, "baris")}${old ? ` · ${old} lewat ${SOON_DAYS} hari` : ""}`,
    title: "Delivery Note Belum Ditagih",
    subtitle: "Barang yang sudah dikirim tetapi belum masuk Invoice Penjualan, terlama lebih dulu",
    columns: [
      { label: "Delivery Note", width: 170 },
      { label: "Tgl Kirim", width: 110 },
      { label: "PO Customer", width: 170 },
      { label: "Customer", width: 170 },
      { label: "Barang" },
      { label: "Qty", num: true, width: 110 },
    ],
    rows: lines.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.dnNo, href: `/inventory/delivery-note/${l.deliveryNoteId}` },
        { text: formatDate(l.dnDate) },
        { text: l.order.orderNo, href: `/sales/customer-order/${l.order.id}` },
        custCell(l.order.customerLabel, l.order.customerName),
        { text: l.itemLabel, sub: l.itemName },
        qty(l.qty, l.uomLabel),
      ],
    })),
    empty: "Semua yang dikirim sudah ditagih.",
  };
}

// ------------------------------------------------------------ Sales Return → Receipt Note

/** Open Sales Return lines not all back in the warehouse yet. */
export async function salesReturnsToReceive() {
  const returns = await returnReceiptSources({ openOnly: true });
  return returns.flatMap((r) => r.lines.filter((l) => hasRest(l.qty, l.received)).map((l) => ({ ...l, ret: r })));
}

export function salesReturnTile(lines: Awaited<ReturnType<typeof salesReturnsToReceive>>, label: string): QueueTileData {
  return {
    key: "return-to-receive",
    icon: "truck",
    tone: "t-vio",
    label,
    value: count(lines.map((l) => l.ret.id)),
    unit: "retur",
    detail: `${plural(count(lines.map((l) => l.ret.customerId)), "customer")} · ${plural(lines.length, "baris")}`,
    title: label,
    subtitle: "Sales Return Open yang barangnya belum diterima kembali seluruhnya di gudang",
    columns: [
      { label: "Sales Return", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "PO Customer", width: 170 },
      { label: "Customer", width: 170 },
      { label: "Barang" },
      { label: "Diretur", num: true, width: 100 },
      { label: "Diterima", num: true, width: 100 },
    ],
    rows: lines.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.ret.returnNo, href: `/sales/return/${l.ret.id}` },
        { text: formatDate(l.ret.returnDate) },
        { text: l.ret.customerOrderNo },
        custCell(l.ret.customerLabel, l.ret.customerName),
        { text: l.itemLabel, sub: l.itemName },
        qty(l.qty, l.uomLabel),
        qty(l.received, l.uomLabel),
      ],
    })),
    empty: "Tidak ada retur yang menunggu diterima.",
  };
}

// ------------------------------------------------------------ Receipt Note retur → Credit Note

/** Goods return Receipt Notes brought back after billing that no Credit Note credits yet (P402): information, since some are sent again instead. */
export async function returnsToCredit() {
  const { receipts } = await creditNoteOptions();
  return receipts.flatMap((r) => r.invoices.flatMap((i) => i.lines.filter((l) => creditRoom(l) > 0).map((l) => ({ ...l, room: creditRoom(l), rn: r, inv: i }))));
}

export function returnCreditTile(lines: Awaited<ReturnType<typeof returnsToCredit>>, label: string): QueueTileData {
  return {
    key: "return-to-credit",
    icon: "file",
    tone: "t-vio",
    label,
    value: count(lines.map((l) => l.rn.id)),
    unit: "receipt note",
    detail: `${plural(count(lines.map((l) => l.inv.customerId)), "customer")} · ${plural(lines.length, "baris")}`,
    title: label,
    subtitle: "Barang yang kembali setelah ditagih dan belum dikredit. Bila customer diganti barang, tidak perlu Credit Note.",
    columns: [
      { label: "Receipt Note", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "Invoice", width: 170 },
      { label: "Customer", width: 170 },
      { label: "Barang" },
      { label: "Belum Dikredit", num: true, width: 120 },
    ],
    rows: lines.map((l) => ({
      key: `${l.rn.id}-${l.id}`,
      cells: [
        { text: l.rn.rnNo, href: `/inventory/receipt-note/${l.rn.id}` },
        { text: formatDate(l.rn.rnDate) },
        { text: l.inv.invoiceNo, href: `/finance/invoice/sales/${l.inv.id}` },
        custCell(l.inv.customerLabel, l.inv.customerName),
        { text: l.itemLabel, sub: l.itemName },
        qty(l.room, l.uomLabel),
      ],
    })),
    empty: "Tidak ada barang retur yang menunggu dikredit.",
  };
}

// ------------------------------------------------------------ Pengajuan → Realisasi Perizinan

/** Open Pengajuan with estimate lines no issued Realisasi has realised (P397); Drafts do not count (P395). */
export function realizationTile(requests: Awaited<ReturnType<typeof requestsAwaitingRealization>>, label: string): QueueTileData {
  const rows = requests.flatMap((r) => r.waiting.map((l) => ({ r, l })));
  return {
    key: "permit-to-realize",
    icon: "clip",
    tone: "t-info",
    label,
    value: requests.length,
    unit: "pengajuan",
    detail: `${plural(count(requests.map((r) => r.customerLabel)), "customer")} · ${plural(rows.length, "perizinan")}`,
    title: label,
    subtitle: "Pengajuan Perizinan Open yang perizinannya belum direalisasi oleh Realisasi yang diterbitkan",
    columns: [
      { label: "Pengajuan", width: 170 },
      { label: "Customer", width: 190 },
      { label: "Produk", width: 170 },
      { label: "Perizinan" },
      { label: "Estimasi", num: true, width: 130 },
    ],
    rows: rows.map(({ r, l }) => ({
      key: String(l.id),
      cells: [
        { text: r.requestNo, href: `/sales/permit/${r.id}` },
        custCell(r.customerLabel, r.customerName),
        { text: r.productName },
        { text: l.permitLabel, sub: l.permitName },
        { text: formatMoney(l.estimatePrice, "IDR"), mono: true },
      ],
    })),
    empty: "Semua Pengajuan Open sudah direalisasi.",
  };
}

// ------------------------------------------------------------ Realisasi → Invoice Perizinan

/** Issued Realisasi no live Invoice Perizinan bills yet (P397 step 5); Drafts of a Realisasi do not count (P395). */
export function permitBillingTile(rows: Awaited<ReturnType<typeof unbilledRealizations>>, label: string, today = todayIso()): QueueTileData {
  const old = rows.filter((r) => r.date < addDays(today, -SOON_DAYS)).length;
  return {
    key: "permit-to-bill",
    icon: "file",
    tone: old ? "t-warn" : "t-info",
    label,
    value: rows.length,
    unit: "realisasi",
    detail: `${plural(count(rows.map((r) => r.requestId)), "pengajuan")} · ${formatMoney(rows.reduce((a, r) => a + r.dpp, 0), "IDR")}${old ? ` · ${old} lewat ${SOON_DAYS} hari` : ""}`,
    title: label,
    subtitle: "Realisasi Perizinan yang diterbitkan tetapi belum masuk Invoice Perizinan, terlama lebih dulu",
    columns: [
      { label: "Realisasi", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "Pengajuan", width: 170 },
      { label: "Customer", width: 190 },
      { label: "Produk" },
      { label: "DPP", num: true, width: 140 },
    ],
    rows: rows.map((r) => ({
      key: String(r.id),
      cells: [
        { text: r.realizationNo, href: `/sales/permit-realization/${r.id}` },
        { text: formatDate(r.date) },
        { text: r.requestNo, href: `/sales/permit/${r.requestId}` },
        custCell(r.customerLabel, r.customerName),
        { text: r.productName },
        { text: formatMoney(r.dpp, "IDR"), mono: true },
      ],
    })),
    empty: "Semua realisasi sudah ditagih.",
  };
}
