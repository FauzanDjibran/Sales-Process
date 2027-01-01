import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { DAY, Refused, asDate, docTypeId, fourDecimals, fromUnits, isoDay, nextDailyNumber, parseQty, refusable, text, unitSeries, units as scaled } from "./production-doc";
import { availableBuckets, bucketsByIds, consumeBucket, formPartai, issueJob, linkTracking, produceIntoBucket, registerMergedStock, trackingsByIds, transferBucket, type BucketView } from "./production-ledger";
import { holdProductionPeriod } from "./production-period";
import { endsStartLine, exitBetween, routeMap, type RouteMap } from "./production-route";
import { shortages, type BoxQty } from "./production-spread-plan-shape";
import type { TransferStatus } from "./production-transfer-shape";

/**
 * Transfer Line (P433, `docs/produksi/Alur-Line-Produksi-Plan.md` §6): how goods leave a
 * Persiapan Line for a Lanjutan one. At the last Unit of the Persiapan Line goods wait in Stand By
 * without Partai and Job; here they fill the boxes of one PPIC order (P437, `Perintah-Penyebaran-Plan.md`).
 * **One box = one item = one new No. Stok = one No. Job**, from one or several No. Stok of that item,
 * in part if wanted; quantity and value add up. **One order = one document = one new partai**, on the
 * active routing of its Line. Every box is met exactly and all at once, or nothing is sent.
 *
 * Made and sent in one step, never a Draft, never cancelled: every number is born at Kirim. Across
 * Workstations the goods are Dalam Perjalanan until the first Unit of that Line presses Terima;
 * inside one they arrive at once. No Unit cost and no journal: the value stays with its jenis.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type LineTransferPart = { bucket_id: number | null; qty: number | string };
export type LineTransferInput = { spread_order_id: number; transfer_date: string; note: string; boxes: { box_id: number; parts: LineTransferPart[] }[] };
export type LineTransferResult = { ok: true; id: number; no: string; status: TransferStatus } | { ok: false; errors: Record<string, string> };

/** The Units a Lanjutan Line starts at; a Line without an active routing is not offered. */
export const destinations = (map: RouteMap) =>
  map.lines.flatMap((l) => {
    const first = l.start ? undefined : map.routings.find((r) => r.active && r.lineId === l.id)?.steps[0];
    return first ? [{ lineId: l.id, label: l.label, name: l.name, unitId: first.unitId, workstationId: first.workstationId }] : [];
  });

const orderInclude = { spread_plan: true, line_transfer: { select: { id: true } }, boxes: { orderBy: { box_no: "asc" as const }, include: { item: { include: { base_uom: true } } } } };
type OrderRow = Prisma.PrdSpreadOrderGetPayload<{ include: typeof orderInclude }>;

/** The released orders of a Unit that nothing has sent and nobody closed. */
const waiting = (unitId: number) => ({ closed_at: null, line_transfer: { is: null }, spread_plan: { from_unit_id: unitId, status: "Released" as const } });

/** What waits in Stand By of a Unit for a Transfer Line, per item. */
export async function standByStock(unitId: number): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  for (const b of await lineTransferBuckets(unitId)) out.set(b.itemId, fromUnits(scaled(out.get(b.itemId) ?? 0) + scaled(b.qty)));
  return out;
}

/** The orders of a Unit still waiting, earliest first: the queue its stock is read against (P437). */
export async function openOrders(unitId: number): Promise<{ id: number; boxes: BoxQty[] }[]> {
  const rows = await prisma.prdSpreadOrder.findMany({ where: waiting(unitId), orderBy: [{ order_date: "asc" }, { id: "asc" }], select: { id: true, boxes: { select: { item_id: true, base_qty: true } } } });
  return rows.map((o) => ({ id: o.id, boxes: o.boxes.map((b) => ({ itemId: b.item_id, qty: b.base_qty.toNumber() })) }));
}

/** What each waiting order of a Unit lacks after the ones before it; empty when it can be sent. */
export const orderShortages = async (unitId: number) => shortages(await standByStock(unitId), await openOrders(unitId));

