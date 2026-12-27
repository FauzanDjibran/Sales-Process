/**
 * What each Receipt Note purpose does on screen (P373, `Receipt-Note-Purpose-Plan.md`
 * RP2). The table, the action and the posting are one for every purpose (P106,
 * P268); only behaviour differs, and it is read from here so one form serves
 * them all, as `delivery-note-purposes.ts` and `stock-receipt-purposes.ts` do.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import { PURCHASE_RECEIPT, RETURN_REDELIVERY, SALES_RETURN } from "./receipt-note-workflow";

export type ReceiptNotePurposeKey = typeof PURCHASE_RECEIPT | typeof SALES_RETURN | typeof RETURN_REDELIVERY;

export type ReceiptNotePurpose = {
  key: ReceiptNotePurposeKey;
  /** The Tujuan as the form shows it. */
  label: string;
  /** The heading of a new one. */
  placeholder: string;
  /** The `sys_doc_type.doc_table` of its source document. */
  sourceTable: string;
  /** The source document, its picker's help and what it says when there is none. */
  sourceNoun: string;
  sourceHelp: string;
  sourceEmpty: string;
  /** The button that picks lines from the source. */
  pickLabel: string;
  /** What the partner is in this purpose, for messages; the form's field reads Partner. */
  partnerNoun: string;
  /** `order`: the source line's unit, with its base under it; `base`: the item's base unit. */
  unit: "order" | "base";
  /** A line of an item with a Timbangan is weighed (P321). */
  weighs: boolean;
  /** `new`: lots are typed as new No. Stok; `from_source`: lots are those that left on the source; `by_line`: goods in place of returned ones are new, the same goods back are the source's. */
  lotMode: "new" | "from_source" | "by_line";
  /** Each lot names the stock status it comes back under. */
  choosesStatus: boolean;
  linesTitle: string;
  linesHelp: string;
  valueTitle: string;
  /** The form's closing note while Draft. */
  draftNote: string;
};

export const RECEIPT_NOTE_PURPOSES: Record<ReceiptNotePurposeKey, ReceiptNotePurpose> = {
  [PURCHASE_RECEIPT]: {
    key: PURCHASE_RECEIPT,
    label: "Penerimaan Pembelian",
    placeholder: "Receipt Note Baru",
    sourceTable: "pur_order",
    sourceNoun: "Purchase Order",
    sourceHelp: "Purchase Order yang Open",
    sourceEmpty: "Belum ada Purchase Order Open yang masih bisa diterima",
    pickLabel: "Pilih dari PO",
    partnerNoun: "Supplier",
    unit: "order",
    weighs: true,
    lotMode: "new",
    choosesStatus: false,
    linesTitle: "Diterima",
    linesHelp: "Barang Kelola Stok masuk per lot (Lot kosong diberi nomor saat posting); barang lain dan jasa dibebankan.",
    valueTitle: "Nilai Penerimaan · DPP Purchase Order",
    draftNote: "Posting membawa barang masuk stok per lot senilai DPP Purchase Order dan mencatat Barang Diterima Belum Ditagih.",
  },
  [SALES_RETURN]: {
    key: SALES_RETURN,
    label: "Penerimaan Retur Penjualan",
    placeholder: "Penerimaan Retur Baru",
    sourceTable: "sal_return",
    sourceNoun: "Sales Return",
    sourceHelp: "Sales Return yang Open",
    sourceEmpty: "Belum ada Sales Return Open yang menunggu barangnya.",
    pickLabel: "Pilih dari Sales Return",
    partnerNoun: "Customer",
    unit: "base",
    weighs: false,
    lotMode: "from_source",
    choosesStatus: true,
    linesTitle: "Barang Diterima Kembali",
    linesHelp: "Per lot yang dulu dikirim. Nilainya mengikuti nilai saat barang keluar.",
    valueTitle: "Nilai Retur · nilai saat barang keluar",
    draftNote: "Posting membawa barang kembali ke stok per lot senilai saat keluar.",
  },
  [RETURN_REDELIVERY]: {
    key: RETURN_REDELIVERY,
    label: "Penerimaan Retur Pembelian",
    placeholder: "Penerimaan Retur Pembelian Baru",
    sourceTable: "pur_return_decision",
    sourceNoun: "Keputusan Retur Pembelian",
    sourceHelp: "Keputusan yang Open",
    sourceEmpty: "Belum ada Keputusan Retur Pembelian Open yang menunggu barangnya.",
    pickLabel: "Pilih dari Keputusan",
    partnerNoun: "Supplier",
    unit: "base",
    weighs: false,
    lotMode: "by_line",
    choosesStatus: true,
    linesTitle: "Barang Diterima dari Supplier",
    linesHelp: "Ganti Barang masuk sebagai lot baru; Dikembalikan masuk sebagai lot yang dulu dikirim.",
    valueTitle: "Nilai Penerimaan · Penampung Retur Pembelian",
    draftNote: "Posting membawa barang masuk stok senilai yang menunggu di Penampung Retur Pembelian. Purchase Order dan hutang tidak berubah.",
  },
};

export const RECEIPT_NOTE_PURPOSE_KEYS = Object.keys(RECEIPT_NOTE_PURPOSES) as ReceiptNotePurposeKey[];

/** A stored or requested purpose, falling back to a purchase as the header input does. */
export function receiptNotePurpose(key: string | null | undefined): ReceiptNotePurpose {
  return RECEIPT_NOTE_PURPOSES[(key as ReceiptNotePurposeKey) ?? PURCHASE_RECEIPT] ?? RECEIPT_NOTE_PURPOSES[PURCHASE_RECEIPT];
}
