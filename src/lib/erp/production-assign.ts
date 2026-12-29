import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { holdProductionPeriod } from "./production-period";
import { shareAssign } from "./production-execution";
import {
  DAY,
  Refused,
  asDate,
  auxOptions,
  checkAuxLines,
  docTypeId,
  firstError,
  fourDecimals,
  fromUnits,
  isoDay,
  postToErp,
  nextDailyNumber,
  parseQty,
  persiapanOptions,
  refusable,
  text,
  unitSeries,
  units,
  type AuxInput,
  type BucketOption,
  type ValueMove,
} from "./production-doc";
import { type CostCharge, availableBuckets, bucketsByIds, consumeBucket, unitStepsOf, ONE_LINE, preparationNoteUnits, produceIntoBucket, chargeUnit, type BucketView } from "./production-ledger";
import { ASSIGN_WORKFLOW } from "./production-execution-workflow";
import { prodDocTransitionAllowed, type ProdDocAction, type ProdDocStatus } from "./production-doc-workflow";

/**
 * Assign (W74, V2): No. Job picked from Persiapan at a Assign
 * Unit, in one partai (W76), each Job with exactly one karyawan. Goods and qty
 * stay; the unit cost and any bahan penolong add value. Its tables are
 * `prd_assign` and `prd_assign_line`, with the bahan penolong in `prd_aux_use`.
 *
 * A line is one bucket, because one No. Job may hold several No. Stok after
 * grading; the karyawan is stored on each line and must agree within a Job. The
 * karyawan is a record of this assign, not of the Job (W26).
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type AssignLineInput = { bucket_id: number | null; qty: number | string; employee_id: number | null };
export type AssignInput = { unit_id: number | null; assign_date: string; result_note: string; note: string; lines: AssignLineInput[]; aux: AuxInput[] };
export type AssignResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };

async function check(db: Db, input: AssignInput, strict: boolean) {
  const errors: Record<string, string> = {};
  const unitId = Number(input.unit_id) || null;
  const unit = unitId ? await db.connectRefUnit.findUnique({ where: { id: unitId } }) : null;
  const step = unit ? (await unitStepsOf(db, unit.id)).find((x) => x.process === "Assign") : null;
  if (!unit) errors.unit_id = "Pilih Unit.";
  else if (!step) errors.unit_id = `${unit.unit_label} tidak punya proses Assign.`;
  else if (unit.status !== "Active") errors.unit_id = `Unit ${unit.unit_label} nonaktif.`;
  if (!DAY.test(input.assign_date)) errors.assign_date = "Isi tanggal.";

  const raw = Array.isArray(input.lines) ? input.lines : [];
  const buckets = await bucketsByIds(raw.flatMap((l) => (l.bucket_id ? [Number(l.bucket_id)] : [])), db);
  const employees = new Map(
    (await db.mEmployee.findMany({ where: { id: { in: raw.flatMap((l) => (l.employee_id ? [Number(l.employee_id)] : [])) } }, select: { id: true, status: true } })).map((e) => [e.id, e])
  );
  const lines: { line_no: number; bucket_id: number; job_id: number | null; employee_id: number; qty: number; bucket: BucketView }[] = [];
  const workerOfJob = new Map<number, number>();
  const seen = new Set<number>();
  let partai: number | null | undefined;
  let line: number | null | undefined;
  raw.forEach((l, i) => {
    const key = (f: string) => `lines.${i}.${f}`;
    const b = buckets.get(Number(l.bucket_id));
    if (!b || b.unitId !== unitId || b.stage !== "Working" || b.stepId !== step?.id || b.auxiliary) {
      errors[key("bucket_id")] = "Barang tidak ada di Proses Assign unit ini.";
      return;
    }
    if (seen.has(b.id)) {
      errors[key("bucket_id")] = `No. Stok ${b.lotNo} dipilih lebih dari sekali.`;
      return;
    }
    seen.add(b.id);
    // One document, one partai (W76); before a partai the rule does not apply.
    if (partai === undefined) partai = b.partaiId;
    else if ((partai ?? b.partaiId) !== (b.partaiId ?? partai)) errors[key("bucket_id")] = "Satu dokumen hanya untuk satu partai.";
    // One document, one Line: bahan penolong and a BJL line's modal are shared within it (Line-Rate-Plan §3.1).
    if (line === undefined) line = b.lineId;
    else if (b.lineId !== line) errors[key("bucket_id")] = ONE_LINE;
    const qty = parseQty(l.qty);
    if (!(qty > 0)) errors[key("qty")] = "Isi jumlah lebih dari 0.";
    else if (!fourDecimals(qty)) errors[key("qty")] = "Paling banyak 4 angka desimal.";
    else if (units(qty) > units(b.qty)) errors[key("qty")] = `Melebihi saldo (${b.qty} ${b.uomLabel}).`;
    const employeeId = Number(l.employee_id) || 0;
    const employee = employees.get(employeeId);
    if (!employee) errors[key("employee_id")] = b.jobNo ? `Pilih karyawan untuk ${b.jobNo}.` : "Pilih karyawan.";
    else if (employee.status !== "Active") errors[key("employee_id")] = "Karyawan nonaktif.";
    else if (b.jobId) {
      const known = workerOfJob.get(b.jobId);
      if (known && known !== employeeId) errors[key("employee_id")] = `Satu No. Job satu karyawan: ${b.jobNo} sudah punya karyawan lain.`;
      workerOfJob.set(b.jobId, employeeId);
    }
    if (qty > 0 && employee) lines.push({ line_no: lines.length + 1, bucket_id: b.id, job_id: b.jobId, employee_id: employeeId, qty: fromUnits(units(qty)), bucket: b });
  });
  if (strict && !raw.length) errors._lines = "Pilih minimal satu No. Job.";
  // A Job is worked whole (W96, A5.1): every No. Stok of it here, all of each.
  const jobIds = [...new Set(lines.flatMap((l) => (l.job_id ? [l.job_id] : [])))];
  if (jobIds.length && unitId && !errors._lines) {
    const held = (await availableBuckets({ unitIds: [unitId], stage: "Working" }, db)).filter((b) => b.jobId && jobIds.includes(b.jobId) && b.stepId === step?.id && !b.auxiliary && b.qty > 0);
    const short = held.find((b) => units(lines.find((l) => l.bucket_id === b.id)?.qty ?? 0) !== units(b.qty));
    if (short) errors._lines = `No. Job ${short.jobNo} dikerjakan utuh: ${short.lotNo} ${short.qty} ${short.uomLabel}.`;
  }

  const aux = await checkAuxLines(input.aux, unitId, errors, db);
  if (Object.keys(errors).length) return { ok: false as const, errors };
  return {
    ok: true as const,
    data: { unit_id: unitId!, assign_date: asDate(input.assign_date), result_note: text(input.result_note), note: text(input.note) },
    unit: unit!,
    step: step!,
    lines,
    aux,
  };
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "prd_assign", row_id: id, action, event, by } });
}

async function nextNo(tx: Prisma.TransactionClient, series: string) {
  const row = await tx.prdAssign.findFirst({ where: { assign_no: { startsWith: series } }, orderBy: { assign_no: "desc" }, select: { assign_no: true } });
  return nextDailyNumber(series, row?.assign_no ?? null);
}

const lineRows = (lines: { line_no: number; bucket_id: number; job_id: number | null; employee_id: number; qty: number }[]) =>
  lines.map(({ line_no, bucket_id, job_id, employee_id, qty }) => ({ line_no, bucket_id, job_id, employee_id, base_qty: qty }));

const auxRows = (aux: { line_no: number; bucket_id: number; job_id: number | null; qty: number }[]) => aux.map(({ line_no, bucket_id, job_id, qty }) => ({ line_no, bucket_id, job_id, base_qty: qty }));

export async function createAssign(input: AssignInput, actorId: number): Promise<AssignResult> {
  const c = await check(prisma, input, false);
  if (!c.ok) return c;
  const made = await prisma.$transaction(async (tx) => {
    const row = await tx.prdAssign.create({
      data: {
        ...c.data,
        assign_no: await nextNo(tx, unitSeries("ASG", c.unit.unit_label, c.data.assign_date)),
        created_by: actorId,
        lines: { create: lineRows(c.lines) },
        aux: { create: auxRows(c.aux) },
      },
    });
    await audit(tx, row.id, "TAMBAH", "create", actorId);
    return row;
  });
  return { ok: true, id: made.id, no: made.assign_no };
}

export async function updateAssign(id: number, input: AssignInput, actorId: number): Promise<AssignResult> {
  const current = await prisma.prdAssign.findUnique({ where: { id }, select: { status: true, assign_no: true } });
  if (!current) return { ok: false, errors: { _form: "Dokumen tidak ditemukan." } };
  if (current.status !== "Draft") return { ok: false, errors: { _form: "Hanya Draft yang dapat diubah." } };
  const c = await check(prisma, input, false);
  if (!c.ok) return c;
  const no = await prisma.$transaction(async (tx) => {
    const series = unitSeries("ASG", c.unit.unit_label, c.data.assign_date);
    const assign_no = current.assign_no.startsWith(series) ? current.assign_no : await nextNo(tx, series);
    await tx.prdAssignLine.deleteMany({ where: { assign_id: id } });
    await tx.prdAuxUse.deleteMany({ where: { assign_id: id } });
    await tx.prdAssign.update({ where: { id }, data: { ...c.data, assign_no, updated_by: actorId, lines: { create: lineRows(c.lines) }, aux: { create: auxRows(c.aux) } } });
    await audit(tx, id, "UPDATE", "edit", actorId);
    return assign_no;
  });
  return { ok: true, id, no };
}

const asInput = (w: Prisma.PrdAssignGetPayload<{ include: { lines: true; aux: true } }>): AssignInput => ({
  unit_id: w.unit_id,
  assign_date: isoDay(w.assign_date),
  result_note: w.result_note ?? "",
  note: w.note ?? "",
  lines: w.lines.sort((a, b) => a.line_no - b.line_no).map((l) => ({ bucket_id: l.bucket_id, qty: l.base_qty.toString(), employee_id: l.employee_id })),
  aux: w.aux.sort((a, b) => a.line_no - b.line_no).map((a) => ({ bucket_id: a.bucket_id, qty: a.base_qty.toString(), job_id: a.job_id })),
});

export async function transitionAssign(id: number, action: ProdDocAction, actorId: number, reason?: string) {
  const w = await prisma.prdAssign.findUnique({ where: { id }, include: { lines: true, aux: true } });
  if (!w) return { ok: false as const, errors: { _form: "Dokumen tidak ditemukan." } };
  if (!prodDocTransitionAllowed(ASSIGN_WORKFLOW, action, w.status as ProdDocStatus)) return { ok: false as const, errors: { _form: "Status dokumen sudah berubah. Muat ulang." } };

  if (action === "cancel") {
    const why = text(reason);
    if (!why) return { ok: false as const, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      await tx.prdAssign.update({ where: { id }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true as const };
  }

  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, isoDay(w.assign_date));
      const c = await check(tx, asInput(w), true);
      if (!c.ok) throw new Refused({ _form: `Belum bisa diposting: ${firstError(c.errors)}` });
      const done = await tx.prdAssign.updateMany({ where: { id, status: "Draft" }, data: { status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });

      const source = { docTypeId: await docTypeId(tx, "prd_assign"), docId: id, no: w.assign_no };
      const date = c.data.assign_date;
      const common = { date, source, actorId };

      // Inputs first: their value is the base each line keeps.
      const worked = [];
      const costs: (CostCharge | null)[] = [];
      let rate = 0;
      for (const l of c.lines) {
        const input = await consumeBucket(tx, { bucketId: l.bucket_id, baseQty: l.qty, ...common });
        const cost = await chargeUnit(tx, {
          unitId: c.data.unit_id,
          stepId: c.step.id,
          lotId: input.lotId,
          lineId: input.lineId,
          partaiId: input.partaiId,
          // The quantity taken in, at the Unit's first process (P370, P377).
          qty: l.qty,
          isRework: input.qcCheckId != null,
          date,
        });
        costs.push(cost.charge);
        rate = cost.rate;
        worked.push({ line: l, input, cost: cost.amount });
      }

      const moves: ValueMove[] = [];
      const aux: { key: string | null; value: number }[] = [];
      let auxValue = 0;
      for (const a of c.aux) {
        const used = await consumeBucket(tx, { bucketId: a.bucket_id, baseQty: a.qty, ...common });
        await tx.prdAuxUse.update({ where: { id: w.aux.find((x) => x.line_no === a.line_no)!.id }, data: { base_cost_amount: used.value } });
        moves.push({ itemId: used.itemId, amount: -used.value });
        aux.push({ key: a.job_id ? String(a.job_id) : null, value: used.value });
        auxValue += used.value;
      }

      const share = shareAssign(
        worked.map((x) => ({ key: String(x.line.job_id ?? `b${x.line.bucket_id}`), qty: x.line.qty, isBjl: x.line.bucket.isBjl, input: x.input.value, cost: x.cost })),
        aux
      );
      for (const [i, x] of worked.entries()) {
        const placed = await produceIntoBucket(tx, {
          lotId: x.input.lotId,
          itemId: x.input.itemId,
          unitId: c.data.unit_id,
          lineId: x.input.lineId,
          afterStepId: c.step.id,
          partaiId: x.input.partaiId,
          jobId: x.input.jobId,
          baseQty: x.line.qty,
          value: share.values[i],
          ...common,
        });
        await tx.prdAssignLine.update({
          where: { assign_id_line_no: { assign_id: id, line_no: x.line.line_no } },
          data: { base_input_amount: x.input.value, base_process_amount: x.cost, base_aux_amount: share.auxValues[i], base_cost_amount: share.values[i], to_bucket_id: placed.bucketId },
        });
        moves.push({ itemId: x.input.itemId, amount: share.values[i] - x.input.value });
      }

      const total = worked.reduce((a, x) => a + x.cost, 0);
      await postToErp(tx, { source, docTable: "prd_assign", date, description: `${w.assign_no} · Assign ${c.unit.unit_label}`, moves, costs, scrap: share.scrap, aux: auxValue, lineId: c.lines[0].bucket.lineId, actorId });
      await tx.prdAssign.update({ where: { id }, data: { rate, base_process_amount: total, base_aux_amount: auxValue, base_scrap_amount: share.scrap} });
      await audit(tx, id, "UPDATE", "post", actorId);
    });
    return { ok: true as const };
  });
}


// ------------------------------------------------------------------- reads

export type AssignListRow = { id: number; no: string; date: string; status: ProdDocStatus; unitLabel: string; unitName: string; partaiNo: string | null; lines: number; qty: number; value: number };

/** The buckets a Draft of this document names: *Ada di Draft* in the Workspace (P263). */
export async function assignDraftBucketIds(): Promise<number[]> {
  return (await prisma.prdAssignLine.findMany({ where: { assign: { status: "Draft" } }, select: { bucket_id: true } })).map((r) => r.bucket_id);
}

