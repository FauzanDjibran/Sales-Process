import "server-only";

import { prisma } from "@/lib/prisma";
import { DAY, Refused, asDate, fourDecimals, fromUnits, isoDay, nextDailyNumber, parseQty, refusable, text, unitSeries, units as scaled, type Db } from "./production-doc";
import { destinations, lineTransferUnits, openOrders, orderShortages, standByStock } from "./production-line-transfer";
import { routeMap } from "./production-route";
import { MAX_DAYS, daysOf, type BoxQty, type SpreadPlanStatus } from "./production-spread-plan-shape";
import type { TransferStatus } from "./production-transfer-shape";

/**
 * Planning Penyebaran (P437, `docs/produksi/Perintah-Penyebaran-Plan.md`): PPIC's form for one
 * period. It holds orders, each one day and one Lanjutan Line, and each order's boxes: an item and
 * its quantity. Penyebaran only fills the boxes, by Transfer Line.
 *
 * Draft → Released, after which an order is never changed: a wrong one is closed with a reason
 * and another is added. It moves no goods and holds no stock; what an order lacks is worked out
 * when it is read.
 */

export type SpreadBoxInput = { item_id: number | null; qty: number | string };
export type SpreadOrderInput = { order_date: string; to_line_id: number | null; boxes: SpreadBoxInput[] };
export type SpreadPlanInput = { from_unit_id: number | null; date_from: string; date_to: string; note: string; orders: SpreadOrderInput[] };
export type SpreadPlanResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };

const STALE = "Status planning sudah berubah. Muat ulang.";

/** The orders of a form, inside its period. Errors keyed `orders.<i>.<field>` and `orders.<i>.boxes.<k>`. */
async function checkOrders(db: Db, raw: SpreadOrderInput[] | undefined, days: string[], errors: Record<string, string>) {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) errors._orders = "Isi minimal satu perintah.";
  const lines = new Set(destinations(await routeMap()).map((d) => d.lineId));
  const wanted = list.flatMap((o) => (o.boxes ?? []).flatMap((b) => (Number(b.item_id) ? [Number(b.item_id)] : [])));
  const items = new Map((await db.connectMItem.findMany({ where: { id: { in: wanted } }, select: { id: true, item_label: true, item_type: true, track_stock: true, status: true, is_bjl: true } })).map((i) => [i.id, i]));
  const out: { order_date: string; to_line_id: number; boxes: { box_no: number; item_id: number; base_qty: number }[] }[] = [];
  list.forEach((o, i) => {
    if (!days.includes(o.order_date)) errors[`orders.${i}.order_date`] = "Tanggal di luar periode planning.";
    if (!lines.has(Number(o.to_line_id))) errors[`orders.${i}.to_line_id`] = "Pilih line tujuan yang punya routing aktif.";
    const boxes = (o.boxes ?? []).map((b, k) => {
      const item = items.get(Number(b.item_id));
      const qty = parseQty(b.qty);
      const fail = (m: string) => void (errors[`orders.${i}.boxes.${k}`] = m);
      if (!item) fail("Pilih barang.");
      else if (item.item_type !== "Barang" || !item.track_stock || item.status !== "Active") fail(`${item.item_label} bukan Barang aktif dengan Kelola Stok.`);
      else if (item.is_bjl) fail(`${item.item_label} BJL: tidak pernah masuk line Lanjutan.`);
      else if (!(qty > 0)) fail("Isi qty lebih dari 0.");
      else if (!fourDecimals(qty)) fail("Paling banyak 4 angka desimal.");
      return { box_no: k + 1, item_id: Number(b.item_id), base_qty: fromUnits(scaled(qty)) };
    });
    if (!boxes.length) errors[`orders.${i}.boxes`] = "Isi kotaknya: barang dan qty.";
    out.push({ order_date: o.order_date, to_line_id: Number(o.to_line_id), boxes });
  });
  // A day's orders keep the order they were typed in.
  return out.sort((a, b) => a.order_date.localeCompare(b.order_date));
}

