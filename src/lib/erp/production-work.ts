import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { holdProductionPeriod } from "./production-period";
import { DAY, Refused, asDate, docTypeId, isoDay, postToErp, nextDailyNumber, refusable, text, unitSeries, type ValueMove } from "./production-doc";
import { type CostCharge, availableBuckets, bucketsByIds, gramsOf, lockRateVersion, moveWork, chargeUnit, trackingsByIds, unitStepsOf, type BucketView } from "./production-ledger";
import { sharePassThrough } from "./production-execution";

/**
 * Pengerjaan (P282, T13): the process of a Unit worked over time, as Cleaning is.
 * Pengerjaan is always a Unit's first process, so **Mulai** takes Jobs whole from
 * the Unit's Persiapan into the process, each with one karyawan
 * (Workspace-Alur-Proses-Plan). **Selesai** moves a line on to what follows — the
 * next process, QC Check or Stand By — and, when Pengerjaan is the Unit's last
 * process, charges the input gram × the Unit rate (P281) with a journal
 * Dr WIP / Cr Biaya Produksi Dibebankan. Started goods go back to Persiapan only
 * through a QC Balik. Gram never changes. No Draft: Mulai makes the document.
 */

type Db = Prisma.TransactionClient | typeof prisma;

import type { WorkStatus } from "./production-work-shape";
export { WORK_STATUS_TEXT, type WorkStatus } from "./production-work-shape";

export type WorkLineInput = { bucket_id: number | null; employee_id: number | null };
export type WorkInput = { unit_id: number | null; work_date: string; note: string; lines: WorkLineInput[] };
export type WorkResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };
type CloseResult = { ok: true; lines: number; cost: number } | { ok: false; errors: Record<string, string> };

async function check(db: Db, input: WorkInput) {
  const errors: Record<string, string> = {};
  const unitId = Number(input.unit_id) || null;
  const unit = unitId ? await db.connectRefUnit.findUnique({ where: { id: unitId } }) : null;
  const step = unit ? (await unitStepsOf(db, unit.id)).find((s) => s.process === "Work") : undefined;
  if (!unit) errors.unit_id = "Pilih Unit.";
  else if (!step) errors.unit_id = `${unit.unit_label} tidak punya proses Pengerjaan.`;
  else if ((await unitStepsOf(db, unit.id))[0].id !== step.id) errors.unit_id = `${unit.unit_label}: Pengerjaan harus proses pertama Unit.`;
  if (!DAY.test(input.work_date)) errors.work_date = "Isi tanggal.";

  const raw = Array.isArray(input.lines) ? input.lines : [];
  if (!raw.length) errors._lines = "Pilih Job yang dikerjakan.";
  const buckets = await bucketsByIds(raw.flatMap((l) => (l.bucket_id ? [Number(l.bucket_id)] : [])), db);
  const employees = new Map(
    (await db.mEmployee.findMany({ where: { id: { in: raw.flatMap((l) => (l.employee_id ? [Number(l.employee_id)] : [])) } }, select: { id: true, status: true } })).map((e) => [e.id, e])
  );
  const rows: { line_no: number; bucket: BucketView; employeeId: number }[] = [];
  const seen = new Set<number>();
  const workerOfJob = new Map<number, number>();
  raw.forEach((l, i) => {
    const key = (f: string) => `lines.${i}.${f}`;
    const b = buckets.get(Number(l.bucket_id));
    if (!b || b.unitId !== unit?.id || b.stage !== "Preparation" || b.auxiliary || !(b.qty > 0)) {
      errors[key("bucket_id")] = "Barang ini tidak lagi di Persiapan unit ini.";
      return;
    }
    if (seen.has(b.id)) {
      errors[key("bucket_id")] = `No. Stok ${b.lotNo} dipilih lebih dari sekali.`;
      return;
    }
    seen.add(b.id);
    const emp = employees.get(Number(l.employee_id));
    if (!emp) errors[key("employee_id")] = "Pilih karyawan.";
    else if (emp.status !== "Active") errors[key("employee_id")] = "Karyawan nonaktif.";
    else if (b.jobId && workerOfJob.has(b.jobId) && workerOfJob.get(b.jobId) !== emp.id) errors[key("employee_id")] = `No. Job ${b.jobNo} dikerjakan satu karyawan.`;
    else {
      if (b.jobId) workerOfJob.set(b.jobId, emp.id);
      rows.push({ line_no: rows.length + 1, bucket: b, employeeId: emp.id });
    }
  });
  if (!unit || !step || Object.keys(errors).length) return { ok: false as const, errors };

  // A Job goes in whole: every No. Stok of it waiting at this step (W96).
  const jobIds = [...new Set(rows.flatMap((r) => (r.bucket.jobId ? [r.bucket.jobId] : [])))];
  if (jobIds.length) {
    const held = (await availableBuckets({ unitIds: [unit.id], stage: "Preparation" }, db)).filter((b) => b.jobId && jobIds.includes(b.jobId) && !b.auxiliary && b.qty > 0);
    const short = held.find((b) => !rows.some((r) => r.bucket.id === b.id));
    if (short) errors._lines = `No. Job ${short.jobNo} dikerjakan utuh: ${short.lotNo} belum ikut.`;
  }
  if (!errors._lines && new Set(rows.map((r) => r.bucket.partaiId)).size > 1) errors._lines = "Satu dokumen hanya untuk satu partai.";
  if (Object.keys(errors).length) return { ok: false as const, errors };
  return { ok: true as const, unit, step, rows, partaiId: rows[0].bucket.partaiId, date: asDate(input.work_date), note: text(input.note) };
}

