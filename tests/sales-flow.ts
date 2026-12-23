import assert from "node:assert/strict";

import { creditedOnReceiptLines } from "../src/lib/erp/ar-credit-note";
import { createCustomerOrder, transitionCustomerOrder } from "../src/lib/erp/customer-order";
import { createDeliveryNote, transitionDeliveryNote } from "../src/lib/erp/delivery-note";
import { createDeliveryOrder, transitionDeliveryOrder } from "../src/lib/erp/delivery-order";
import { createReturnDecision, transitionReturnDecision } from "../src/lib/erp/return-decision";
import type { ReturnOutcome } from "../src/lib/erp/return-decision-workflow";
import { createSalesOrder, transitionSalesOrder } from "../src/lib/erp/sales-order";
import { prisma } from "./helpers";

/** The sales flow as fixtures: goods that left on a posted Delivery Note, and what is decided on goods that came back. */

export type SaleDocs = { co: number[]; so: number[]; do: number[]; dn: number[] };
export const saleDocs = (): SaleDocs => ({ co: [], so: [], do: [], dn: [] });

const ok: (r: { ok: boolean }) => asserts r is { ok: true } = (r) => assert.ok(r.ok, JSON.stringify(r));

/** One item sold through PO Customer → Sales Order → Delivery Order → Delivery Note; the last Posting is returned, not asserted. */
export async function ship(
  s: { customer: number; address: number; term: number; uom: number; warehouse: number; item: number; date: string; actor: number },
  lots: [trackingId: number, qty: number][],
  docs: SaleDocs = saleDocs()
) {
  const qty = lots.reduce((a, [, q]) => a + q, 0);
  const co = await createCustomerOrder(
    { order_date: s.date, customer_id: s.customer, address_id: s.address, term_id: s.term, price_mode: "Exclude", is_taxable: false, po_no: "", po_date: "", salesperson: "", note: "" },
    [{ item_id: s.item, uom_id: s.uom, qty, price: 1_000, discount_type: null, discount_value: null, withholding_tax_id: null, note: "" }],
    s.actor
  );
  ok(co);
  docs.co.push(co.id);
  for (const a of ["submit", "approve"] as const) ok(await transitionCustomerOrder(co.id, a, s.actor));
  const coLine = await prisma.salCustomerOrderLine.findFirstOrThrow({ where: { order_id: co.id } });
  const so = await createSalesOrder({ customer_order_id: co.id, order_date: s.date, delivery_date: s.date, address_id: s.address, note: "" }, [{ customer_order_line_id: coLine.id, qty, note: "" }], s.actor);
  ok(so);
  docs.so.push(so.id);
  for (const a of ["submit", "approve", "confirm"] as const) ok(await transitionSalesOrder(so.id, a, s.actor));
  const soLine = await prisma.salOrderLine.findFirstOrThrow({ where: { order_id: so.id } });
  const dOrder = await createDeliveryOrder({ customer_order_id: co.id, do_date: s.date, delivery_date: s.date, warehouse_id: s.warehouse, address_id: s.address, note: "" }, [{ sales_order_line_id: soLine.id, qty, note: "" }], s.actor);
  ok(dOrder);
  docs.do.push(dOrder.id);
  ok(await transitionDeliveryOrder(dOrder.id, "issue", s.actor));
  const doLine = await prisma.salDeliveryOrderLine.findFirstOrThrow({ where: { delivery_order_id: dOrder.id } });
  const dn = await createDeliveryNote(
    { source_doc_id: dOrder.id, dn_date: s.date, vehicle_no: "", driver_name: "", note: "" },
    [{ source_doc_line_id: doLine.id, qty, note: "", picks: lots.map(([tracking_id, base_qty]) => ({ tracking_id, base_qty })) }],
    s.actor
  );
  ok(dn);
  docs.dn.push(dn.id);
  return { dnId: dn.id, posted: await transitionDeliveryNote(dn.id, "post", s.actor) };
}

/** Removes what `ship` wrote. */
export async function cleanupSales(docs: SaleDocs) {
  await prisma.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: { in: docs.dn } } } });
  await prisma.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: { in: docs.dn } } });
  await prisma.logDeliveryNote.deleteMany({ where: { id: { in: docs.dn } } });
  await prisma.salDeliveryOrderLine.deleteMany({ where: { delivery_order_id: { in: docs.do } } });
  await prisma.salDeliveryOrder.deleteMany({ where: { id: { in: docs.do } } });
  await prisma.salOrderLine.deleteMany({ where: { order_id: { in: docs.so } } });
  await prisma.salOrder.deleteMany({ where: { id: { in: docs.so } } });
  await prisma.salCustomerOrderLine.deleteMany({ where: { order_id: { in: docs.co } } });
  await prisma.salCustomerOrder.deleteMany({ where: { id: { in: docs.co } } });
  for (const [entity_key, ids] of [["log_delivery_note", docs.dn], ["sal_delivery_order", docs.do], ["sal_order", docs.so], ["sal_customer_order", docs.co]] as const)
    await prisma.auditLog.deleteMany({ where: { entity_key, row_id: { in: ids } } });
}

/** An Open Keputusan Retur on a posted Receipt Note; its lines in the order given. */
export async function decide(receiptNoteId: number, date: string, addressId: number, lines: [receiptNoteLineId: number, outcome: ReturnOutcome, qty: number][], actor: number) {
  const r = await createReturnDecision(
    { receipt_note_id: receiptNoteId, decision_date: date, address_id: addressId, note: "" },
    lines.map(([receipt_note_line_id, outcome, qty]) => ({ receipt_note_line_id, outcome, qty })),
    actor,
    creditedOnReceiptLines
  );
  ok(r);
  for (const a of ["submit", "approve"] as const) ok(await transitionReturnDecision(r.id, a, actor, creditedOnReceiptLines));
  const stored = await prisma.salReturnDecisionLine.findMany({ where: { decision_id: r.id }, orderBy: { line_no: "asc" } });
  return { id: r.id, lines: stored.map((l) => l.id) };
}

/** Removes the decisions made on these Receipt Notes. */
export async function cleanupDecisions(receiptNoteIds: number[]) {
  const ids = (await prisma.salReturnDecision.findMany({ where: { receipt_note_id: { in: receiptNoteIds } }, select: { id: true } })).map((d) => d.id);
  await prisma.salReturnDecisionLine.deleteMany({ where: { decision_id: { in: ids } } });
  await prisma.salReturnDecision.deleteMany({ where: { id: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_return_decision", row_id: { in: ids } } });
}