async function check(db: Db, input: SpreadPlanInput) {
  const errors: Record<string, string> = {};
  const unit = (await lineTransferUnits()).find((u) => u.id === Number(input.from_unit_id));
  if (!unit) errors.from_unit_id = "Pilih unit terakhir line Persiapan.";
  const days = DAY.test(input.date_from) && DAY.test(input.date_to) ? daysOf(input.date_from, input.date_to) : [];
  if (!DAY.test(input.date_from)) errors.date_from = "Isi tanggal.";
  if (!DAY.test(input.date_to)) errors.date_to = "Isi tanggal.";
  else if (!days.length && !errors.date_from) errors.date_to = `Periode 1 sampai ${MAX_DAYS} hari, tidak sebelum tanggal awal.`;
  const orders = days.length ? await checkOrders(db, input.orders, days, errors) : [];
  if (!unit || Object.keys(errors).length) return { ok: false as const, errors };
  return { ok: true as const, unit, orders, header: { from_unit_id: unit.id, date_from: asDate(input.date_from), date_to: asDate(input.date_to), note: text(input.note) } };
}

type CheckedOrders = Awaited<ReturnType<typeof checkOrders>>;
const rowsOf = (orders: CheckedOrders, after = 0) =>
  orders.map((o, i) => ({ seq: after + i + 1, order_date: asDate(o.order_date), to_line_id: o.to_line_id, boxes: { create: o.boxes } }));

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "prd_spread_plan", row_id: id, action, event, by } });
}

export async function createSpreadPlan(input: SpreadPlanInput, actorId: number): Promise<SpreadPlanResult> {
  const c = await check(prisma, input);
  if (!c.ok) return c;
  return prisma.$transaction(async (tx) => {
    // Numbered on the day it is made: its period may still change.
    const series = unitSeries("PPY", c.unit.label, new Date());
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
    const last = await tx.prdSpreadPlan.findFirst({ where: { plan_no: { startsWith: series } }, orderBy: { plan_no: "desc" }, select: { plan_no: true } });
    const row = await tx.prdSpreadPlan.create({ data: { ...c.header, plan_no: nextDailyNumber(series, last?.plan_no ?? null), created_by: actorId, orders: { create: rowsOf(c.orders) } } });
    await audit(tx, row.id, "TAMBAH", "create", actorId);
    return { ok: true as const, id: row.id, no: row.plan_no };
  });
}

/** A Draft is replaced whole. */
export async function updateSpreadPlan(id: number, input: SpreadPlanInput, actorId: number): Promise<SpreadPlanResult> {
  const c = await check(prisma, input);
  if (!c.ok) return c;
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      const held = await tx.prdSpreadPlan.updateMany({ where: { id, status: "Draft" }, data: { ...c.header, updated_by: actorId } });
      if (held.count !== 1) throw new Refused({ _form: STALE });
      await tx.prdSpreadOrder.deleteMany({ where: { spread_plan_id: id } });
      const row = await tx.prdSpreadPlan.update({ where: { id }, data: { orders: { create: rowsOf(c.orders) } } });
      await audit(tx, id, "UPDATE", "update", actorId);
      return { ok: true as const, id, no: row.plan_no };
    })
  );
}

