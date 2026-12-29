import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { DAY, Refused, asDate, docTypeId, fourDecimals, fromUnits, isoDay, nextDailyNumber, parseQty, refusable, text, unitSeries, units as scaled } from "./production-doc";
import { availableBuckets, bucketsByIds, consumeBucket, formPartai, issueJob, linkTracking, produceIntoBucket, registerMergedStock, trackingsByIds, transferBucket, type BucketView } from "./production-ledger";
import { holdProductionPeriod } from "./production-period";
import { endsStartLine, exitBetween, routeMap, type RouteMap } from "./production-route";
import type { TransferStatus } from "./production-transfer-shape";

/**
 * Transfer Line (P433, `docs/produksi/Alur-Line-Produksi-Plan.md` §6): how goods leave a
 * Persiapan Line for a Lanjutan one. At the last Unit of the Persiapan Line goods wait in Stand By
 * without Partai and Job; here they are shared into new wadah. **One line = one jenis = one new
 * No. Stok = one No. Job**, from one or several No. Stok, in part if wanted; quantity and value add
 * up. **One document = one new partai**, on the active routing of the Line it goes to.
 *
 * Made and sent in one step, never a Draft, never cancelled: every number is born at Kirim. Across
 * Workstations the goods are Dalam Perjalanan until the first Unit of that Line presses Terima;
 * inside one they arrive at once. No Unit cost and no journal: the value stays with its jenis.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type LineTransferPart = { bucket_id: number | null; qty: number | string };
export type LineTransferInput = { from_unit_id: number | null; to_line_id: number | null; transfer_date: string; note: string; lines: { parts: LineTransferPart[] }[] };
export type LineTransferResult = { ok: true; id: number; no: string; status: TransferStatus } | { ok: false; errors: Record<string, string> };

/** The Units a Lanjutan Line starts at; a Line without an active routing is not offered. */
const destinations = (map: RouteMap) =>
  map.lines.flatMap((l) => {
    const first = l.start ? undefined : map.routings.find((r) => r.active && r.lineId === l.id)?.steps[0];
    return first ? [{ lineId: l.id, label: l.label, name: l.name, unitId: first.unitId, workstationId: first.workstationId }] : [];
  });