const shortText = (o: OrderRow, short: BoxQty[]) =>
  short.map((s) => {
    const item = o.boxes.find((b) => b.item_id === s.itemId)!.item;
    return `${item.item_name} kurang ${String(s.qty).replace(".", ",")} ${item.base_uom.uom_label}`;
  }).join(", ");

async function check(db: Db, input: LineTransferInput) {
  const errors: Record<string, string> = {};
  const refuse = (m: string) => ({ ok: false as const, errors: { _form: m } });
  const order = await db.prdSpreadOrder.findUnique({ where: { id: Number(input.spread_order_id) || 0 }, include: orderInclude });
  if (!order || order.spread_plan.status !== "Released") return refuse("Transfer Line hanya mengisi perintah PPIC yang sudah dirilis.");
  if (order.closed_at) return refuse("Perintah ini sudah ditutup PPIC.");
  if (order.line_transfer) return refuse("Perintah ini sudah dikirim.");
  const from = await db.connectRefUnit.findUniqueOrThrow({ where: { id: order.spread_plan.from_unit_id } });
  if (from.status !== "Active") return refuse(`Unit ${from.unit_label} nonaktif.`);
  const map = await routeMap();
  const dest = destinations(map).find((d) => d.lineId === order.to_line_id);
  const to = dest ? await db.connectRefUnit.findUnique({ where: { id: dest.unitId } }) : null;
  if (!dest || !to) return refuse("Line tujuan perintah ini tidak punya routing aktif.");
  if (to.status !== "Active") return refuse(`Unit ${to.unit_label}, awal line ${dest.name}, nonaktif.`);
  const short = (await orderShortages(from.id)).get(order.id) ?? [];
  if (short.length) return refuse(`Stok belum cukup setelah perintah yang lebih awal: ${shortText(order, short)}.`);
  if (!DAY.test(input.transfer_date)) errors.transfer_date = "Isi tanggal.";

  const given = new Map((Array.isArray(input.boxes) ? input.boxes : []).map((b) => [Number(b.box_id), b.parts ?? []]));
  if ([...given.keys()].some((id) => !order.boxes.some((b) => b.id === id))) return refuse("Ada kotak yang bukan milik perintah ini. Muat ulang.");
  const buckets = await bucketsByIds([...given.values()].flatMap((parts) => parts.flatMap((p) => (p.bucket_id ? [Number(p.bucket_id)] : []))), db);
  const taken = new Map<number, number>(); // bucket → units taken over all boxes
  const rows = order.boxes.map((box, i) => {
    const parts: { bucket: BucketView; qty: number }[] = [];
    const bad = Object.keys(errors).length;
    (given.get(box.id) ?? []).forEach((p, k) => {
      const fail = (m: string) => void (errors[`boxes.${i}.parts.${k}`] = m);
      const b = buckets.get(Number(p.bucket_id));
      if (!b || b.unitId !== from.id || b.stage !== "StandBy" || b.auxiliary || !(b.qty > 0)) return fail("Barang ini tidak lagi di Stand By unit ini.");
      if (b.isBjl) return fail(`${b.lotNo} BJL: hanya keluar ke gudang lewat BSTB Pengeluaran.`);
      if (!endsStartLine(map, from.id, b)) return fail(`${from.unit_label} bukan Unit terakhir line Persiapan ${b.lotNo}: kirim lewat Push atau BSTB.`);
      if (b.jobId || b.partaiId) return fail(`${b.lotNo} masih punya No. Job atau Partai: selesaikan Mixing dulu.`);
      if (b.itemId !== box.item_id) return fail(`Kotak ini ${box.item.item_name}: ${b.lotNo} adalah ${b.itemName}.`);
      const qty = parseQty(p.qty);
      if (!(qty > 0)) return fail("Isi jumlah lebih dari 0.");
      if (!fourDecimals(qty)) return fail("Paling banyak 4 angka desimal.");
      const sum = (taken.get(b.id) ?? 0) + scaled(qty);
      if (sum > scaled(b.qty)) return fail(`${b.lotNo} melebihi saldo (${b.qty} ${b.uomLabel}).`);
      taken.set(b.id, sum);
      if (parts.some((x) => x.bucket.id === b.id)) return fail(`${b.lotNo} dipilih lebih dari sekali di kotak ini.`);
      parts.push({ bucket: b, qty: fromUnits(scaled(qty)) });
    });
    // PPIC's quantity, neither less nor more.
    const gap = scaled(box.base_qty.toNumber()) - parts.reduce((a, p) => a + scaled(p.qty), 0);
    if (gap && Object.keys(errors).length === bad) errors[`boxes.${i}`] = `Kotak ${box.box_no} ${gap > 0 ? "kurang" : "lebih"} ${String(fromUnits(Math.abs(gap))).replace(".", ",")} ${box.item.base_uom.uom_label}: harus pas.`;
    return { box, parts };
  });
  if (!Object.keys(errors).length && new Set(rows.flatMap((r) => r.parts.map((p) => p.bucket.lineId))).size > 1) errors._form = "Barang berasal dari line Persiapan yang berbeda: satu partai dari satu line.";
  if (Object.keys(errors).length) return { ok: false as const, errors };
  return { ok: true as const, orderId: order.id, from, to, toLineId: dest.lineId, fromLineId: rows[0].parts[0].bucket.lineId!, rows, atOnce: exitBetween(from.workstation_id, to.workstation_id) === "Push", date: asDate(input.transfer_date), note: text(input.note) };
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "prd_line_transfer", row_id: id, action, event, by } });
}