/** The Unit a document is at, for the actions' Unit check (P260). */
export async function assignUnitId(id: number): Promise<number | null> {
  return (await prisma.prdAssign.findUnique({ where: { id }, select: { unit_id: true } }))?.unit_id ?? null;
}

/** `units`: the actor's Units, or null for all (P260). */
export async function listAssigns(units: number[] | null = null): Promise<AssignListRow[]> {
  const rows = await prisma.prdAssign.findMany({
    where: units ? { unit_id: { in: units } } : undefined,
    orderBy: [{ assign_date: "desc" }, { id: "desc" }],
    include: { unit: true, lines: { select: { bucket_id: true, job_id: true, base_qty: true } } },
  });
  const buckets = await bucketsByIds(rows.flatMap((r) => r.lines.map((l) => l.bucket_id)));
  return rows.map((r) => {
    const held = r.lines.map((l) => ({ l, b: buckets.get(l.bucket_id) }));
    return {
      id: r.id,
      no: r.assign_no,
      date: isoDay(r.assign_date),
      status: r.status as ProdDocStatus,
      unitLabel: r.unit.unit_label,
      unitName: r.unit.unit_name,
      partaiNo: held.find((x) => x.b?.partaiNo)?.b?.partaiNo ?? null,
      // A row is a Job, or a No. Stok without one (A5.1).
      lines: new Set(r.lines.map((l) => (l.job_id ? `j${l.job_id}` : `b${l.bucket_id}`))).size,
      qty: held.reduce((a, { l }) => a + l.base_qty.toNumber(), 0),
      value: r.base_process_amount.add(r.base_aux_amount).toNumber(),
    };
  });
}