/** Rilis: what was saved is checked again, then locked. */
export async function releaseSpreadPlan(id: number, actorId: number): Promise<SpreadPlanResult> {
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      const held = await tx.prdSpreadPlan.updateMany({ where: { id, status: "Draft" }, data: { status: "Released", updated_by: actorId } });
      if (held.count !== 1) throw new Refused({ _form: STALE });
      const p = await tx.prdSpreadPlan.findUniqueOrThrow({ where: { id }, include: { orders: { orderBy: { seq: "asc" }, include: { boxes: { orderBy: { box_no: "asc" } } } } } });
      const c = await check(tx, {
        from_unit_id: p.from_unit_id,
        date_from: isoDay(p.date_from),
        date_to: isoDay(p.date_to),
        note: p.note ?? "",
        orders: p.orders.map((o) => ({ order_date: isoDay(o.order_date), to_line_id: o.to_line_id, boxes: o.boxes.map((b) => ({ item_id: b.item_id, qty: b.base_qty.toString() })) })),
      });
      if (!c.ok) throw new Refused({ _form: `Belum bisa dirilis: ${Object.values(c.errors)[0]}` });
      await audit(tx, id, "UPDATE", "release", actorId);
      return { ok: true as const, id, no: p.plan_no };
    })
  );
}

export async function cancelSpreadPlan(id: number, reason: string, actorId: number): Promise<SpreadPlanResult> {
  const why = text(reason);
  if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      const held = await tx.prdSpreadPlan.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
      if (held.count !== 1) throw new Refused({ _form: STALE });
      await audit(tx, id, "UPDATE", "cancel", actorId);
      const p = await tx.prdSpreadPlan.findUniqueOrThrow({ where: { id }, select: { plan_no: true } });
      return { ok: true as const, id, no: p.plan_no };
    })
  );
}

/** Adds orders to a released Planning, in force at once: what replaces a closed one, or came up later. */
export async function addSpreadOrders(id: number, orders: SpreadOrderInput[], actorId: number): Promise<SpreadPlanResult> {
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      // The row is held by this update, so two additions never take one seq.
      const held = await tx.prdSpreadPlan.updateMany({ where: { id, status: "Released" }, data: { updated_by: actorId } });
      if (held.count !== 1) throw new Refused({ _form: STALE });
      const p = await tx.prdSpreadPlan.findUniqueOrThrow({ where: { id }, include: { orders: { orderBy: { seq: "desc" }, take: 1, select: { seq: true } } } });
      const errors: Record<string, string> = {};
      const checked = await checkOrders(tx, orders, daysOf(isoDay(p.date_from), isoDay(p.date_to)), errors);
      if (Object.keys(errors).length) throw new Refused(errors);
      await tx.prdSpreadPlan.update({ where: { id }, data: { orders: { create: rowsOf(checked, p.orders[0]?.seq ?? 0) } } });
      await audit(tx, id, "UPDATE", "add", actorId);
      return { ok: true as const, id, no: p.plan_no };
    })
  );
}

/** Tutup: an order that sent nothing is given up, with its reason; the other days go on. */
export async function closeSpreadOrder(orderId: number, reason: string, actorId: number): Promise<SpreadPlanResult> {
  const why = text(reason);
  if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      // Held first, so a Transfer Line being sent is finished before it is looked for.
      await tx.$executeRaw`SELECT id FROM prd_spread_order WHERE id = ${orderId} FOR UPDATE`;
      const held = await tx.prdSpreadOrder.updateMany({ where: { id: orderId, closed_at: null, line_transfer: { is: null }, spread_plan: { status: "Released" } }, data: { closed_at: new Date(), closed_by: actorId, status_reason: why } });
      if (held.count !== 1) throw new Refused({ _form: "Perintah ini sudah dikirim, sudah ditutup, atau planningnya belum dirilis. Muat ulang." });
      const o = await tx.prdSpreadOrder.findUniqueOrThrow({ where: { id: orderId }, include: { spread_plan: { select: { id: true, plan_no: true } } } });
      await audit(tx, o.spread_plan.id, "UPDATE", "close", actorId);
      return { ok: true as const, id: o.spread_plan.id, no: o.spread_plan.plan_no };
    })
  );
}