/** Moves what waits Dalam Perjalanan into the Persiapan of the Unit it was sent to. */
async function arrive(tx: Prisma.TransactionClient, id: number, date: Date, actorId: number) {
  const t = await tx.prdLineTransfer.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { line_no: "asc" } } } });
  const source = { docTypeId: await docTypeId(tx, "prd_line_transfer"), docId: id, no: t.transfer_no };
  for (const l of t.lines) {
    const moved = await transferBucket(tx, { bucketId: l.transit_bucket_id, baseQty: l.base_qty, toUnitId: t.to_unit_id, fromStage: "InTransit", date, source, actorId });
    await tx.prdLineTransferLine.update({ where: { id: l.id }, data: { to_bucket_id: moved.toBucketId } });
  }
}

/** Kirim: the partai, and each line's No. Stok and No. Job, are born and leave the Unit. */
export async function sendLineTransfer(input: LineTransferInput, actorId: number): Promise<LineTransferResult> {
  const first = await check(prisma, input);
  if (!first.ok) return first;
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, input.transfer_date);
      // Held against a second Kirim and against PPIC closing it, which take the same row.
      await tx.$executeRaw`SELECT id FROM prd_spread_order WHERE id = ${Number(input.spread_order_id)} FOR UPDATE`;
      const c = await check(tx, input);
      if (!c.ok) throw new Refused(c.errors);
      const series = unitSeries("TRL", c.from.unit_label, c.date);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
      const last = await tx.prdLineTransfer.findFirst({ where: { transfer_no: { startsWith: series } }, orderBy: { transfer_no: "desc" }, select: { transfer_no: true } });
      const no = nextDailyNumber(series, last?.transfer_no ?? null);
      const status: TransferStatus = c.atOnce ? "Received" : "InTransit";
      const header = await tx.prdLineTransfer.create({
        data: {
          transfer_no: no,
          spread_order_id: c.orderId,
          transfer_date: c.date,
          from_unit_id: c.from.id,
          to_unit_id: c.to.id,
          from_line_id: c.fromLineId,
          to_line_id: c.toLineId,
          status,
          received_at: c.atOnce ? c.date : null,
          received_by: c.atOnce ? actorId : null,
          note: c.note,
          created_by: actorId,
        },
      });
      const source = { docTypeId: await docTypeId(tx, "prd_line_transfer"), docId: header.id, no };
      const common = { date: c.date, source, actorId };
      const partai = await formPartai(tx, { unitLabel: c.from.unit_label, lineId: c.toLineId, ...common });
      await tx.prdLineTransfer.update({ where: { id: header.id }, data: { partai_id: partai.id } });

      for (const r of c.rows) {
        const itemId = r.box.item_id;
        const taken = [];
        for (const p of r.parts) {
          const t = await consumeBucket(tx, { bucketId: p.bucket.id, baseQty: p.qty, fromStandBy: true, ...common });
          taken.push({ bucketId: p.bucket.id, lotId: t.lotId, qty: p.qty, value: t.value });
        }
        const qty = fromUnits(taken.reduce((a, t) => a + scaled(t.qty), 0));
        const value = taken.reduce((a, t) => a + t.value, 0);
        const made = await registerMergedStock(tx, { unitLabel: c.from.unit_label, parentLotIds: taken.map((t) => t.lotId), itemId, ...common });
        const job = await issueJob(tx, { unitId: c.from.id, lotId: made.id, partaiId: partai.id, ...common });
        const placed = await produceIntoBucket(tx, { lotId: made.id, itemId, unitId: c.from.id, lineId: c.toLineId, afterStepId: null, transit: source, partaiId: partai.id, jobId: job.id, baseQty: qty, value, ...common });
        for (const t of taken) await linkTracking(tx, { fromBucketId: t.bucketId, fromLotId: t.lotId, toLotId: made.id, qty: t.qty, value: t.value, source });
        await tx.prdLineTransferLine.create({
          data: {
            line_transfer_id: header.id,
            line_no: r.box.box_no,
            spread_box_id: r.box.id,
            item_id: itemId,
            base_qty: qty,
            base_cost_amount: value,
            job_id: job.id,
            tracking_id: made.id,
            tracking_no: made.no,
            transit_bucket_id: placed.bucketId,
            inputs: { create: taken.map((t, i) => ({ seq: i + 1, bucket_id: t.bucketId, tracking_id: t.lotId, base_qty: t.qty, base_cost_amount: t.value })) },
          },
        });
      }
      if (c.atOnce) await arrive(tx, header.id, c.date, actorId);
      await audit(tx, header.id, "TAMBAH", c.atOnce ? "create" : "send", actorId);
      return { ok: true as const, id: header.id, no, status };
    })
  );
}

