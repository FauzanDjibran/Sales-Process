/**
 * What each Receipt Note purpose does on screen (P373, `Receipt-Note-Purpose-Plan.md`
 * RP2). The table, the action and the posting are one for every purpose (P106,
 * P268); only behaviour differs, and it is read from here so one form serves
 * them all, as `delivery-note-purposes.ts` and `stock-receipt-purposes.ts` do.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import { PURCHASE_RECEIPT, SALES_RETURN } from "./receipt-note-workflow";

export type ReceiptNotePurposeKey = typeof PURCHASE_RECEIPT | typeof SALES_RETURN;

export type ReceiptNotePurpose = {
  key: ReceiptNotePurposeKey;
  /** The Tujuan as the form shows it. */
  label: string;
  /** The heading of a new one. */
  placeholder: string;
  /** The source document, its picker's help and what it says when there is none. */
  sourceNoun: string;
  sourceHelp: string;
  sourceEmpty: string;
  /** The button that picks lines from the source. */
  pickLabel: string;
  partnerNoun: string;
  /** `order`: the source line's unit, with its base under it; `base`: the item's base unit. */
  unit: "order" | "base";
  /** A line of an item with a Timbangan is weighed (P321). */
  weighs: boolean;
  /** `new`: lots are typed as new No. Stok; `from_source`: lots are those that left on the source. */
  lotMode: "new" | "from_source";
  /** Each lot names the stock status it comes back under. */
  choosesStatus: boolean;
  /** The supplier's delivery note number is asked. */
  supplierDn: boolean;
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
    sourceNoun: "Purchase Order",
    sourceHelp: "Purchase Order yang Open",
    sourceEmpty: "Belum ada Purchase Order Open yang masih bisa diterima",
    pickLabel: "Pilih dari PO",
    partnerNoun: "Supplier",
    unit: "order",
    weighs: true,
    lotMode: "new",
    choosesStatus: false,
    supplierDn: true,
    linesTitle: "Diterima",
    linesHelp: "Barang Kelola Stok masuk per lot (Lot kosong diberi nomor saat posting); barang lain dan jasa dibebankan.",
    valueTitle: "Nilai Penerimaan · DPP Purchase Order",
    draftNote: "Posting membawa barang masuk stok per lot senilai DPP Purchase Order dan mencatat Barang Diterima Belum Ditagih.",
  },
  [SALES_RETURN]: {
    key: SALES_RETURN,
    label: "Penerimaan Retur Penjualan",
    placeholder: "Penerimaan Retur Baru",
    sourceNoun: "Sales Return",
    sourceHelp: "Sales Return yang Open",
    sourceEmpty: "Belum ada Sales Return Open yang menunggu barangnya.",
    pickLabel: "Pilih dari Sales Return",
    partnerNoun: "Customer",
    unit: "base",
    weighs: false,
    lotMode: "from_source",
    choosesStatus: true,
    supplierDn: false,
    linesTitle: "Barang Diterima Kembali",
    linesHelp: "Per lot yang dulu dikirim. Nilainya mengikuti nilai saat barang keluar, sehingga HPP dibalik tepat.",
    valueTitle: "Nilai Retur · nilai saat barang keluar",
    draftNote: "Posting membawa barang kembali ke stok per lot senilai saat keluar dan membalik HPP.",
  },
};

export const RECEIPT_NOTE_PURPOSE_KEYS = Object.keys(RECEIPT_NOTE_PURPOSES) as ReceiptNotePurposeKey[];

/** A stored or requested purpose, falling back to a purchase as the header input does. */
export function receiptNotePurpose(key: string | null | undefined): ReceiptNotePurpose {
  return RECEIPT_NOTE_PURPOSES[(key as ReceiptNotePurposeKey) ?? PURCHASE_RECEIPT] ?? RECEIPT_NOTE_PURPOSES[PURCHASE_RECEIPT];
}