/** PPIC's words on how an order went, sent, closed or still waiting; they may be changed later. */
export async function saveSpreadAnalysis(orderId: number, analysis: string, solution: string, actorId: number): Promise<SpreadPlanResult> {
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      const held = await tx.prdSpreadOrder.updateMany({ where: { id: orderId, spread_plan: { status: "Released" } }, data: { analysis: text(analysis), solution: text(solution) } });
      if (held.count !== 1) throw new Refused({ _form: STALE });
      const o = await tx.prdSpreadOrder.findUniqueOrThrow({ where: { id: orderId }, select: { spread_plan: { select: { id: true, plan_no: true } } } });
      await audit(tx, o.spread_plan.id, "UPDATE", "analysis", actorId);
      return { ok: true as const, id: o.spread_plan.id, no: o.spread_plan.plan_no };
    })
  );
}

// -------------------------------------------------------------------- reads

export type SpreadPlanRow = { id: number; no: string; status: SpreadPlanStatus; dateFrom: string; dateTo: string; unitLabel: string; unitName: string; orders: number; open: number; boxes: number };

/** `units`: the actor's Units, or null for all (P260). */
export async function listSpreadPlans(units: number[] | null = null): Promise<SpreadPlanRow[]> {
  const rows = await prisma.prdSpreadPlan.findMany({
    where: units ? { from_unit_id: { in: units } } : {},
    orderBy: [{ date_from: "desc" }, { id: "desc" }],
    include: { from_unit: true, orders: { select: { closed_at: true, line_transfer: { select: { id: true } }, _count: { select: { boxes: true } } } } },
  });
  return rows.map((p) => ({
    id: p.id,
    no: p.plan_no,
    status: p.status,
    dateFrom: isoDay(p.date_from),
    dateTo: isoDay(p.date_to),
    unitLabel: p.from_unit.unit_label,
    unitName: p.from_unit.unit_name,
    orders: p.orders.length,
    open: p.status === "Released" ? p.orders.filter((o) => !o.closed_at && !o.line_transfer).length : 0,
    boxes: p.orders.reduce((a, o) => a + o._count.boxes, 0),
  }));
}

export type SpreadOrderView = {
  id: number;
  date: string;
  lineId: number;
  boxes: BoxQty[];
  /** Why PPIC closed it; null while it stands. */
  closedReason: string | null;
  /** The Transfer Line that carried it out, with what its own lines hold. */
  sent: { id: number; no: string; date: string; status: TransferStatus; boxes: BoxQty[] } | null;
  analysis: string;
  solution: string;
  /** What stock lacks for it after the earlier orders; empty when it can be done, or when it does not wait. */
  short: BoxQty[];
};
export type SpreadPlanView = { id: number; no: string; status: SpreadPlanStatus; statusReason: string | null; dateFrom: string; dateTo: string; unitId: number; note: string; orders: SpreadOrderView[] };

export async function getSpreadPlan(id: number): Promise<SpreadPlanView | null> {
  const p = await prisma.prdSpreadPlan.findUnique({ where: { id }, include: { orders: { orderBy: [{ order_date: "asc" }, { seq: "asc" }], include: { line_transfer: { include: { lines: { select: { item_id: true, base_qty: true } } } }, boxes: { orderBy: { box_no: "asc" } } } } } });
  if (!p) return null;
  const short = p.status === "Released" ? await orderShortages(p.from_unit_id) : new Map<number, BoxQty[]>();
  return {
    id: p.id,
    no: p.plan_no,
    status: p.status,
    statusReason: p.status_reason,
    dateFrom: isoDay(p.date_from),
    dateTo: isoDay(p.date_to),
    unitId: p.from_unit_id,
    note: p.note ?? "",
    orders: p.orders.map((o) => ({
      id: o.id,
      date: isoDay(o.order_date),
      lineId: o.to_line_id,
      boxes: o.boxes.map((b) => ({ itemId: b.item_id, qty: b.base_qty.toNumber() })),
      closedReason: o.closed_at ? o.status_reason : null,
      sent: o.line_transfer ? { id: o.line_transfer.id, no: o.line_transfer.transfer_no, date: isoDay(o.line_transfer.transfer_date), status: o.line_transfer.status, boxes: o.line_transfer.lines.map((l) => ({ itemId: l.item_id, qty: l.base_qty.toNumber() })) } : null,
      analysis: o.analysis ?? "",
      solution: o.solution ?? "",
      short: short.get(o.id) ?? [],
    })),
  };
}

