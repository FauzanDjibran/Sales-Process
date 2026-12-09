import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { holdProductionPeriod } from "./production-period";
import { DAY, Refused, asDate, docTypeId, fourDecimals, fromUnits, isoDay, postToErp, nextDailyNumber, parseQty, refusable, text, unitSeries, units as scaled, type ValueMove } from "./production-doc";
import type { PrdJobOrderStatus } from "@/generated/prisma/client";
import {
  availableBuckets,
  bucketsByIds,
  consumeBucket,
  gramsOf,
  issueJob,
  linkTracking,
  moveWork,
  lockRateVersion,
  produceIntoBucket,
  recordTrackingInfo,
  registerDerivedStock,
  trackingsByIds,
  unitStepsOf,
  chargeUnit,
  type BucketView,
  type CostCharge,
} from "./production-ledger";
import { shareModal } from "./production-execution";

/**
 * Job Order (P283, T7; Pola Kerja since P374, P376): at a Unit's Job Order process
 * (Moulding, after Mixing), each line takes Mixing results of one partai — in part,
 * from several Mixings if wanted — and one target jenis, and becomes **one new No.
 * Stok** `<largest input>-<n>` with **its own No. Job** and Job Order number
 * `JO_<job no>`, worked by **one karyawan** (MX2). *Mulai Job Order* makes them all
 * at once and leaves each output **Sedang Dikerjakan** in the process; **each line is
 * finished on its own**: Selesai moves its output on to QC Check or Stand By with gram,
 * value and No. Stok unchanged (MX3), no journal. The document only controls its lines
 * and its status follows theirs. No Draft and no Batal (MX4): wrong goods go back by QC
 * Balik. Gram is unchanged; the Unit rate is charged only when Job Order is the Unit's
 * first process (P370), which at Moulding it is not. A journal only moves value between
 * WIP accounts when they differ. One partai.
 */

type Db = Prisma.TransactionClient | typeof prisma;
const GRAM = "GR";

export type JobOrderPart = { bucket_id: number | null; qty: number | string };
export type JobOrderLineInput = { target_item_id: number | null; employee_id: number | null; parts: JobOrderPart[] };
export type JobOrderInput = { unit_id: number | null; job_order_date: string; note: string; lines: JobOrderLineInput[] };
export type JobOrderResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };

