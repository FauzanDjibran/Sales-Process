import { PURCHASE_RETURN_DECISION_TRANSITIONS, RETURN_DECISION_TRANSITIONS } from "@/lib/erp/return-decision-workflow";
import type { DecisionReceipt, ReturnDecisionListRow, ReturnDecisionView } from "@/lib/erp/return-decision";
import type { DecisionNote, PurchaseReturnDecisionListRow, PurchaseReturnDecisionView } from "@/lib/erp/purchase-return-decision";

/**
 * The two Keputusan Retur share one set of screens (P423): a customer's return,
 * decided on its Receipt Note, and a return to a supplier, decided on its
 * Delivery Note. Only their words, links and steps differ, and those are here;
 * the purchase side's rows are read into the sales side's shape below.
 */
export type DecisionSide = "sales" | "purchase";

export const DECISION_SIDE = {
  sales: {
    module: "Penjualan",
    title: "Keputusan Retur",
    path: "/sales/return-decision",
    sub: "Hasil barang retur yang diterima setelah ditagih.",
    empty: "Keputusan dibuat bila barang yang sudah ditagih dikembalikan customer.",
    source: "Receipt Note",
    sourcePath: "/inventory/receipt-note",
    partner: "Customer",
    moved: "Diterima",
    returnDoc: "Sales Return",
    returnPath: "/sales/return",
    order: "PO Customer",
    orderPath: "/sales/customer-order",
    /** Goods leave for the partner, so an address is asked. */
    ships: true,
    linesHelp: "Satu barang boleh dibagi ke beberapa hasil. Dikembalikan: klaim tidak diterima, barang yang sama dikirim balik.",
    pickSubtitle: "barang yang kembali setelah ditagih",
    linksHelp: "Ganti Uang dijalankan Credit Note; Ganti Barang dan Dikembalikan dijalankan Delivery Note.",
    linksEmpty: "Credit Note dan Delivery Note yang dibuat dari keputusan ini akan muncul di sini.",
    positionEmpty: "Belum ada barang yang diterima kembali.",
    transitions: RETURN_DECISION_TRANSITIONS,
  },
  purchase: {
    module: "Pembelian",
    title: "Keputusan Retur Pembelian",
    path: "/purchasing/return-decision",
    sub: "Hasil barang yang diretur ke supplier setelah ditagih.",
    empty: "Keputusan dibuat bila barang yang sudah ditagih supplier dikirim balik.",
    source: "Delivery Note",
    sourcePath: "/inventory/delivery-note",
    partner: "Supplier",
    moved: "Dikirim",
    returnDoc: "Purchase Return",
    returnPath: "/purchasing/return",
    order: "Purchase Order",
    orderPath: "/purchasing/order/goods",
    ships: false,
    linesHelp: "Satu barang boleh dibagi ke beberapa hasil. Dikembalikan: klaim tidak diterima supplier, barang yang sama kembali ke gudang.",
    pickSubtitle: "barang yang dikirim ke supplier setelah ditagih",
    linksHelp: "Ganti Uang dijalankan Credit Note Pembelian; Ganti Barang dan Dikembalikan dijalankan Receipt Note.",
    linksEmpty: "Credit Note Pembelian dan Receipt Note yang dibuat dari keputusan ini akan muncul di sini.",
    positionEmpty: "Belum ada barang yang dikirim ke supplier.",
    transitions: PURCHASE_RETURN_DECISION_TRANSITIONS,
  },
} as const;

export const decisionNoteAsSource = (n: DecisionNote): DecisionReceipt => ({
  id: n.id,
  rnNo: n.dnNo,
  rnDate: n.dnDate,
  salesReturnId: n.purchaseReturnId,
  returnNo: n.returnNo,
  customerOrderId: n.purchaseOrderId,
  customerOrderNo: n.orderNo,
  customerId: n.supplierId,
  customerLabel: n.supplierLabel,
  customerName: n.supplierName,
  addressId: 0,
  addresses: [],
  lines: n.lines.map(({ sent, ...l }) => ({ ...l, received: sent, deliveryNoteNo: n.dnNo })),
});

export const purchaseDecisionAsView = (d: PurchaseReturnDecisionView): ReturnDecisionView => ({
  id: d.id,
  decisionNo: d.decisionNo,
  status: d.status,
  receiptNoteId: d.deliveryNoteId,
  header: { receipt_note_id: d.header.delivery_note_id, decision_date: d.header.decision_date, address_id: null, note: d.header.note },
  lines: d.lines.map(({ delivery_note_line_id, ...l }) => ({ ...l, receipt_note_line_id: delivery_note_line_id })),
  statusReason: d.statusReason,
});

export const purchaseDecisionAsRow = ({ deliveryNoteId, dnNo, supplierLabel, supplierName, ...r }: PurchaseReturnDecisionListRow): ReturnDecisionListRow => ({
  ...r,
  receiptNoteId: deliveryNoteId,
  rnNo: dnNo,
  customerLabel: supplierLabel,
  customerName: supplierName,
});