export type SpreadPlanOptions = {
  units: { id: number; label: string; name: string }[];
  /** `toUnit`: the first Unit of the Line's active routing; null when it has none now. */
  lines: { id: number; label: string; name: string; toUnit: string | null }[];
  items: { id: number; label: string; name: string; uom: string; active: boolean }[];
  /** Per Unit: what waits in Stand By, and what released orders of other Plannings still ask. */
  supply: { unitId: number; stock: BoxQty[]; ordered: BoxQty[] }[];
};

/** The form's choices, and the names of what a stored Planning holds whatever their status. */
export async function spreadPlanOptions(plan: SpreadPlanView | null = null): Promise<SpreadPlanOptions> {
  const map = await routeMap();
  const to = new Map(destinations(map).map((d) => [d.lineId, d.unitId]));
  const keepItems = [...new Set(plan?.orders.flatMap((o) => o.boxes.map((b) => b.itemId)) ?? [])];
  const [active, unitRows, lineRows, items] = await Promise.all([
    lineTransferUnits(),
    prisma.connectRefUnit.findMany({ select: { id: true, unit_label: true, unit_name: true } }),
    prisma.connectPrdLine.findMany({ where: { id: { in: [...to.keys(), ...(plan?.orders.map((o) => o.lineId) ?? [])] } }, orderBy: { line_code: "asc" }, select: { id: true, line_label: true, line_name: true } }),
    prisma.connectMItem.findMany({ where: { OR: [{ status: "Active", item_type: "Barang", track_stock: true, is_bjl: false }, { id: { in: keepItems } }] }, orderBy: { item_label: "asc" }, select: { id: true, item_label: true, item_name: true, status: true, base_uom: { select: { uom_label: true } } } }),
  ]);
  const own = plan && !active.some((u) => u.id === plan.unitId) ? unitRows.filter((u) => u.id === plan.unitId).map((u) => ({ id: u.id, label: u.unit_label, name: u.unit_name })) : [];
  const units = [...active, ...own];
  const mine = new Set(plan?.orders.map((o) => o.id));
  const label = new Map(unitRows.map((u) => [u.id, u.unit_label]));
  return {
    units,
    lines: lineRows.map((l) => ({ id: l.id, label: l.line_label, name: l.line_name, toUnit: label.get(to.get(l.id) ?? 0) ?? null })),
    items: items.map((i) => ({ id: i.id, label: i.item_label, name: i.item_name, uom: i.base_uom.uom_label, active: i.status === "Active" })),
    supply: await Promise.all(
      units.map(async (u) => ({
        unitId: u.id,
        stock: [...(await standByStock(u.id))].map(([itemId, qty]) => ({ itemId, qty })),
        ordered: (await openOrders(u.id)).filter((o) => !mine.has(o.id)).flatMap((o) => o.boxes),
      }))
    ),
  };
}

export async function spreadPlanUnit(id: number): Promise<number | null> {
  return (await prisma.prdSpreadPlan.findUnique({ where: { id }, select: { from_unit_id: true } }))?.from_unit_id ?? null;
}

export async function spreadOrderUnit(orderId: number): Promise<number | null> {
  return (await prisma.prdSpreadOrder.findUnique({ where: { id: orderId }, select: { spread_plan: { select: { from_unit_id: true } } } }))?.spread_plan.from_unit_id ?? null;
}

export async function spreadPlanNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdSpreadPlan.findMany({ where: { id: { in: ids } }, select: { id: true, plan_no: true } });
  return new Map(rows.map((r) => [r.id, r.plan_no]));
}