async function check(db: Db, input: JobOrderInput) {
  const errors: Record<string, string> = {};
  const unitId = Number(input.unit_id) || null;
  const unit = unitId ? await db.connectRefUnit.findUnique({ where: { id: unitId } }) : null;
  const step = unit ? (await unitStepsOf(db, unit.id)).find((s) => s.process === "JobOrder") : undefined;
  if (!unit) errors.unit_id = "Pilih Unit.";
  else if (!step) errors.unit_id = `${unit.unit_label} tidak punya proses Job Order.`;
  // Produksi 1 holds each No. Stok whole: no Job Order before the partai (P347).
  else if ((await db.connectPrdRoutingStep.count({ where: { unit_id: unit.id, routing: { line_id: null } } })) > 0) errors.unit_id = `${unit.unit_label} ada di segmen sebelum partai: Job Order tidak diizinkan.`;
  if (!DAY.test(input.job_order_date)) errors.job_order_date = "Isi tanggal.";

  const raw = Array.isArray(input.lines) ? input.lines : [];
  if (!raw.length) errors._lines = "Buat minimal satu Job.";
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
  const employees = new Map(
    (await db.mEmployee.findMany({ where: { id: { in: raw.flatMap((l) => (l.employee_id ? [Number(l.employee_id)] : [])) } }, select: { id: true, status: true, employee_name: true } })).map((e) => [e.id, e])
  );
  // An output being worked is not an input of another line.
  const running = await runningBucketIds(db, [...buckets.keys()]);
  const takenOf = new Map<number, number>();
  const lines: { line_no: number; targetId: number; employeeId: number; parts: { bucket: BucketView; qty: number }[] }[] = [];
  raw.forEach((l, i) => {
    const key = (f: string) => `lines.${i}.${f}`;
    const t = targets.get(Number(l.target_item_id));
    if (!t) errors[key("target_item_id")] = "Pilih jenis.";
    else if (t.status !== "Active" || t.item_type !== "Barang") errors[key("target_item_id")] = `${t.item_label} tidak aktif.`;
    else if (t.base_uom.uom_label !== GRAM) errors[key("target_item_id")] = `${t.item_label} tidak bersatuan gram.`;
    const emp = employees.get(Number(l.employee_id));
    if (!emp) errors[key("employee_id")] = "Pilih karyawan.";
    else if (emp.status !== "Active") errors[key("employee_id")] = `${emp.employee_name} nonaktif.`;
    const parts: { bucket: BucketView; qty: number }[] = [];
    for (const [k, p] of (Array.isArray(l.parts) ? l.parts : []).entries()) {
      const b = buckets.get(Number(p.bucket_id));
      if (!b || b.unitId !== unit?.id || b.stage !== "Working" || b.stepId !== step?.id || b.auxiliary || !(b.qty > 0) || running.has(b.id)) {
        errors[`lines.${i}.parts.${k}`] = "Barang ini tidak lagi di Proses Job Order unit ini.";
        continue;
      }
      const qty = parseQty(p.qty);
      if (!(qty > 0) || !fourDecimals(qty)) {
        errors[`lines.${i}.parts.${k}`] = "Isi gram lebih dari 0, paling banyak 4 desimal.";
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
    if (!parts.length && !errors[key("target_item_id")]) errors[key("target_item_id")] = "Pilih No. Stok yang dicampur.";
    if (t && emp && parts.length) lines.push({ line_no: lines.length + 1, targetId: t.id, employeeId: emp.id, parts });
  });
  if (!unit || !step || Object.keys(errors).length) return { ok: false as const, errors };
  const all = lines.flatMap((l) => l.parts);
  if (new Set(all.map((p) => p.bucket.partaiId)).size > 1) return { ok: false as const, errors: { _lines: "Satu dokumen hanya untuk satu partai." } };
  return { ok: true as const, unit, step, lines, partaiId: all[0].bucket.partaiId, date: asDate(input.job_order_date), note: text(input.note) };
}

async function nextNo(tx: Prisma.TransactionClient, series: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
  const row = await tx.prdJobOrder.findFirst({ where: { job_order_doc_no: { startsWith: series } }, orderBy: { job_order_doc_no: "desc" }, select: { job_order_doc_no: true } });
  return nextDailyNumber(series, row?.job_order_doc_no ?? null);
}

/** The buckets of these that an open Job Order line works: its output, Sedang Dikerjakan. */
async function runningBucketIds(db: Db, bucketIds: number[]): Promise<Set<number>> {
  if (!bucketIds.length) return new Set();
  return new Set((await db.prdJobOrderLine.findMany({ where: { to_bucket_id: { in: bucketIds }, status: "Running" }, select: { to_bucket_id: true } })).map((l) => l.to_bucket_id));
}

/** Mulai Job Order: each line takes its parts and makes its No. Stok and Job, which stay Sedang Dikerjakan in the process. */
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
          const grams = (await gramsOf(tx, { lotId: t.lotId, itemId: t.itemId, qty: p.qty })).toNumber();
          const locked = await lockRateVersion(tx, { lotId: t.lotId, partaiId: t.partaiId, actorId });
          // Charges only when Job Order is the Unit's first process (P370).
          const cost = await chargeUnit(tx, { unitId: c.unit.id, stepId: c.step.id, rateVersionId: locked.rateVersionId, lotId: t.lotId, partaiId: t.partaiId, grams, isRework: t.qcCheckId != null, date: c.date });
          costs.push(cost.charge);
          moves.push({ itemId: t.itemId, amount: -t.value });
          taken.push({ bucketId: p.bucket.id, lotId: t.lotId, qty: p.qty, grams, value: t.value, cost: cost.amount, ...locked });
        }
        // The new No. Stok is numbered from the input that gave the most gram (T7).
        const parent = taken.reduce((a, b) => (b.grams > a.grams ? b : a));
        const grams = taken.reduce((a, t) => a + t.grams, 0);
        // The whole input of the line is one pool, its one output the mix (P370).
        const target = await tx.connectMItem.findUniqueOrThrow({ where: { id: l.targetId }, select: { is_bjl: true } });
        const share = shareModal(taken.reduce((a, t) => a + t.value + t.cost, 0), [{ grams, isBjl: target.is_bjl }]);
        const value = share.values[0];
        scrap += share.scrap;
        const made = await registerDerivedStock(tx, { parentLotId: parent.lotId, itemId: l.targetId, ...common });
        await recordTrackingInfo(tx, { lotId: made.id, grams, form: "Bulk", rateVersionId: parent.rateVersionId, routingId: parent.routingId, actorId });
        const job = await issueJob(tx, { unitId: c.unit.id, lotId: made.id, partaiId: c.partaiId, ...common });
        const placed = await produceIntoBucket(tx, { lotId: made.id, itemId: l.targetId, unitId: c.unit.id, afterStepId: c.step.id, stay: true, partaiId: c.partaiId, jobId: job.id, baseQty: grams, value, ...common });
        for (const t of taken) await linkTracking(tx, { fromBucketId: t.bucketId, fromLotId: t.lotId, toLotId: made.id, qty: t.qty, value: t.value, source });
        moves.push({ itemId: l.targetId, amount: value });
        await tx.prdJobOrderLine.create({
          data: {
            job_order_id: header.id,
            line_no: l.line_no,
            target_item_id: l.targetId,
            job_order_no: `JO_${job.no}`,
            grams,
            base_cost_amount: value,
            job_id: job.id,
            tracking_id: made.id,
            tracking_no: made.no,
            to_bucket_id: placed.bucketId,
            employee_id: l.employeeId,
            inputs: { create: taken.map((t) => ({ bucket_id: t.bucketId, tracking_id: t.lotId, base_qty: t.qty, grams: t.grams, base_cost_amount: t.value })) },
          },
        });
      }

      await postToErp(tx, { source, docTable: "prd_job_order", date: c.date, description: `${no} · Job Order ${c.unit.unit_label}`, moves, costs, scrap, actorId });
      await tx.auditLog.create({ data: { entity_key: "prd_job_order", row_id: header.id, action: "TAMBAH", event: "post", by: actorId } });
      return { ok: true as const, id: header.id, no };
    })
  );
}

