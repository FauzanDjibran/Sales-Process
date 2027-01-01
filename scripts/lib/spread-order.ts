import { sendLineTransfer, type LineTransferPart, type LineTransferResult } from "../../src/lib/erp/production-line-transfer";
import { createSpreadPlan, releaseSpreadPlan } from "../../src/lib/erp/production-spread-plan";
import { prisma } from "../../src/lib/prisma";

export type OrderedBox = { itemId: number; qty: number; parts: LineTransferPart[] };
export type OrderedSend = { fromUnitId: number; toLineId: number; date: string; boxes: OrderedBox[] };

/** PPIC's part for scripts and tests: a Planning of one order, released. Its id and its boxes' ids in order. */
export async function releaseOrder(o: OrderedSend, actorId: number): Promise<{ planId: number; orderId: number; boxIds: number[] }> {
  const plan = await createSpreadPlan({ from_unit_id: o.fromUnitId, date_from: o.date, date_to: o.date, note: "", orders: [{ order_date: o.date, to_line_id: o.toLineId, boxes: o.boxes.map((b) => ({ item_id: b.itemId, qty: b.qty })) }] }, actorId);
  if (!plan.ok) throw new Error(`Planning Penyebaran: ${JSON.stringify(plan.errors)}`);
  const released = await releaseSpreadPlan(plan.id, actorId);
  if (!released.ok) throw new Error(`Rilis Planning: ${JSON.stringify(released.errors)}`);
  const order = await prisma.prdSpreadOrder.findFirstOrThrow({ where: { spread_plan_id: plan.id }, include: { boxes: { orderBy: { box_no: "asc" } } } });
  return { planId: plan.id, orderId: order.id, boxIds: order.boxes.map((b) => b.id) };
}

/** An order and the Transfer Line that fills it, in one step. */
export async function orderAndSend(o: OrderedSend, actorId: number): Promise<LineTransferResult> {
  const { orderId, boxIds } = await releaseOrder(o, actorId);
  return sendLineTransfer({ spread_order_id: orderId, transfer_date: o.date, note: "", boxes: o.boxes.map((b, i) => ({ box_id: boxIds[i], parts: b.parts })) }, actorId);
}
