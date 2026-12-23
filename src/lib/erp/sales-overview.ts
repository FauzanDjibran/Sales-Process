import "server-only";

import type { QueueTileData } from "@/components/ui/queue-tile";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { invoiceOptions } from "./ar-invoice";
import { deliveryNoteSources, deliveryOrderOptions } from "./delivery-order";
import { SOON_DAYS, addDays, count, dueTag, hasRest, plural, qty } from "./purchasing-overview";
import { salesOrderOptions } from "./sales-order";
import { returnReceiptSources } from "./sales-return";
import type { CnDecision } from "./ar-credit-note";
import type { RedeliveryNoteSource } from "./delivery-note";
import type { DecisionReceipt } from "./return-decision";
import { RETURN_OUTCOME_TEXT } from "./return-decision-workflow";
import type { requestsAwaitingRealization } from "./permit-realization";
import type { unbilledRealizations } from "./permit-invoice";

/**
 * The work tiles above the sales registers and the documents that follow them —
 * PO Customer, Sales Order, Delivery Order, Delivery Note, Invoice Penjualan,
 * Sales Return and the Receipt Note's returns (`Kotak-Kerja-Plan.md`). The same
 * rules as the purchasing tiles (P369): each tile is all the work still to do
 * (P414, a date only tags a row), read from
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

function soTile(key: string, list: SoLine[], o: { icon: QueueTileData["icon"]; label: string; subtitle: string; third: "Di-DO" | "Terkirim"; empty: string }, today: string): QueueTileData {
  const late = count(list.filter((l) => l.deliveryDate < today).map((l) => l.salesOrderId));
  return {
    key,
    icon: o.icon,
    tone: late ? "t-bad" : "t-info",
    label: o.label,
    value: count(list.map((l) => l.salesOrderId)),
    unit: "SO",
    detail: `${plural(count(list.map((l) => l.order.customerId)), "customer")} · ${plural(list.length, "baris")}${late ? ` · ${late} SO terlambat` : ""}`,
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

/** Sales Order lines not yet on a Delivery Order: the Delivery Order register's incoming queue. */
export function salesOrderQueueTile(lines: SoLine[], today = todayIso()): QueueTileData {
  return soTile(
    "to-order",
    lines.filter((l) => hasRest(l.qty, l.held)),
    { icon: "clip", label: "Sales Order Belum di-DO", subtitle: "Baris Sales Order Open yang qty-nya belum seluruhnya masuk Delivery Order, Tanggal Kirim terdekat lebih dulu", third: "Di-DO", empty: "Semua Sales Order sudah masuk Delivery Order." },
    today
  );
}

/** Sales Order register: what has no Delivery Order yet, and what has not been sent. */
export function salesOrderTiles(lines: SoLine[], today = todayIso()): QueueTileData[] {
  return [
    salesOrderQueueTile(lines, today),
    soTile(
      "to-send",
      lines.filter((l) => hasRest(l.qty, l.delivered)),
      { icon: "truck", label: "Sales Order Belum Terkirim", subtitle: "Baris Sales Order Open yang belum terkirim seluruhnya, Tanggal Kirim terdekat lebih dulu", third: "Terkirim", empty: "Semua Sales Order sudah terkirim." },
      today
    ),
  ];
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

/** Every issued Delivery Order not all sent: the Delivery Order and Delivery Note registers share it. */
export function deliveryWaitingTile(lines: DoLine[], today = todayIso()): QueueTileData {
  const late = count(lines.filter((l) => l.doc.deliveryDate < today).map((l) => l.doc.id));
  return {
    key: "waiting",
    icon: "truck",
    tone: late ? "t-bad" : "t-info",
    label: "DO Menunggu Dikirim",
    value: count(lines.map((l) => l.doc.id)),
    unit: "DO",
    detail: `${plural(count(lines.map((l) => l.doc.customerId)), "customer")} · ${plural(lines.length, "baris")}${late ? ` · ${late} DO terlambat` : ""}`,
    title: "DO Menunggu Dikirim",
    subtitle: "Delivery Order Diterbitkan yang masih bersisa untuk dikirim, Tanggal Kirim terdekat lebih dulu",
    columns: doColumns,
    rows: lines.map((l) => ({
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
    empty: "Tidak ada Delivery Order yang menunggu dikirim.",
  };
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

// ------------------------------------------------------------ Receipt Note retur → Keputusan Retur

/** Goods that came back after billing and no Keputusan Retur or Credit Note takes yet (P413). */
export function returnDecisionTile(receipts: DecisionReceipt[], label: string): QueueTileData {
  const lines = receipts.flatMap((r) => r.lines.filter((l) => hasRest(l.received, l.held)).map((l) => ({ ...l, rn: r })));
  return {
    key: "return-to-decide",
    icon: "clip",
    tone: "t-vio",
    label,
    value: count(lines.map((l) => l.rn.id)),
    unit: "receipt note",
    detail: `${plural(count(lines.map((l) => l.rn.customerId)), "customer")} · ${plural(lines.length, "baris")}`,
    title: label,
    subtitle: "Barang yang kembali setelah ditagih dan belum diputuskan hasilnya",
    columns: [
      { label: "Receipt Note", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "Sales Return", width: 170 },
      { label: "Customer", width: 170 },
      { label: "Barang" },
      { label: "Diterima", num: true, width: 110 },
      { label: "Belum Diputuskan", num: true, width: 140 },
    ],
    rows: lines.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.rn.rnNo, href: `/inventory/receipt-note/${l.rn.id}` },
        { text: formatDate(l.rn.rnDate) },
        { text: l.rn.returnNo, href: `/sales/return/${l.rn.salesReturnId}` },
        custCell(l.rn.customerLabel, l.rn.customerName),
        { text: l.itemLabel, sub: l.itemName },
        qty(l.received, l.uomLabel),
        qty(l.received - l.held, l.uomLabel),
      ],
    })),
    empty: "Tidak ada barang retur yang menunggu keputusan.",
  };
}