async function nextNo(tx: Prisma.TransactionClient, series: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
  const row = await tx.prdWork.findFirst({ where: { work_no: { startsWith: series } }, orderBy: { work_no: "desc" }, select: { work_no: true } });
  return nextDailyNumber(series, row?.work_no ?? null);
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "prd_work", row_id: id, action, event, by } });
}

/** Mulai: the document is made and its Jobs move into Sedang Dikerjakan. */
export async function startWork(input: WorkInput, actorId: number): Promise<WorkResult> {
  const first = await check(prisma, input);
  if (!first.ok) return first;
  return refusable(async () =>
    prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, input.work_date);
      const c = await check(tx, input);
      if (!c.ok) throw new Refused(c.errors);
      const no = await nextNo(tx, unitSeries("PGJ", c.unit.unit_label, c.date));
      const header = await tx.prdWork.create({
        data: { work_no: no, work_date: c.date, unit_id: c.unit.id, unit_step_id: c.step.id, partai_id: c.partaiId, note: c.note, created_by: actorId },
      });
      const source = { docTypeId: await docTypeId(tx, "prd_work"), docId: header.id, no };
      for (const r of c.rows) {
        const moved = await moveWork(tx, { bucketId: r.bucket.id, move: "start", date: c.date, source, actorId });
        await tx.prdWorkLine.create({
          data: {
            work_id: header.id,
            line_no: r.line_no,
            from_bucket_id: r.bucket.id,
            work_bucket_id: moved.toBucketId,
            tracking_id: r.bucket.lotId,
            job_id: r.bucket.jobId,
            employee_id: r.employeeId,
            base_qty: moved.qty,
            grams: r.bucket.gramsEach != null ? moved.qty * r.bucket.gramsEach : null,
            is_rework: r.bucket.qcCheckId != null,
            base_cost_amount: moved.value,
          },
        });
      }
      await audit(tx, header.id, "TAMBAH", "start", actorId);
      return { ok: true as const, id: header.id, no };
    })
  );
}

/** The open lines on these Sedang Dikerjakan buckets, grouped by their document. */
async function openLines(db: Db, bucketIds: number[]) {
  return db.prdWorkLine.findMany({
    where: { work_bucket_id: { in: bucketIds }, finished_at: null, cancelled_at: null },
    orderBy: [{ work_id: "asc" }, { line_no: "asc" }],
    include: { work: { include: { unit: true } } },
  });
}

async function settleStatus(tx: Prisma.TransactionClient, workIds: number[], actorId: number) {
  for (const id of workIds) {
    const lines = await tx.prdWorkLine.findMany({ where: { work_id: id }, select: { finished_at: true, cancelled_at: true } });
    if (lines.some((l) => !l.finished_at && !l.cancelled_at)) continue;
    const status: WorkStatus = lines.some((l) => l.finished_at) ? "Finished" : "Cancelled";
    await tx.prdWork.update({ where: { id }, data: { status, updated_by: actorId } });
  }
}

/**
 * Selesai or Batal Mulai of Sedang Dikerjakan buckets (the Workspace's ticked rows).
 * A bucket moves whole; every open line on it closes together.
 */