async function check(db: Db, input: LineTransferInput) {
  const errors: Record<string, string> = {};
  const fromId = Number(input.from_unit_id) || null;
  const from = fromId ? await db.connectRefUnit.findUnique({ where: { id: fromId } }) : null;
  if (!from) errors.from_unit_id = "Pilih Unit asal.";
  else if (from.status !== "Active") errors.from_unit_id = `Unit ${from.unit_label} nonaktif.`;
  if (!DAY.test(input.transfer_date)) errors.transfer_date = "Isi tanggal.";
  const map = await routeMap();
  const dest = destinations(map).find((d) => d.lineId === Number(input.to_line_id));
  const to = dest ? await db.connectRefUnit.findUnique({ where: { id: dest.unitId } }) : null;
  if (!dest || !to) errors.to_line_id = "Pilih Line tujuan yang punya routing aktif.";
  else if (to.status !== "Active") errors.to_line_id = `Unit ${to.unit_label}, awal line ${dest.name}, nonaktif.`;

  const raw = Array.isArray(input.lines) ? input.lines : [];
  if (!raw.length) errors._lines = "Tambah minimal satu baris.";
  const buckets = await bucketsByIds(raw.flatMap((l) => (l.parts ?? []).flatMap((p) => (p.bucket_id ? [Number(p.bucket_id)] : []))), db);
  const taken = new Map<number, number>(); // bucket → units taken over all lines
  const rows: { line_no: number; parts: { bucket: BucketView; qty: number }[] }[] = [];
  raw.forEach((l, i) => {
    const parts: { bucket: BucketView; qty: number }[] = [];
    (l.parts ?? []).forEach((p, k) => {
      const fail = (m: string) => void (errors[`lines.${i}.parts.${k}`] = m);
      const b = buckets.get(Number(p.bucket_id));
      if (!b || b.unitId !== from?.id || b.stage !== "StandBy" || b.auxiliary || !(b.qty > 0)) return fail("Barang ini tidak lagi di Stand By unit ini.");
      if (b.isBjl) return fail(`${b.lotNo} BJL: hanya keluar ke gudang lewat BSTB Pengeluaran.`);
      if (!endsStartLine(map, from.id, b)) return fail(`${from.unit_label} bukan Unit terakhir line Persiapan ${b.lotNo}: kirim lewat Push atau BSTB.`);
      if (b.jobId || b.partaiId) return fail(`${b.lotNo} masih punya No. Job atau Partai: selesaikan Mixing dulu.`);
      const qty = parseQty(p.qty);
      if (!(qty > 0)) return fail("Isi jumlah lebih dari 0.");
      if (!fourDecimals(qty)) return fail("Paling banyak 4 angka desimal.");
      const sum = (taken.get(b.id) ?? 0) + scaled(qty);
      if (sum > scaled(b.qty)) return fail(`${b.lotNo} melebihi saldo (${b.qty} ${b.uomLabel}).`);
      taken.set(b.id, sum);
      if (parts.some((x) => x.bucket.id === b.id)) return fail(`${b.lotNo} dipilih lebih dari sekali di baris ini.`);
      if (parts.length && parts[0].bucket.itemId !== b.itemId) return fail(`Satu baris satu jenis: ${b.lotNo} adalah ${b.itemName}, bukan ${parts[0].bucket.itemName}.`);
      parts.push({ bucket: b, qty: fromUnits(scaled(qty)) });
    });
    if (!(l.parts ?? []).length) errors[`lines.${i}.parts`] = "Buka baris ini dan pilih No. Stok yang diambil.";
    else if (parts.length) rows.push({ line_no: rows.length + 1, parts });
  });
  if (!errors._lines && new Set(rows.flatMap((r) => r.parts.map((p) => p.bucket.lineId))).size > 1) errors._lines = "Barang berasal dari line Persiapan yang berbeda: kirim dalam dokumen terpisah.";
  if (!from || !to || !dest || Object.keys(errors).length) return { ok: false as const, errors };
  return { ok: true as const, from, to, toLineId: dest.lineId, fromLineId: rows[0].parts[0].bucket.lineId!, rows, atOnce: exitBetween(from.workstation_id, to.workstation_id) === "Push", date: asDate(input.transfer_date), note: text(input.note) };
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
        const itemId = r.parts[0].bucket.itemId;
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
            line_no: r.line_no,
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

const INCLUDE = { from_unit: true, to_unit: true, to_line: true, partai: true, lines: { orderBy: { line_no: "asc" as const }, include: { job: true, item: { include: { base_uom: true } }, inputs: { orderBy: { seq: "asc" as const } } } } };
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

export type LineTransferOptions = {
  unit: { id: number; label: string; name: string };
  buckets: BucketView[];
  lines: { id: number; label: string; name: string; toUnitLabel: string; atOnce: boolean }[];
};

/** What waits at a Unit for a Transfer Line, and the Lines it may go to: the form. */
export async function lineTransferOptions(unitId: number): Promise<LineTransferOptions | null> {
  const unit = await prisma.connectRefUnit.findUnique({ where: { id: unitId }, select: { id: true, unit_label: true, unit_name: true, workstation_id: true } });
  if (!unit) return null;
  const [buckets, map] = await Promise.all([availableBuckets({ unitIds: [unitId], stage: "StandBy" }), routeMap()]);
  const to = destinations(map);
  const labels = new Map((await prisma.connectRefUnit.findMany({ where: { id: { in: to.map((d) => d.unitId) } }, select: { id: true, unit_label: true } })).map((u) => [u.id, u.unit_label]));
  return {
    unit: { id: unit.id, label: unit.unit_label, name: unit.unit_name },
    buckets: buckets.filter((b) => !b.auxiliary && !b.isBjl && !b.jobId && !b.partaiId && b.qty > 0 && endsStartLine(map, unitId, b)),
    lines: to.map((d) => ({ id: d.lineId, label: d.label, name: d.name, toUnitLabel: labels.get(d.unitId) ?? "", atOnce: exitBetween(unit.workstation_id, d.workstationId) === "Push" })),
  };
}
