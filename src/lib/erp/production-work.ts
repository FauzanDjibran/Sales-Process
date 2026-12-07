import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { holdProductionPeriod } from "./production-period";
import { DAY, Refused, asDate, docTypeId, isoDay, postToErp, nextDailyNumber, refusable, text, unitSeries, type ValueMove } from "./production-doc";
import { type CostCharge, availableBuckets, bucketsByIds, gramsOf, lockRateVersion, moveWork, chargeUnit, trackingsByIds, unitStepsOf, type BucketView } from "./production-ledger";
import { sharePassThrough } from "./production-execution";

/**
 * Cabut (P282, T13, P371): the Pengerjaan process of a Unit, worked over time, always
 * the Unit's first process. Goods enter it by **Mulai Proses**, like any process;
 * **Mulai** of a Cabut then records who works which Jobs, taken whole, moving no goods.
 * **Single**: a karyawan per Job, each line finished on its own. **Team**: several
 * karyawan on several Jobs, finished together, so one crew's Selesai never disturbs
 * another's. **Selesai** moves goods on to what follows — the next process, QC Check
 * or Stand By — and charges gram × the Unit rate (P370) with a journal
 * Dr WIP / Cr Biaya Produksi Dibebankan. Gram never changes. No Draft.
 */

type Db = Prisma.TransactionClient | typeof prisma;

import type { WorkStatus, WorkType } from "./production-work-shape";
export { WORK_STATUS_TEXT, type WorkStatus, type WorkType } from "./production-work-shape";

/** `employee_id` per line on a Single; `employee_ids` on the header of a Team. */
export type WorkLineInput = { bucket_id: number | null; employee_id: number | null };
export type WorkInput = { unit_id: number | null; cleaning_date: string; note: string; cleaning_type?: WorkType; employee_ids?: number[]; lines: WorkLineInput[] };
export type WorkResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };
type CloseResult = { ok: true; lines: number; cost: number } | { ok: false; errors: Record<string, string> };

async function check(db: Db, input: WorkInput) {
  const errors: Record<string, string> = {};
  const unitId = Number(input.unit_id) || null;
  const unit = unitId ? await db.connectRefUnit.findUnique({ where: { id: unitId } }) : null;
  const step = unit ? (await unitStepsOf(db, unit.id)).find((s) => s.process === "Work") : undefined;
  if (!unit) errors.unit_id = "Pilih Unit.";
  else if (!step) errors.unit_id = `${unit.unit_label} tidak punya proses Cabut.`;
  else if ((await unitStepsOf(db, unit.id))[0].id !== step.id) errors.unit_id = `${unit.unit_label}: Cabut harus proses pertama Unit.`;
  if (!DAY.test(input.cleaning_date)) errors.cleaning_date = "Isi tanggal.";
  const type: WorkType = input.cleaning_type === "Team" ? "Team" : "Single";

  const raw = Array.isArray(input.lines) ? input.lines : [];
  if (!raw.length) errors._lines = "Pilih Job yang dikerjakan.";
  const buckets = await bucketsByIds(raw.flatMap((l) => (l.bucket_id ? [Number(l.bucket_id)] : [])), db);
  const teamIds = type === "Team" ? [...new Set((input.employee_ids ?? []).map(Number).filter(Boolean))] : [];
  const employees = new Map(
    (
      await db.mEmployee.findMany({
        where: { id: { in: type === "Team" ? teamIds : raw.flatMap((l) => (l.employee_id ? [Number(l.employee_id)] : [])) } },
        select: { id: true, status: true, employee_name: true },
      })
    ).map((e) => [e.id, e])
  );
  if (type === "Team") {
    if (!teamIds.length) errors.employee_ids = "Pilih karyawan tim.";
    const off = teamIds.map((id) => employees.get(id)).find((e) => !e || e.status !== "Active");
    if (teamIds.length && off !== undefined) errors.employee_ids = off ? `${off.employee_name} nonaktif.` : "Karyawan tidak ditemukan.";
  }
  // Goods already in an open Cabut are not started again.
  const taken = new Set(
    (await db.prdCleaningLine.findMany({ where: { cleaning_bucket_id: { in: [...buckets.keys()] }, finished_at: null, cancelled_at: null }, select: { cleaning_bucket_id: true } })).map((l) => l.cleaning_bucket_id)
  );
  const rows: { line_no: number; bucket: BucketView; employeeId: number | null }[] = [];
  const seen = new Set<number>();
  const workerOfJob = new Map<number, number>();
  raw.forEach((l, i) => {
    const key = (f: string) => `lines.${i}.${f}`;
    const b = buckets.get(Number(l.bucket_id));
    if (!b || b.unitId !== unit?.id || b.stage !== "Working" || b.stepId !== step?.id || !(b.qty > 0)) {
      errors[key("bucket_id")] = "Barang ini tidak di proses Cabut unit ini. Mulai Proses dulu.";
      return;
    }
    if (taken.has(b.id)) {
      errors[key("bucket_id")] = `No. Stok ${b.lotNo} sudah Sedang Dikerjakan.`;
      return;
    }
    if (seen.has(b.id)) {
      errors[key("bucket_id")] = `No. Stok ${b.lotNo} dipilih lebih dari sekali.`;
      return;
    }
    seen.add(b.id);
    if (type === "Team") return void rows.push({ line_no: rows.length + 1, bucket: b, employeeId: null });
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

  // A Job is worked whole: every No. Stok of it waiting in the process (W96).
  const jobIds = [...new Set(rows.flatMap((r) => (r.bucket.jobId ? [r.bucket.jobId] : [])))];
  if (jobIds.length) {
    const held = (await availableBuckets({ unitIds: [unit.id], stage: "Working" }, db)).filter((b) => b.stepId === step.id && b.jobId && jobIds.includes(b.jobId) && b.qty > 0 && !taken.has(b.id));
    const short = held.find((b) => !rows.some((r) => r.bucket.id === b.id));
    if (short) errors._lines = `No. Job ${short.jobNo} dikerjakan utuh: ${short.lotNo} belum ikut.`;
  }
  if (!errors._lines && new Set(rows.map((r) => r.bucket.partaiId)).size > 1) errors._lines = "Satu dokumen hanya untuk satu partai.";
  if (Object.keys(errors).length) return { ok: false as const, errors };
  return { ok: true as const, unit, step, type, teamIds, rows, partaiId: rows[0].bucket.partaiId, date: asDate(input.cleaning_date), note: text(input.note) };
}

async function nextNo(tx: Prisma.TransactionClient, series: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
  const row = await tx.prdCleaning.findFirst({ where: { cleaning_no: { startsWith: series } }, orderBy: { cleaning_no: "desc" }, select: { cleaning_no: true } });
  return nextDailyNumber(series, row?.cleaning_no ?? null);
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "prd_cleaning", row_id: id, action, event, by } });
}