/** Terima: the first Unit of the Line takes the partai into its Persiapan. */
export async function receiveLineTransfer(id: number, actorId: number): Promise<{ ok: true; no: string } | { ok: false; errors: Record<string, string> }> {
  const today = new Date().toISOString().slice(0, 10);
  return refusable(() =>
    prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, today);
      const date = asDate(today);
      const done = await tx.prdLineTransfer.updateMany({ where: { id, status: "InTransit" }, data: { status: "Received", received_at: date, received_by: actorId, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });
      await arrive(tx, id, date, actorId);
      await audit(tx, id, "UPDATE", "receive", actorId);
      const t = await tx.prdLineTransfer.findUniqueOrThrow({ where: { id }, select: { transfer_no: true } });
      return { ok: true as const, no: t.transfer_no };
    })
  );
}

// -------------------------------------------------------------------- reads

export type LineTransferRow = { id: number; no: string; date: string; status: TransferStatus; fromUnitId: number; toUnitId: number; fromLabel: string; toLabel: string; lineName: string; partaiNo: string; lines: number; qty: number };

const INCLUDE = { spread_order: { include: { spread_plan: { select: { id: true, plan_no: true } } } }, from_unit: true, to_unit: true, to_line: true, partai: true, lines: { orderBy: { line_no: "asc" as const }, include: { job: true, item: { include: { base_uom: true } }, inputs: { orderBy: { seq: "asc" as const } } } } };
type Row = Prisma.PrdLineTransferGetPayload<{ include: typeof INCLUDE }>;

