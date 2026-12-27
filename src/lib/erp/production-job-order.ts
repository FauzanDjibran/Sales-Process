import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { holdProductionPeriod } from "./production-period";
import { DAY, Refused, asDate, docTypeId, fourDecimals, fromUnits, isoDay, postToErp, nextDailyNumber, parseQty, refusable, text, unitSeries, units as scaled, type ValueMove } from "./production-doc";
import {
  availableBuckets,
  bucketsByIds,
  consumeBucket,
  issueJob,
  linkTracking,
  inheritStamp,
  oneLine,
  produceIntoBucket,
  registerDerivedStock,
  trackingsByIds,
  unitStepsOf,
  chargeUnit,
  type BucketView,
  type CostCharge,
} from "./production-ledger";
import { shareModal } from "./production-execution";

/**
 * Job Order (P283, T7; made Mixing → Job Order → Assign by P386): at a Unit's Job Order
 * process (Moulding, after Mixing) the operator lists the target lines — one jenis each —
 * and opens each to pick its inputs from the No. Stok waiting there, in part if wanted,
 * from several Mixings. Each line becomes **one new No. Stok** `<largest input>-<n>` with
 * **its own No. Job** and Job Order number `JO_<job no>`, and goes on to the next process
 * (Assign, where the karyawan is named). Posted in one step, no Draft: Job Order only makes
 * the Jobs. Qty is unchanged; the Unit rate is charged only when Job Order is the Unit's
 * first process (P370). A journal only moves value between WIP accounts when they differ.
 * One partai.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type JobOrderPart = { bucket_id: number | null; qty: number | string };
export type JobOrderLineInput = { target_item_id: number | null; parts: JobOrderPart[] };
export type JobOrderInput = { unit_id: number | null; job_order_date: string; note: string; lines: JobOrderLineInput[] };
export type JobOrderResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };

async function check(db: Db, input: JobOrderInput) {
  const errors: Record<string, string> = {};
  const unitId = Number(input.unit_id) || null;
  const unit = unitId ? await db.connectRefUnit.findUnique({ where: { id: unitId } }) : null;
  const step = unit ? (await unitStepsOf(db, unit.id)).find((s) => s.process === "JobOrder") : undefined;
  if (!unit) errors.unit_id = "Pilih Unit.";
  else if (!step) errors.unit_id = `${unit.unit_label} tidak punya proses Job Order.`;
  if (!DAY.test(input.job_order_date)) errors.job_order_date = "Isi tanggal.";

  const raw = Array.isArray(input.lines) ? input.lines : [];
  if (!raw.length) errors._lines = "Tambah minimal satu baris Job Order.";
  const bucketIds = raw.flatMap((l) => (Array.isArray(l.parts) ? l.parts : []).flatMap((p) => (p.bucket_id ? [Number(p.bucket_id)] : [])));
  const buckets = await bucketsByIds(bucketIds, db);
  const targets = new Map(
    (
      await db.connectMItem.findMany({
        where: { id: { in: raw.flatMap((l) => (l.target_item_id ? [Number(l.target_item_id)] : [])) } },
        select: { id: true, item_type: true, status: true, item_label: true, base_uom: { select: { uom_label: true } } },
      })
    ).map((i) => [i.id, i])
  );
  const takenOf = new Map<number, number>();
  const lines: { line_no: number; targetId: number; parts: { bucket: BucketView; qty: number }[] }[] = [];
  raw.forEach((l, i) => {
    const key = (f: string) => `lines.${i}.${f}`;
    const t = targets.get(Number(l.target_item_id));
    if (!t) errors[key("target_item_id")] = "Pilih jenis.";
    else if (t.status !== "Active" || t.item_type !== "Barang") errors[key("target_item_id")] = `${t.item_label} tidak aktif.`;
    const parts: { bucket: BucketView; qty: number }[] = [];
    for (const [k, p] of (Array.isArray(l.parts) ? l.parts : []).entries()) {
      const b = buckets.get(Number(p.bucket_id));
      if (!b || b.unitId !== unit?.id || b.stage !== "Working" || b.stepId !== step?.id || b.auxiliary || !(b.qty > 0)) {
        errors[`lines.${i}.parts.${k}`] = "Barang ini tidak lagi di Proses Job Order unit ini.";
        continue;
      }
      const qty = parseQty(p.qty);
      if (!(qty > 0) || !fourDecimals(qty)) {
        errors[`lines.${i}.parts.${k}`] = "Isi qty lebih dari 0, paling banyak 4 desimal.";
        continue;
      }
      const sum = (takenOf.get(b.id) ?? 0) + scaled(qty);
      if (sum > scaled(b.qty)) {
        errors[`lines.${i}.parts.${k}`] = `${b.lotNo} melebihi saldo (${b.qty} ${b.uomLabel}).`;
        continue;
      }
      takenOf.set(b.id, sum);
      parts.push({ bucket: b, qty: fromUnits(scaled(qty)) });
    }
    if (!parts.length && !errors[key("target_item_id")]) errors[key("target_item_id")] = "Buka baris ini dan pilih No. Stok yang diambil.";
    if (t && parts.length) lines.push({ line_no: lines.length + 1, targetId: t.id, parts });
  });
  if (!unit || !step || Object.keys(errors).length) return { ok: false as const, errors };
  const all = lines.flatMap((l) => l.parts);
  if (new Set(all.map((p) => p.bucket.partaiId)).size > 1) return { ok: false as const, errors: { _lines: "Satu dokumen hanya untuk satu partai." } };
  // Before the partai each No. Stok is held whole: no Job Order there (P347, P379).
  if (all[0].bucket.partaiId == null) return { ok: false as const, errors: { _lines: "Barang belum berpartai: Job Order hanya sesudah partai lahir." } };
  return { ok: true as const, unit, step, lines, partaiId: all[0].bucket.partaiId, date: asDate(input.job_order_date), note: text(input.note) };
}

async function nextNo(tx: Prisma.TransactionClient, series: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
  const row = await tx.prdJobOrder.findFirst({ where: { job_order_doc_no: { startsWith: series } }, orderBy: { job_order_doc_no: "desc" }, select: { job_order_doc_no: true } });
  return nextDailyNumber(series, row?.job_order_doc_no ?? null);
}

/** Posting: each line takes its parts and makes its No. Stok and Job, which go on to the next process. */
export async function postJobOrder(input: JobOrderInput, actorId: number): Promise<JobOrderResult> {
  const first = await check(prisma, input);
  if (!first.ok) return first;
  return refusable(async () =>
    prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, input.job_order_date);
      const c = await check(tx, input);
      if (!c.ok) throw new Refused(c.errors);
      const no = await nextNo(tx, unitSeries("JOD", c.unit.unit_label, c.date));
      const header = await tx.prdJobOrder.create({ data: { job_order_doc_no: no, job_order_date: c.date, unit_id: c.unit.id, unit_step_id: c.step.id, partai_id: c.partaiId, note: c.note, created_by: actorId } });
      const source = { docTypeId: await docTypeId(tx, "prd_job_order"), docId: header.id, no };
      const common = { date: c.date, source, actorId };
      const moves: ValueMove[] = [];
      const costs: (CostCharge | null)[] = [];
      let scrap = 0;

      for (const l of c.lines) {
        const taken = [];
        for (const p of l.parts) {
          const t = await consumeBucket(tx, { bucketId: p.bucket.id, baseQty: p.qty, ...common });
          // Charges only when Job Order is the Unit's first process (P370).
          const cost = await chargeUnit(tx, { unitId: c.unit.id, stepId: c.step.id, lotId: t.lotId, partaiId: t.partaiId, qty: p.qty, isRework: t.qcCheckId != null, date: c.date });
          costs.push(cost.charge);
          moves.push({ itemId: t.itemId, amount: -t.value });
          taken.push({ bucketId: p.bucket.id, lotId: t.lotId, qty: p.qty, value: t.value, cost: cost.amount });
        }
        // The new No. Stok is numbered from the input that gave the most quantity (T7).
        const parent = taken.reduce((a, b) => (b.qty > a.qty ? b : a));
        const qty = taken.reduce((a, t) => a + t.qty, 0);
        // The whole input of the line is one pool, its one output the mix (P370).
        const target = await tx.connectMItem.findUniqueOrThrow({ where: { id: l.targetId }, select: { is_bjl: true } });
        const share = shareModal(taken.reduce((a, t) => a + t.value + t.cost, 0), [{ qty, isBjl: target.is_bjl }]);
        const value = share.values[0];
        scrap += share.scrap;
        const made = await registerDerivedStock(tx, { parentLotId: parent.lotId, itemId: l.targetId, ...common });
        // The mix is of one Line and carries its parent's stamp (Line-Rate-Plan §3.1).
        await inheritStamp(tx, made.id, await oneLine(tx, [parent.lotId, ...taken.map((t) => t.lotId)]), actorId);
        const job = await issueJob(tx, { unitId: c.unit.id, lotId: made.id, partaiId: c.partaiId, ...common });
        const placed = await produceIntoBucket(tx, { lotId: made.id, itemId: l.targetId, unitId: c.unit.id, afterStepId: c.step.id, partaiId: c.partaiId, jobId: job.id, baseQty: qty, value, ...common });
        for (const t of taken) await linkTracking(tx, { fromBucketId: t.bucketId, fromLotId: t.lotId, toLotId: made.id, qty: t.qty, value: t.value, source });
        moves.push({ itemId: l.targetId, amount: value });
        await tx.prdJobOrderLine.create({
          data: {
            job_order_id: header.id,
            line_no: l.line_no,
            target_item_id: l.targetId,
            job_order_no: `JO_${job.no}`,
            base_qty: qty,
            base_cost_amount: value,
            job_id: job.id,
            tracking_id: made.id,
            tracking_no: made.no,
            to_bucket_id: placed.bucketId,
            inputs: { create: taken.map((t) => ({ bucket_id: t.bucketId, tracking_id: t.lotId, base_qty: t.qty, base_cost_amount: t.value })) },
          },
        });
      }

      await postToErp(tx, { source, docTable: "prd_job_order", date: c.date, description: `${no} · Job Order ${c.unit.unit_label}`, moves, costs, scrap, lineId: c.lines[0].parts[0].bucket.lineId, actorId });
      await tx.auditLog.create({ data: { entity_key: "prd_job_order", row_id: header.id, action: "TAMBAH", event: "post", by: actorId } });
      return { ok: true as const, id: header.id, no };
    })
  );
}