export async function closeWork(bucketIds: number[], how: "finish", date: string, actorId: number, units: number[] | null = null): Promise<CloseResult> {
  if (!bucketIds.length) return { ok: false, errors: { _form: "Pilih Job yang Sedang Dikerjakan." } };
  if (!DAY.test(date)) return { ok: false, errors: { _form: "Isi tanggal." } };
  return refusable(async () =>
    prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, date);
      const lines = await openLines(tx, bucketIds);
      const found = new Set(lines.map((l) => l.work_bucket_id));
      if (bucketIds.some((id) => !found.has(id))) throw new Refused({ _form: "Sebagian Job tidak lagi Sedang Dikerjakan. Muat ulang." });
      if (units && lines.some((l) => !units.includes(l.work.unit_id))) throw new Refused({ _form: "Unit ini bukan Unit Anda." });
      const on = asDate(date);
      const now = new Date();
      let cost = 0;
      for (const workId of [...new Set(lines.map((l) => l.work_id))]) {
        const mine = lines.filter((l) => l.work_id === workId);
        const k = mine[0].work;
        if (date < isoDay(k.work_date)) throw new Refused({ _form: `Tanggal tidak boleh sebelum Mulai ${k.work_no}.` });
        const source = { docTypeId: await docTypeId(tx, "prd_work"), docId: k.id, no: k.work_no };
        const moves: ValueMove[] = [];
        const charges: (CostCharge | null)[] = [];
        let docCost = 0;
        const bucketIdsOfWork = [...new Set(mine.map((l) => l.work_bucket_id!))];
        const views = await bucketsByIds(bucketIdsOfWork, tx);
        // Pengerjaan is always its Unit's first process, so it charges the rate on the gram it took in (P370).
        const costsBy = new Map<number, number[]>();
        for (const bucketId of bucketIdsOfWork) {
          const bucket = views.get(bucketId)!;
          const costs: number[] = [];
          for (const l of mine.filter((x) => x.work_bucket_id === bucketId)) {
            const grams = await gramsOf(tx, { lotId: l.tracking_id, itemId: bucket.itemId, qty: l.base_qty });
            const locked = await lockRateVersion(tx, { lotId: l.tracking_id, partaiId: bucket.partaiId, actorId });
            const c = await chargeUnit(tx, { unitId: k.unit_id, stepId: k.unit_step_id, rateVersionId: locked.rateVersionId, lotId: l.tracking_id, partaiId: bucket.partaiId, grams, isRework: l.is_rework, date: on });
            costs.push(c.amount);
            charges.push(c.charge);
          }
          costsBy.set(bucketId, costs);
        }
        // Each No. Stok keeps its modal; a BJL one's goes to its Job (P370).
        const share = sharePassThrough(
          bucketIdsOfWork.map((id) => {
            const b = views.get(id)!;
            return { key: b.jobId ? `j${b.jobId}` : `b${id}`, grams: b.grams ?? 0, isBjl: b.isBjl, modal: b.value + costsBy.get(id)!.reduce((a, x) => a + x, 0) };
          })
        );
        for (const [bi, bucketId] of bucketIdsOfWork.entries()) {
          const group = mine.filter((l) => l.work_bucket_id === bucketId);
          const costs = costsBy.get(bucketId)!;
          const added = costs.reduce((a, x) => a + x, 0);
          const before = views.get(bucketId)!;
          const moved = await moveWork(tx, { bucketId, move: how, value: share.values[bi], date: on, source, actorId });
          if (share.values[bi] !== before.value) moves.push({ itemId: before.itemId, amount: share.values[bi] - before.value });
          for (const [i, l] of group.entries()) {
            await tx.prdWorkLine.update({
              where: { id: l.id },
              data: how === "finish" ? { finished_at: now, base_process_amount: costs[i] ?? 0, to_bucket_id: moved.toBucketId, closed_by: actorId } : { cancelled_at: now, to_bucket_id: moved.toBucketId, closed_by: actorId },
            });
          }
          docCost += added;
        }
        await postToErp(tx, { source, docTable: "prd_work", date: on, description: `${k.work_no} · Pengerjaan ${k.unit.unit_label}`, moves, costs: charges, scrap: share.scrap, actorId });
        cost += docCost;
        await audit(tx, k.id, "UPDATE", how === "finish" ? "finish" : "cancel_start", actorId);
      }
      await settleStatus(tx, [...new Set(lines.map((l) => l.work_id))], actorId);
      return { ok: true as const, lines: lines.length, cost };
    })
  );
}

// -------------------------------------------------------------------- reads

export type WorkRow = { id: number; no: string; date: string; status: WorkStatus; unitId: number; unitLabel: string; unitName: string; partaiNo: string | null; lines: number; open: number; grams: number };