const rowOf = (t: Row): LineTransferRow => ({
  id: t.id,
  no: t.transfer_no,
  date: isoDay(t.transfer_date),
  status: t.status,
  fromUnitId: t.from_unit_id,
  toUnitId: t.to_unit_id,
  fromLabel: t.from_unit.unit_label,
  toLabel: t.to_unit.unit_label,
  lineName: t.to_line.line_name,
  partaiNo: t.partai?.partai_no ?? "",
  lines: t.lines.length,
  qty: t.lines.reduce((a, l) => a + l.base_qty.toNumber(), 0),
});

/** `units`: the actor's Units, or null for all; a document shows to both ends (P260). `status`: only those, e.g. waiting for Terima. */
export async function listLineTransfers(units: number[] | null = null, status?: TransferStatus): Promise<LineTransferRow[]> {
  const rows = await prisma.prdLineTransfer.findMany({
    where: { ...(units ? { OR: [{ from_unit_id: { in: units } }, { to_unit_id: { in: units } }] } : {}), ...(status ? { status } : {}) },
    orderBy: [{ transfer_date: "desc" }, { id: "desc" }],
    include: INCLUDE,
  });
  return rows.map(rowOf);
}

export type LineTransferView = LineTransferRow & {
  /** PPIC's order it filled; null on a document made before orders existed. */
  order: { planId: number; planNo: string; date: string } | null;
  receivedAt: string | null;
  note: string | null;
  items: { lineNo: number; jobNo: string; lotNo: string; itemLabel: string; itemName: string; qty: number; uomLabel: string; from: { lotNo: string; qty: number }[] }[];
};

export async function getLineTransfer(id: number): Promise<LineTransferView | null> {
  const t = await prisma.prdLineTransfer.findUnique({ where: { id }, include: INCLUDE });
  if (!t) return null;
  const lots = await trackingsByIds(t.lines.flatMap((l) => l.inputs.map((i) => i.tracking_id)));
  return {
    ...rowOf(t),
    order: t.spread_order ? { planId: t.spread_order.spread_plan.id, planNo: t.spread_order.spread_plan.plan_no, date: isoDay(t.spread_order.order_date) } : null,
    receivedAt: t.received_at ? isoDay(t.received_at) : null,
    note: t.note,
    items: t.lines.map((l) => ({
      lineNo: l.line_no,
      jobNo: l.job.job_no,
      lotNo: l.tracking_no,
      itemLabel: l.item.item_label,
      itemName: l.item.item_name,
      qty: l.base_qty.toNumber(),
      uomLabel: l.item.base_uom.uom_label,
      from: l.inputs.map((i) => ({ lotNo: lots.get(i.tracking_id)?.no ?? "", qty: i.base_qty.toNumber() })),
    })),
  };
}

export async function lineTransferNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdLineTransfer.findMany({ where: { id: { in: ids } }, select: { id: true, transfer_no: true } });
  return new Map(rows.map((r) => [r.id, r.transfer_no]));
}

/** The Unit each document goes to, for the reports. */
export async function lineTransferDestinations(ids: number[]): Promise<Map<number, number>> {
  const rows = await prisma.prdLineTransfer.findMany({ where: { id: { in: ids } }, select: { id: true, to_unit_id: true } });
  return new Map(rows.map((t) => [t.id, t.to_unit_id]));
}

export async function lineTransferToUnit(id: number): Promise<number | null> {
  return (await prisma.prdLineTransfer.findUnique({ where: { id }, select: { to_unit_id: true } }))?.to_unit_id ?? null;
}

/** The Units a Transfer Line leaves from: the last of each Persiapan Line's active routing. */
export async function lineTransferUnits(): Promise<{ id: number; label: string; name: string }[]> {
  const ids = (await routeMap()).routings.flatMap((r) => (r.active && r.start ? [r.steps.at(-1)?.unitId ?? 0] : []));
  const rows = await prisma.connectRefUnit.findMany({ where: { id: { in: ids }, status: "Active" }, orderBy: { unit_label: "asc" }, select: { id: true, unit_label: true, unit_name: true } });
  return rows.map((u) => ({ id: u.id, label: u.unit_label, name: u.unit_name }));
}