// -------------------------------------------------------------------- reads

export type JobOrderRow = { id: number; no: string; date: string; unitId: number; unitLabel: string; unitName: string; partaiNo: string | null; lines: number; qty: number };

export async function listJobOrders(units: number[] | null = null): Promise<JobOrderRow[]> {
  const rows = await prisma.prdJobOrder.findMany({
    where: units ? { unit_id: { in: units } } : undefined,
    orderBy: [{ job_order_date: "desc" }, { id: "desc" }],
    include: { unit: true, partai: { select: { partai_no: true } }, lines: { select: { base_qty: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.job_order_doc_no,
    date: isoDay(r.job_order_date),
    unitId: r.unit_id,
    unitLabel: r.unit.unit_label,
    unitName: r.unit.unit_name,
    partaiNo: r.partai?.partai_no ?? null,
    lines: r.lines.length,
    qty: r.lines.reduce((a, l) => a + l.base_qty.toNumber(), 0),
  }));
}

export type JobOrderView = JobOrderRow & {
  note: string | null;
  items: { lineNo: number; bucketId: number; jobOrderNo: string; jobNo: string; trackingNo: string; targetLabel: string; targetName: string; qty: number; from: { lotNo: string; qty: number }[] }[];
};

export async function getJobOrder(id: number): Promise<JobOrderView | null> {
  const j = await prisma.prdJobOrder.findUnique({
    where: { id },
    include: { unit: true, partai: { select: { partai_no: true } }, lines: { orderBy: { line_no: "asc" }, include: { job: { select: { job_no: true } }, target: { select: { item_label: true, item_name: true } }, inputs: true } } },
  });
  if (!j) return null;
  const lots = await trackingsByIds(j.lines.flatMap((l) => l.inputs.map((i) => i.tracking_id)));
  return {
    id: j.id,
    no: j.job_order_doc_no,
    date: isoDay(j.job_order_date),
    unitId: j.unit_id,
    unitLabel: j.unit.unit_label,
    unitName: j.unit.unit_name,
    partaiNo: j.partai?.partai_no ?? null,
    lines: j.lines.length,
    qty: j.lines.reduce((a, l) => a + l.base_qty.toNumber(), 0),
    note: j.note,
    items: j.lines.map((l) => ({
      lineNo: l.line_no,
      bucketId: l.to_bucket_id,
      jobOrderNo: l.job_order_no,
      jobNo: l.job.job_no,
      trackingNo: l.tracking_no,
      targetLabel: l.target.item_label,
      targetName: l.target.item_name,
      qty: l.base_qty.toNumber(),
      from: l.inputs.map((i) => ({ lotNo: lots.get(i.tracking_id)?.no ?? "", qty: i.base_qty.toNumber() })),
    })),
  };
}

export async function jobOrderNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdJobOrder.findMany({ where: { id: { in: ids } }, select: { id: true, job_order_doc_no: true } });
  return new Map(rows.map((r) => [r.id, r.job_order_doc_no]));
}

export type JobOrderOptions = { unit: { id: number; label: string; name: string }; buckets: BucketView[]; targets: { id: number; label: string; name: string }[] };

/** What waits at a Unit's Job Order process, and the jenis it may become: the form. */
export async function jobOrderOptions(unitId: number): Promise<JobOrderOptions | null> {
  const unit = await prisma.connectRefUnit.findUnique({ where: { id: unitId }, select: { id: true, unit_label: true, unit_name: true } });
  if (!unit) return null;
  const step = (await unitStepsOf(prisma, unitId)).find((s) => s.process === "JobOrder");
  if (!step) return null;
  const [buckets, targets] = await Promise.all([
    availableBuckets({ unitIds: [unitId], stage: "Working" }),
    prisma.connectMItem.findMany({ where: { status: "Active", item_type: "Barang", track_stock: true, is_bjl: false }, orderBy: { item_label: "asc" }, select: { id: true, item_label: true, item_name: true } }),
  ]);
  const inProcess = buckets.filter((b) => b.stepId === step.id && !b.auxiliary && b.qty > 0);
  return {
    unit: { id: unit.id, label: unit.unit_label, name: unit.unit_name },
    buckets: inProcess,
    targets: targets.map((t) => ({ id: t.id, label: t.item_label, name: t.item_name })),
  };
}