export type AssignView = {
  id: number;
  no: string;
  date: string;
  status: ProdDocStatus;
  unitId: number;
  unitLabel: string;
  unitName: string;
  resultNote: string | null;
  note: string | null;
  reason: string | null;
  /** The journal Posting wrote (A7.4). */
  rate: number;
  cost: number;
  auxValue: number;
  scrap: number;
  lines: { bucketId: number; employeeId: number; qty: number; inputValue: number; costAmount: number; value: number }[];
  aux: { bucketId: number; jobId: number | null; qty: number; value: number }[];
};

export async function getAssign(id: number): Promise<AssignView | null> {
  const w = await prisma.prdAssign.findUnique({ where: { id }, include: { unit: true, lines: { orderBy: { line_no: "asc" } }, aux: { orderBy: { line_no: "asc" } } } });
  if (!w) return null;
  return {
    id: w.id,
    no: w.assign_no,
    date: isoDay(w.assign_date),
    status: w.status as ProdDocStatus,
    unitId: w.unit_id,
    unitLabel: w.unit.unit_label,
    unitName: w.unit.unit_name,
    resultNote: w.result_note,
    note: w.note,
    reason: w.status_reason,
    rate: w.rate.toNumber(),
    cost: w.base_process_amount.toNumber(),
    auxValue: w.base_aux_amount.toNumber(),
    scrap: w.base_scrap_amount.toNumber(),
    lines: w.lines.map((l) => ({ bucketId: l.bucket_id, employeeId: l.employee_id, qty: l.base_qty.toNumber(), inputValue: l.base_input_amount.toNumber(), costAmount: l.base_process_amount.toNumber(), value: l.base_cost_amount.toNumber() })),
    aux: w.aux.map((a) => ({ bucketId: a.bucket_id, jobId: a.job_id, qty: a.base_qty.toNumber(), value: a.base_cost_amount.toNumber() })),
  };
}