/** Mulai: the document is made and its Jobs, already in the process, become Sedang Dikerjakan. No goods move. */
export async function startWork(input: WorkInput, actorId: number): Promise<WorkResult> {
  const first = await check(prisma, input);
  if (!first.ok) return first;
  return refusable(async () =>
    prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, input.cleaning_date);
      // Two Mulai on the same goods: the second waits here, then finds them taken.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`prd_cleaning_start:${first.unit.id}`}))`;
      const c = await check(tx, input);
      if (!c.ok) throw new Refused(c.errors);
      const no = await nextNo(tx, unitSeries("CBT", c.unit.unit_label, c.date));
      const header = await tx.prdCleaning.create({
        data: {
          cleaning_no: no,
          cleaning_date: c.date,
          unit_id: c.unit.id,
          unit_step_id: c.step.id,
          partai_id: c.partaiId,
          cleaning_type: c.type,
          note: c.note,
          created_by: actorId,
          employees: c.type === "Team" ? { create: c.teamIds.map((employee_id) => ({ employee_id })) } : undefined,
        },
      });
      for (const r of c.rows) {
        await tx.prdCleaningLine.create({
          data: {
            cleaning_id: header.id,
            line_no: r.line_no,
            from_bucket_id: r.bucket.id,
            cleaning_bucket_id: r.bucket.id,
            tracking_id: r.bucket.lotId,
            job_id: r.bucket.jobId,
            employee_id: r.employeeId,
            base_qty: r.bucket.qty,
            grams: r.bucket.grams,
            is_rework: r.bucket.qcCheckId != null,
            base_cost_amount: r.bucket.value,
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
  return db.prdCleaningLine.findMany({
    where: { cleaning_bucket_id: { in: bucketIds }, finished_at: null, cancelled_at: null },
    orderBy: [{ cleaning_id: "asc" }, { line_no: "asc" }],
    include: { work: { include: { unit: true } } },
  });
}

async function settleStatus(tx: Prisma.TransactionClient, workIds: number[], actorId: number) {
  for (const id of workIds) {
    const lines = await tx.prdCleaningLine.findMany({ where: { cleaning_id: id }, select: { finished_at: true, cancelled_at: true } });
    if (lines.some((l) => !l.finished_at && !l.cancelled_at)) continue;
    const status: WorkStatus = lines.some((l) => l.finished_at) ? "Finished" : "Cancelled";
    await tx.prdCleaning.update({ where: { id }, data: { status, updated_by: actorId } });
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
      const found = new Set(lines.map((l) => l.cleaning_bucket_id));
      if (bucketIds.some((id) => !found.has(id))) throw new Refused({ _form: "Sebagian Job tidak lagi Sedang Dikerjakan. Muat ulang." });
      if (units && lines.some((l) => !units.includes(l.work.unit_id))) throw new Refused({ _form: "Unit ini bukan Unit Anda." });
      // A Team finishes together (P371): every open Job of it, or none.
      const teams = [...new Set(lines.filter((l) => l.work.cleaning_type === "Team").map((l) => l.cleaning_id))];
      if (teams.length) {
        const rest = await tx.prdCleaningLine.findFirst({ where: { cleaning_id: { in: teams }, finished_at: null, cancelled_at: null, cleaning_bucket_id: { notIn: bucketIds } }, include: { work: true } });
        if (rest) throw new Refused({ _form: `${rest.work.cleaning_no} adalah Cabut Team: semua Job-nya selesai bersama. Pilih semuanya.` });
      }
      const on = asDate(date);
      const now = new Date();
      let cost = 0;
      for (const workId of [...new Set(lines.map((l) => l.cleaning_id))]) {
        const mine = lines.filter((l) => l.cleaning_id === workId);
        const k = mine[0].work;
        if (date < isoDay(k.cleaning_date)) throw new Refused({ _form: `Tanggal tidak boleh sebelum Mulai ${k.cleaning_no}.` });
        const source = { docTypeId: await docTypeId(tx, "prd_cleaning"), docId: k.id, no: k.cleaning_no };
        const moves: ValueMove[] = [];
        const charges: (CostCharge | null)[] = [];
        let docCost = 0;
        const bucketIdsOfWork = [...new Set(mine.map((l) => l.cleaning_bucket_id!))];
        const views = await bucketsByIds(bucketIdsOfWork, tx);
        // Selesai moves a bucket whole: goods added to it after Mulai are not this Cabut's.
        for (const id of bucketIdsOfWork) {
          const held = mine.filter((l) => l.cleaning_bucket_id === id).reduce((a, l) => a + l.base_qty.toNumber(), 0);
          if (Math.abs((views.get(id)?.qty ?? 0) - held) > 1e-9) throw new Refused({ _form: `${views.get(id)?.lotNo ?? "Barang"} berubah sejak ${k.cleaning_no} dimulai. Muat ulang.` });
        }
        // Cabut is always its Unit's first process, so it charges the rate on the gram it took in (P370).
        const costsBy = new Map<number, number[]>();
        for (const bucketId of bucketIdsOfWork) {
          const bucket = views.get(bucketId)!;
          const costs: number[] = [];
          for (const l of mine.filter((x) => x.cleaning_bucket_id === bucketId)) {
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
          const group = mine.filter((l) => l.cleaning_bucket_id === bucketId);
          const costs = costsBy.get(bucketId)!;
          const added = costs.reduce((a, x) => a + x, 0);
          const before = views.get(bucketId)!;
          const moved = await moveWork(tx, { bucketId, move: how, value: share.values[bi], date: on, source, actorId });
          if (share.values[bi] !== before.value) moves.push({ itemId: before.itemId, amount: share.values[bi] - before.value });
          for (const [i, l] of group.entries()) {
            await tx.prdCleaningLine.update({
              where: { id: l.id },
              data: how === "finish" ? { finished_at: now, base_process_amount: costs[i] ?? 0, to_bucket_id: moved.toBucketId, closed_by: actorId } : { cancelled_at: now, to_bucket_id: moved.toBucketId, closed_by: actorId },
            });
          }
          docCost += added;
        }
        await postToErp(tx, { source, docTable: "prd_cleaning", date: on, description: `${k.cleaning_no} · Cabut ${k.unit.unit_label}`, moves, costs: charges, scrap: share.scrap, actorId });
        cost += docCost;
        await audit(tx, k.id, "UPDATE", how === "finish" ? "finish" : "cancel_start", actorId);
      }
      await settleStatus(tx, [...new Set(lines.map((l) => l.cleaning_id))], actorId);
      return { ok: true as const, lines: lines.length, cost };
    })
  );
}

// -------------------------------------------------------------------- reads

export type WorkRow = { id: number; no: string; date: string; status: WorkStatus; type: WorkType; unitId: number; unitLabel: string; unitName: string; partaiNo: string | null; lines: number; open: number; grams: number };

export async function listWorks(units: number[] | null = null): Promise<WorkRow[]> {
  const rows = await prisma.prdCleaning.findMany({
    where: units ? { unit_id: { in: units } } : undefined,
    orderBy: [{ cleaning_date: "desc" }, { id: "desc" }],
    include: { unit: true, partai: { select: { partai_no: true } }, lines: { select: { grams: true, finished_at: true, cancelled_at: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.cleaning_no,
    date: isoDay(r.cleaning_date),
    status: r.status,
    type: r.cleaning_type,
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
  /** The karyawan of a Team; empty on a Single, whose karyawan are per line. */
  team: string[];
  items: { lineNo: number; lotNo: string; itemLabel: string; itemName: string; jobNo: string | null; employee: string | null; qty: number; uomLabel: string; grams: number | null; startedAt: string; finishedAt: string | null; cancelledAt: string | null; rework: boolean }[];
};

export async function getWork(id: number): Promise<WorkView | null> {
  const k = await prisma.prdCleaning.findUnique({
    where: { id },
    include: {
      unit: true,
      partai: { select: { partai_no: true } },
      employees: { include: { employee: { select: { employee_name: true } } } },
      lines: { orderBy: { line_no: "asc" }, include: { job: { select: { job_no: true } }, employee: { select: { employee_name: true } } } },
    },
  });
  if (!k) return null;
  const byId = await trackingsByIds(k.lines.map((l) => l.tracking_id));
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  return {
    id: k.id,
    no: k.cleaning_no,
    date: isoDay(k.cleaning_date),
    status: k.status,
    type: k.cleaning_type,
    unitId: k.unit_id,
    unitLabel: k.unit.unit_label,
    unitName: k.unit.unit_name,
    partaiNo: k.partai?.partai_no ?? null,
    lines: k.lines.length,
    open: k.lines.filter((l) => !l.finished_at && !l.cancelled_at).length,
    grams: k.lines.reduce((a, l) => a + (l.grams?.toNumber() ?? 0), 0),
    note: k.note,
    team: k.employees.map((e) => e.employee.employee_name).sort(),
    items: k.lines.map((l) => {
      const x = byId.get(l.tracking_id);
      return {
        lineNo: l.line_no,
        lotNo: x?.no ?? "",
        itemLabel: x?.itemLabel ?? "",
        itemName: x?.itemName ?? "",
        jobNo: l.job?.job_no ?? null,
        employee: l.employee?.employee_name ?? null,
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
  const rows = await prisma.prdCleaning.findMany({ where: { id: { in: ids } }, select: { id: true, cleaning_no: true } });
  return new Map(rows.map((r) => [r.id, r.cleaning_no]));
}

export async function workUnitId(id: number): Promise<number | null> {
  return (await prisma.prdCleaning.findUnique({ where: { id }, select: { unit_id: true } }))?.unit_id ?? null;
}

/** Who works each Sedang Dikerjakan bucket and since when: the Workspace's Keterangan. A bucket missing here waits for its Cabut. */
export async function runningByBuckets(bucketIds: number[]): Promise<Map<number, { workId: number; no: string; employee: string; since: string; team: boolean }>> {
  if (!bucketIds.length) return new Map();
  const rows = await prisma.prdCleaningLine.findMany({
    where: { cleaning_bucket_id: { in: bucketIds }, finished_at: null, cancelled_at: null },
    include: { work: { select: { cleaning_no: true, cleaning_type: true, employees: { select: { employee: { select: { employee_name: true } } } } } }, employee: { select: { employee_name: true } } },
  });
  return new Map(
    rows.map((r) => {
      const team = r.work.cleaning_type === "Team";
      const employee = team ? `Team ${r.work.employees.map((e) => e.employee.employee_name).sort().join(", ")}` : (r.employee?.employee_name ?? "");
      return [r.cleaning_bucket_id!, { workId: r.cleaning_id, no: r.work.cleaning_no, employee, since: r.started_at.toISOString(), team }];
    })
  );
}

export type WorkOptions = { unit: { id: number; label: string; name: string }; buckets: BucketView[]; employees: { id: number; label: string; name: string }[] };

/** What waits in a Unit's Cabut process without a Cabut yet, and who may work it: the Mulai form. */
export async function workOptions(unitId: number): Promise<WorkOptions | null> {
  const unit = await prisma.connectRefUnit.findUnique({ where: { id: unitId }, select: { id: true, unit_label: true, unit_name: true } });
  if (!unit) return null;
  const step = (await unitStepsOf(prisma, unitId)).find((s) => s.process === "Work");
  if (!step) return null;
  const [buckets, employees] = await Promise.all([
    availableBuckets({ unitIds: [unitId], stage: "Working" }),
    prisma.mEmployee.findMany({ where: { status: "Active" }, orderBy: { employee_name: "asc" }, select: { id: true, employee_label: true, employee_name: true } }),
  ]);
  const inProcess = buckets.filter((b) => b.stepId === step.id && b.qty > 0);
  const running = await runningByBuckets(inProcess.map((b) => b.id));
  return {
    unit: { id: unit.id, label: unit.unit_label, name: unit.unit_name },
    buckets: inProcess.filter((b) => !running.has(b.id)),
    employees: employees.map((e) => ({ id: e.id, label: e.employee_label, name: e.employee_name })),
  };
}
