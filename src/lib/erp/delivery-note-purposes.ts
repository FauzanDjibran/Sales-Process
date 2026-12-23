/**
 * The purposes of a Delivery Note — a catalogue in code (Claude-ERP.md P106),
 * like the cash & bank purposes (P66).
 *
 * A Delivery Note is standalone: it belongs to no business module, because the
 * same paper carries goods out for a sale, for a purchase return and, later,
 * other flows. Its purpose says what its source is, which partner it goes to,
 * how Post books it and what it writes back to the source — each purpose has
 * its own posting in `delivery-note.ts` (P268), never one forced logic. A purpose is
 * behaviour, not data, so the list lives here; one a user could add at runtime
 * would be a row no code knows how to post.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */

export type DeliveryNotePurposeKey = "sales_delivery" | "purchase_return" | "return_redelivery";

export type DeliveryNotePurpose = {
  key: DeliveryNotePurposeKey;
  /** As the form and the register read it. */
  name: string;
  desc: string;
  /** The `sys_doc_type.doc_table` of its source document. */
  sourceTable: string;
  /** What the source is called on the form. */
  sourceNoun: string;
  /** The partner category the goods go to (P30). */
  partnerCategory: "Customer" | "Supplier";
  /** What a line's source line belongs to, as the line table's Sumber column names it. */
  sourceLineNoun: string;
  /** The Draft-only column of what the source still has to send (P269). */
  remainingLabel: string;
  /** The stock statuses goods may leave from (`sys_stock_status.status_label`, P268). */
  statusLabels: string[];
  /** Whether an invoice bills the lines afterwards (the Ditagih column). */
  billed: boolean;
};

export const DELIVERY_NOTE_PURPOSES: readonly DeliveryNotePurpose[] = [
  {
    key: "sales_delivery",
    name: "Pengiriman Penjualan",
    desc:
      "Barang keluar ke customer berdasarkan Delivery Order yang diterbitkan. Nilainya menunggu di " +
      "Barang Terkirim Belum Ditagih; HPP, piutang dan pajaknya diakui di Invoice Penjualan.",
    sourceTable: "sal_delivery_order",
    sourceNoun: "Delivery Order",
    partnerCategory: "Customer",
    sourceLineNoun: "Sales Order",
    remainingLabel: "Sisa DO",
    // A customer is sent only what may be sold; a purchase return will take any status.
    statusLabels: ["TERSEDIA"],
    billed: true,
  },
  {
    key: "purchase_return",
    name: "Retur Pembelian",
    desc:
      "Barang keluar kembali ke supplier berdasarkan Purchase Return yang disetujui, dari lot Receipt Note-nya " +
      "dalam status apa pun. Posting membalik Barang Diterima Belum Ditagih; Credit Note Pembelian dibuat " +
      "bila barangnya sudah ditagih.",
    sourceTable: "pur_return",
    sourceNoun: "Purchase Return",
    partnerCategory: "Supplier",
    sourceLineNoun: "Receipt Note",
    remainingLabel: "Sisa Retur",
    statusLabels: ["TERSEDIA", "KARANTINA", "DIBLOKIR"],
    billed: false,
  },
  {
    key: "return_redelivery",
    name: "Pengiriman Kembali Retur",
    desc:
      "Barang dikirim lagi ke customer sebagai pengganti barang retur, berdasarkan Pengajuan Pengiriman Kembali " +
      "yang disetujui. Gudang dipilih di sini; tidak ada Invoice, sehingga Posting langsung mengakui HPP.",
    sourceTable: "sal_return_redelivery",
    sourceNoun: "Pengajuan Pengiriman Kembali",
    partnerCategory: "Customer",
    sourceLineNoun: "Pengajuan",
    remainingLabel: "Sisa Pengajuan",
    statusLabels: ["TERSEDIA"],
    billed: false,
  },
];

/**
 * The purposes whose goods count as sold to a customer: what Penutupan HPP
 * reads as quantity sold (P402 SR30). A redelivery replaces goods that came
 * back, so it counts like the sale it replaces.
 */
export const SOLD_PURPOSES: DeliveryNotePurposeKey[] = ["sales_delivery", "return_redelivery"];

/** The purpose a new note starts on — the only one so far. */
export const DEFAULT_DELIVERY_NOTE_PURPOSE: DeliveryNotePurposeKey = "sales_delivery";

export function deliveryNotePurpose(key: string): DeliveryNotePurpose | undefined {
  return DELIVERY_NOTE_PURPOSES.find((p) => p.key === key);
}