/** The goods in Stand By a Transfer Line may take from a Unit: loose, not BJL, at the end of a Persiapan Line. */
export async function lineTransferBuckets(unitId: number): Promise<BucketView[]> {
  const [buckets, map] = await Promise.all([availableBuckets({ unitIds: [unitId], stage: "StandBy" }), routeMap()]);
  return buckets.filter((b) => !b.auxiliary && !b.isBjl && !b.jobId && !b.partaiId && b.qty > 0 && endsStartLine(map, unitId, b));
}

export type SpreadOrderWaiting = {
  id: number;
  planNo: string;
  date: string;
  unit: { id: number; label: string; name: string };
  line: { label: string; name: string };
  /** The first Unit of the Line; null when it has no active routing now. */
  toUnitLabel: string | null;
  /** Inside one Workstation the goods land at once. */
  atOnce: boolean;
  boxes: { id: number; no: number; itemId: number; itemLabel: string; itemName: string; uomLabel: string; qty: number }[];
  /** What stock lacks for it after the earlier orders; empty when it can be sent. */
  short: BoxQty[];
};

/** The orders waiting for a Transfer Line, earliest first. `units`: the actor's Units, or null for all (P260). */
export async function waitingOrders(units: number[] | null = null, id?: number): Promise<SpreadOrderWaiting[]> {
  const rows = await prisma.prdSpreadOrder.findMany({
    where: { ...(id ? { id } : {}), closed_at: null, line_transfer: { is: null }, spread_plan: { status: "Released", ...(units ? { from_unit_id: { in: units } } : {}) } },
    orderBy: [{ order_date: "asc" }, { id: "asc" }],
    include: { ...orderInclude, to_line: true },
  });
  const from = [...new Set(rows.map((o) => o.spread_plan.from_unit_id))];
  const [map, lacks] = await Promise.all([routeMap(), Promise.all(from.map(orderShortages))]);
  const to = new Map(destinations(map).map((d) => [d.lineId, d]));
  const unitRows = await prisma.connectRefUnit.findMany({ where: { id: { in: [...from, ...[...to.values()].map((d) => d.unitId)] } }, select: { id: true, unit_label: true, unit_name: true, workstation_id: true } });
  const unit = new Map(unitRows.map((u) => [u.id, u]));
  return rows.map((o) => {
    const u = unit.get(o.spread_plan.from_unit_id)!;
    const dest = to.get(o.to_line_id);
    return {
      id: o.id,
      planNo: o.spread_plan.plan_no,
      date: isoDay(o.order_date),
      unit: { id: u.id, label: u.unit_label, name: u.unit_name },
      line: { label: o.to_line.line_label, name: o.to_line.line_name },
      toUnitLabel: dest ? (unit.get(dest.unitId)?.unit_label ?? null) : null,
      atOnce: Boolean(dest) && exitBetween(u.workstation_id, dest!.workstationId) === "Push",
      boxes: o.boxes.map((b) => ({ id: b.id, no: b.box_no, itemId: b.item_id, itemLabel: b.item.item_label, itemName: b.item.item_name, uomLabel: b.item.base_uom.uom_label, qty: b.base_qty.toNumber() })),
      short: lacks[from.indexOf(u.id)].get(o.id) ?? [],
    };
  });
}

export type LineTransferOptions = { order: SpreadOrderWaiting; buckets: BucketView[] };

/** One waiting order and the goods that may fill it: the form. Null when it no longer waits. */
export async function lineTransferOptions(orderId: number): Promise<LineTransferOptions | null> {
  const [order] = orderId > 0 ? await waitingOrders(null, orderId) : [];
  if (!order) return null;
  const items = new Set(order.boxes.map((b) => b.itemId));
  return { order, buckets: (await lineTransferBuckets(order.unit.id)).filter((b) => items.has(b.itemId)) };
}

/** The Transfer Line an order was sent by, if it was. */
export async function lineTransferOfOrder(orderId: number): Promise<number | null> {
  return (await prisma.prdLineTransfer.findUnique({ where: { spread_order_id: orderId }, select: { id: true } }))?.id ?? null;
}