export type AssignOptions = {
  units: { id: number; label: string; name: string; resultNote: boolean }[];
  inputs: BucketOption[];
  aux: BucketOption[];
  employees: { id: number; label: string; name: string }[];
};

export async function assignOptions(keep: number[] = []): Promise<AssignOptions> {
  const units = await prisma.connectRefUnit.findMany({ where: { steps: { some: { process: "Assign" } }, status: "Active" }, orderBy: { unit_label: "asc" } });
  const ids = units.map((u) => u.id);
  const [inputs, aux, employees, noted] = await Promise.all([
    persiapanOptions(ids, keep, prisma, "Assign"),
    auxOptions(ids, keep),
    prisma.mEmployee.findMany({ where: { status: "Active" }, orderBy: { employee_label: "asc" } }),
    preparationNoteUnits(),
  ]);
  return {
    units: units.map((u) => ({ id: u.id, label: u.unit_label, name: u.unit_name, resultNote: noted.has(u.id) })),
    inputs,
    aux,
    employees: employees.map((e) => ({ id: e.id, label: e.employee_label, name: e.employee_name })),
  };
}

/** The result notes of the Jobs a Dokumen Grading reads (W42), newest first. */
export async function resultNotesOfJobs(jobIds: number[]): Promise<Map<number, string[]>> {
  if (!jobIds.length) return new Map();
  const rows = await prisma.prdAssignLine.findMany({
    where: { job_id: { in: jobIds }, assign: { status: "Posted", result_note: { not: null } } },
    orderBy: { id: "desc" },
    select: { job_id: true, assign: { select: { result_note: true } } },
  });
  const out = new Map<number, string[]>();
  for (const r of rows) {
    const list = out.get(r.job_id!) ?? [];
    if (!list.includes(r.assign.result_note!)) list.push(r.assign.result_note!);
    out.set(r.job_id!, list);
  }
  return out;
}

export async function assignNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdAssign.findMany({ where: { id: { in: ids } }, select: { id: true, assign_no: true } });
  return new Map(rows.map((r) => [r.id, r.assign_no]));
}

/** Drafts dated from `from` to `to`: they would still charge the period (Penutupan Biaya Produksi's checklist). */
export async function draftAssignNos(from: Date, to: Date, db: Db = prisma): Promise<string[]> {
  return (await db.prdAssign.findMany({ where: { status: "Draft", assign_date: { gte: from, lte: to } }, select: { assign_no: true } })).map((r) => r.assign_no);
}