// ------------------------------------------------------------ Keputusan Retur → Credit Note, Delivery Note

/** Ganti Uang lines of Open decisions no Credit Note takes yet (SR41). */
export function decisionCreditTile(decisions: CnDecision[], label: string): QueueTileData {
  const lines = decisions.flatMap((d) => d.invoices.flatMap((i) => i.lines.map((l) => ({ ...l, d, i }))));
  return {
    key: "decision-to-credit",
    icon: "coin",
    tone: "t-vio",
    label,
    value: count(lines.map((l) => l.d.id)),
    unit: "keputusan",
    detail: `${plural(count(lines.map((l) => l.i.customerId)), "customer")} · ${plural(lines.length, "baris")}`,
    title: label,
    subtitle: "Barang retur yang diputuskan Ganti Uang dan belum ada Credit Note-nya",
    columns: [
      { label: "Keputusan Retur", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "Invoice", width: 170 },
      { label: "Customer", width: 170 },
      { label: "Barang" },
      { label: "Qty", num: true, width: 110 },
    ],
    rows: lines.map((l) => ({
      key: String(l.credit!.decisionLineId),
      cells: [
        { text: l.d.decisionNo, href: `/sales/return-decision/${l.d.id}` },
        { text: formatDate(l.d.decisionDate) },
        { text: l.i.invoiceNo, href: `/finance/invoice/sales/${l.i.id}` },
        custCell(l.i.customerLabel, l.i.customerName),
        { text: l.itemLabel, sub: l.itemName },
        qty(l.credit!.qty, l.uomLabel),
      ],
    })),
    empty: "Tidak ada keputusan Ganti Uang yang menunggu Credit Note.",
  };
}

/** Goods of Open decisions no Delivery Note takes yet, with their outcome (SR42, SR47). */
export function decisionShipTile(decisions: RedeliveryNoteSource[], label: string): QueueTileData {
  const lines = decisions.flatMap((d) => d.lines.filter((l) => hasRest(l.qty, l.held)).map((l) => ({ ...l, d })));
  return {
    key: "decision-to-ship",
    icon: "truck",
    tone: "t-vio",
    label,
    value: count(lines.map((l) => l.d.id)),
    unit: "keputusan",
    detail: `${plural(count(lines.map((l) => l.d.customerId)), "customer")} · ${plural(lines.length, "baris")}`,
    title: label,
    subtitle: "Barang pengganti dan barang yang dikembalikan, belum dibuatkan Delivery Note",
    columns: [
      { label: "Keputusan Retur", width: 170 },
      { label: "Tanggal", width: 110 },
      { label: "Customer", width: 170 },
      { label: "Barang" },
      { label: "Hasil", width: 130 },
      { label: "Diputuskan", num: true, width: 110 },
      { label: "Belum Dikirim", num: true, width: 130 },
    ],
    rows: lines.map((l) => ({
      key: String(l.id),
      cells: [
        { text: l.d.decisionNo, href: `/sales/return-decision/${l.d.id}` },
        { text: formatDate(l.d.decisionDate) },
        custCell(l.d.customerLabel, l.d.customerName),
        { text: l.itemLabel, sub: l.itemName },
        { text: RETURN_OUTCOME_TEXT[l.outcome] },
        qty(l.qty, l.uomLabel),
        qty(l.qty - l.held, l.uomLabel),
      ],
    })),
    empty: "Tidak ada barang dari Keputusan Retur yang menunggu dikirim.",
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