export async function listWorks(units: number[] | null = null): Promise<WorkRow[]> {
  const rows = await prisma.prdWork.findMany({
    where: units ? { unit_id: { in: units } } : undefined,
    orderBy: [{ work_date: "desc" }, { id: "desc" }],
    include: { unit: true, partai: { select: { partai_no: true } }, lines: { select: { grams: true, finished_at: true, cancelled_at: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.work_no,
    date: isoDay(r.work_date),
    status: r.status,
    unitId: r.unit_id,
    unitLabel: r.unit.unit_label,
    unitName: r.unit.unit_name,
    partaiNo: r.partai?.partai_no ?? null,
    lines: r.lines.length,
    open: r.lines.filter((l) => !l.finished_at && !l.cancelled_at).length,
    grams: r.lines.reduce((a, l) => a + (l.grams?.toNumber() ?? 0), 0),
  }));
}

export type WorkView = WorkRow & {
  note: string | null;
  items: { lineNo: number; lotNo: string; itemLabel: string; itemName: string; jobNo: string | null; employee: string; qty: number; uomLabel: string; grams: number | null; startedAt: string; finishedAt: string | null; cancelledAt: string | null; rework: boolean }[];
};

export async function getWork(id: number): Promise<WorkView | null> {
  const k = await prisma.prdWork.findUnique({
    where: { id },
    include: { unit: true, partai: { select: { partai_no: true } }, lines: { orderBy: { line_no: "asc" }, include: { job: { select: { job_no: true } }, employee: { select: { employee_name: true } } } } },
  });
  if (!k) return null;
  const byId = await trackingsByIds(k.lines.map((l) => l.tracking_id));
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  return {
    id: k.id,
    no: k.work_no,
    date: isoDay(k.work_date),
    status: k.status,
    unitId: k.unit_id,
    unitLabel: k.unit.unit_label,
    unitName: k.unit.unit_name,
    partaiNo: k.partai?.partai_no ?? null,
    lines: k.lines.length,
    open: k.lines.filter((l) => !l.finished_at && !l.cancelled_at).length,
    grams: k.lines.reduce((a, l) => a + (l.grams?.toNumber() ?? 0), 0),
    note: k.note,
    items: k.lines.map((l) => {
      const x = byId.get(l.tracking_id);
      return {
        lineNo: l.line_no,
        lotNo: x?.no ?? "",
        itemLabel: x?.itemLabel ?? "",
        itemName: x?.itemName ?? "",
        jobNo: l.job?.job_no ?? null,
        employee: l.employee.employee_name,
        qty: l.base_qty.toNumber(),
        uomLabel: x?.uomLabel ?? "",
        grams: l.grams?.toNumber() ?? null,
        startedAt: l.started_at.toISOString(),
        finishedAt: iso(l.finished_at),
        cancelledAt: iso(l.cancelled_at),
        rework: l.is_rework,
      };
    }),
  };
}

export async function workNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdWork.findMany({ where: { id: { in: ids } }, select: { id: true, work_no: true } });
  return new Map(rows.map((r) => [r.id, r.work_no]));
}

export async function workUnitId(id: number): Promise<number | null> {
  return (await prisma.prdWork.findUnique({ where: { id }, select: { unit_id: true } }))?.unit_id ?? null;
}

/** Who works each Sedang Dikerjakan bucket and since when: the Workspace's Keterangan. */
export async function runningByBuckets(bucketIds: number[]): Promise<Map<number, { no: string; employee: string; since: string }>> {
  if (!bucketIds.length) return new Map();
  const rows = await prisma.prdWorkLine.findMany({
    where: { work_bucket_id: { in: bucketIds }, finished_at: null, cancelled_at: null },
    include: { work: { select: { work_no: true } }, employee: { select: { employee_name: true } } },
  });
  return new Map(rows.map((r) => [r.work_bucket_id!, { no: r.work.work_no, employee: r.employee.employee_name, since: r.started_at.toISOString() }]));
}

export type WorkOptions = { unit: { id: number; label: string; name: string }; buckets: BucketView[]; employees: { id: number; label: string; name: string }[] };

/** What waits at a Unit's Pengerjaan step, and who may work it: the Mulai form. */
export async function workOptions(unitId: number): Promise<WorkOptions | null> {
  const unit = await prisma.connectRefUnit.findUnique({ where: { id: unitId }, select: { id: true, unit_label: true, unit_name: true } });
  if (!unit) return null;
  const step = (await unitStepsOf(prisma, unitId)).find((s) => s.process === "Work");
  if (!step) return null;
  const [buckets, employees] = await Promise.all([
    availableBuckets({ unitIds: [unitId], stage: "Preparation" }),
    prisma.mEmployee.findMany({ where: { status: "Active" }, orderBy: { employee_name: "asc" }, select: { id: true, employee_label: true, employee_name: true } }),
  ]);
  return {
    unit: { id: unit.id, label: unit.unit_label, name: unit.unit_name },
    buckets: buckets.filter((b) => !b.auxiliary && b.qty > 0),
    employees: employees.map((e) => ({ id: e.id, label: e.employee_label, name: e.employee_name })),
  };
}