export type FinishResult = { ok: true; lines: number } | { ok: false; errors: Record<string, string> };

/**
 * Selesai of Job Order lines, named by the bucket each works (the Workspace's ticked
 * rows, or one line from its document). Each moves on alone (MX2): no other line of
 * its document is touched. Gram, value and No. Stok stay (MX3), so no journal.
 */
export async function finishJobOrderLines(bucketIds: number[], date: string, actorId: number, units: number[] | null = null): Promise<FinishResult> {
  if (!bucketIds.length) return { ok: false, errors: { _form: "Pilih Job yang Sedang Dikerjakan." } };
  if (!DAY.test(date)) return { ok: false, errors: { _form: "Isi tanggal." } };
  return refusable(async () =>
    prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, date);
      const lines = await tx.prdJobOrderLine.findMany({ where: { to_bucket_id: { in: bucketIds }, status: "Running" }, include: { job_order: { select: { id: true, job_order_doc_no: true, job_order_date: true, unit_id: true } } } });
      if (lines.length !== new Set(bucketIds).size) throw new Refused({ _form: "Sebagian Job tidak lagi Sedang Dikerjakan. Muat ulang." });
      if (units && lines.some((l) => !units.includes(l.job_order.unit_id))) throw new Refused({ _form: "Unit ini bukan Unit Anda." });
      const on = asDate(date);
      const now = new Date();
      const docTypeIdOf = await docTypeId(tx, "prd_job_order");
      for (const l of lines) {
        if (date < isoDay(l.job_order.job_order_date)) throw new Refused({ _form: `Tanggal tidak boleh sebelum Mulai ${l.job_order.job_order_doc_no}.` });
        const source = { docTypeId: docTypeIdOf, docId: l.job_order.id, no: l.job_order.job_order_doc_no };
        // Selesai moves the line's output whole; anything else in its bucket would not be this line's.
        const moved = await moveWork(tx, { bucketId: l.to_bucket_id, move: "finish", date: on, source, actorId });
        if (Math.abs(moved.qty - l.grams.toNumber()) > 1e-6) throw new Refused({ _form: `${l.job_order_no} berubah sejak dimulai. Muat ulang.` });
        await tx.prdJobOrderLine.update({ where: { id: l.id }, data: { status: "Finished", finished_at: now, finished_by: actorId, to_bucket_id: moved.toBucketId } });
      }
      for (const id of new Set(lines.map((l) => l.job_order_id))) {
        const open = await tx.prdJobOrderLine.count({ where: { job_order_id: id, status: "Running" } });
        if (!open) await tx.prdJobOrder.update({ where: { id }, data: { status: "Finished" } });
        await tx.auditLog.create({ data: { entity_key: "prd_job_order", row_id: id, action: "UPDATE", event: open ? "finish_line" : "finish", by: actorId } });
      }
      return { ok: true as const, lines: lines.length };
    })
  );
}

/** Who works each Sedang Dikerjakan output and since when: the Workspace's Keterangan. A bucket missing here waits for a Job Order. */
export async function jobOrderRunningByBuckets(bucketIds: number[]): Promise<Map<number, { no: string; jobOrderNo: string; employee: string; since: string }>> {
  if (!bucketIds.length) return new Map();
  const rows = await prisma.prdJobOrderLine.findMany({
    where: { to_bucket_id: { in: bucketIds }, status: "Running" },
    include: { job_order: { select: { job_order_doc_no: true, created_at: true } }, employee: { select: { employee_name: true } } },
  });
  return new Map(rows.map((r) => [r.to_bucket_id, { no: r.job_order.job_order_doc_no, jobOrderNo: r.job_order_no, employee: r.employee.employee_name, since: r.job_order.created_at.toISOString() }]));
}

// -------------------------------------------------------------------- reads

export type JobOrderRow = { id: number; no: string; date: string; status: PrdJobOrderStatus; unitId: number; unitLabel: string; unitName: string; partaiNo: string | null; lines: number; open: number; grams: number };

export async function listJobOrders(units: number[] | null = null): Promise<JobOrderRow[]> {
  const rows = await prisma.prdJobOrder.findMany({
    where: units ? { unit_id: { in: units } } : undefined,
    orderBy: [{ job_order_date: "desc" }, { id: "desc" }],
    include: { unit: true, partai: { select: { partai_no: true } }, lines: { select: { grams: true, status: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.job_order_doc_no,
    date: isoDay(r.job_order_date),
    status: r.status,
    open: r.lines.filter((l) => l.status === "Running").length,
    unitId: r.unit_id,
    unitLabel: r.unit.unit_label,
    unitName: r.unit.unit_name,
    partaiNo: r.partai?.partai_no ?? null,
    lines: r.lines.length,
    grams: r.lines.reduce((a, l) => a + l.grams.toNumber(), 0),
  }));
}

export type JobOrderView = JobOrderRow & {
  note: string | null;
  items: { lineNo: number; bucketId: number; status: PrdJobOrderStatus; finishedAt: string | null; employee: string; jobOrderNo: string; jobNo: string; trackingNo: string; targetLabel: string; targetName: string; grams: number; from: { lotNo: string; grams: number }[] }[];
};

export async function getJobOrder(id: number): Promise<JobOrderView | null> {
  const j = await prisma.prdJobOrder.findUnique({
    where: { id },
    include: { unit: true, partai: { select: { partai_no: true } }, lines: { orderBy: { line_no: "asc" }, include: { job: { select: { job_no: true } }, target: { select: { item_label: true, item_name: true } }, employee: { select: { employee_name: true } }, inputs: true } } },
  });
  if (!j) return null;
  const lots = await trackingsByIds(j.lines.flatMap((l) => l.inputs.map((i) => i.tracking_id)));
  return {
    id: j.id,
    no: j.job_order_doc_no,
    date: isoDay(j.job_order_date),
    status: j.status,
    open: j.lines.filter((l) => l.status === "Running").length,
    unitId: j.unit_id,
    unitLabel: j.unit.unit_label,
    unitName: j.unit.unit_name,
    partaiNo: j.partai?.partai_no ?? null,
    lines: j.lines.length,
    grams: j.lines.reduce((a, l) => a + l.grams.toNumber(), 0),
    note: j.note,
    items: j.lines.map((l) => ({
      lineNo: l.line_no,
      bucketId: l.to_bucket_id,
      status: l.status,
      finishedAt: l.finished_at?.toISOString() ?? null,
      employee: l.employee.employee_name,
      jobOrderNo: l.job_order_no,
      jobNo: l.job.job_no,
      trackingNo: l.tracking_no,
      targetLabel: l.target.item_label,
      targetName: l.target.item_name,
      grams: l.grams.toNumber(),
      from: l.inputs.map((i) => ({ lotNo: lots.get(i.tracking_id)?.no ?? "", grams: i.grams.toNumber() })),
    })),
  };
}

export async function jobOrderNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdJobOrder.findMany({ where: { id: { in: ids } }, select: { id: true, job_order_doc_no: true } });
  return new Map(rows.map((r) => [r.id, r.job_order_doc_no]));
}

export type JobOrderOptions = { unit: { id: number; label: string; name: string }; buckets: BucketView[]; targets: { id: number; label: string; name: string }[]; employees: { id: number; label: string; name: string }[] };

/** What waits at a Unit's Job Order step, and the jenis it may become: the form. */
export async function jobOrderOptions(unitId: number): Promise<JobOrderOptions | null> {
  const unit = await prisma.connectRefUnit.findUnique({ where: { id: unitId }, select: { id: true, unit_label: true, unit_name: true } });
  if (!unit) return null;
  const step = (await unitStepsOf(prisma, unitId)).find((s) => s.process === "JobOrder");
  if (!step) return null;
  const [buckets, targets, employees] = await Promise.all([
    availableBuckets({ unitIds: [unitId], stage: "Working" }),
    prisma.connectMItem.findMany({ where: { status: "Active", item_type: "Barang", track_stock: true, is_bjl: false, base_uom: { uom_label: GRAM } }, orderBy: { item_label: "asc" }, select: { id: true, item_label: true, item_name: true } }),
    prisma.mEmployee.findMany({ where: { status: "Active" }, orderBy: { employee_name: "asc" }, select: { id: true, employee_label: true, employee_name: true } }),
  ]);
  const inProcess = buckets.filter((b) => b.stepId === step.id && !b.auxiliary && b.qty > 0);
  const running = await runningBucketIds(prisma, inProcess.map((b) => b.id));
  return {
    unit: { id: unit.id, label: unit.unit_label, name: unit.unit_name },
    buckets: inProcess.filter((b) => !running.has(b.id)),
    targets: targets.map((t) => ({ id: t.id, label: t.item_label, name: t.item_name })),
    employees: employees.map((e) => ({ id: e.id, label: e.employee_label, name: e.employee_name })),
  };
}
