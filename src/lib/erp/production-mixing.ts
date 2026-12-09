import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { holdProductionPeriod } from "./production-period";
import { shareByWeight, shareModal, shareQty } from "./production-execution";
import {
  Refused,
  asDate,
  auxOptions,
  checkAuxLines,
  docTypeId,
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
  DAY,
  firstError,
  type AuxInput,
  type BucketOption,
  type ValueMove,
} from "./production-doc";
import { type CostCharge, availableBuckets, consumeBucket, jobsByIds, unitStepsOf, type BucketView, gramsOf, linkTracking, lockRateVersion, produceIntoBucket, chargeUnit, recordTrackingInfo, registerDerivedStock } from "./production-ledger";
import { MIXING_WORKFLOW } from "./production-execution-workflow";
import { prodDocTransitionAllowed, type ProdDocAction, type ProdDocStatus } from "./production-doc-workflow";

/**
 * Mixing (P374, MX1–MX8; `Moulding-Packing-Plan.md` §3): Moulding's first process,
 * Pola Hasil (P376). At a Unit's Mixing process, a partai's goods — a Job taken whole,
 * a No. Stok without one in part (W96) — are mixed into new jenis. Inputs and outputs
 * are not paired, since on the floor the goods are one heap: **the document is one
 * pool** (input value + the Unit rate on the gram taken, the first process, P370 +
 * bahan penolong) shared over the non-BJL outputs by gram, and every output is linked
 * to every input. Each output is a new No. Stok `<input of most gram>-<n>`, **without a
 * No. Job** (P240), the partai kept; it waits in the next process, Job Order.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type MixingTakeInput = { job_id: number | null; bucket_id: number | null; qty: number | string };
export type MixingOutputInput = { item_id: number | null; grams: number | string };
export type MixingInput = {
  unit_id: number | null;
  mixing_date: string;
  note: string;
  inputs: MixingTakeInput[];
  outputs: MixingOutputInput[];
  aux: AuxInput[];
  employee_ids?: number[];
};
export type MixingResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };

const GRAM_UOM = "GR";

async function check(db: Db, input: MixingInput, strict: boolean, selfId: number | null = null) {
  const errors: Record<string, string> = {};
  const unitId = Number(input.unit_id) || null;
  const unit = unitId ? await db.connectRefUnit.findUnique({ where: { id: unitId } }) : null;
  const step = unit ? (await unitStepsOf(db, unit.id)).find((x) => x.process === "Mixing") : null;
  if (!unit) errors.unit_id = "Pilih Unit.";
  else if (!step) errors.unit_id = `${unit.unit_label} tidak punya proses Mixing.`;
  else if (unit.status !== "Active") errors.unit_id = `Unit ${unit.unit_label} nonaktif.`;
  if (!DAY.test(input.mixing_date)) errors.mixing_date = "Isi tanggal.";

  const held = unitId && step ? (await availableBuckets({ unitIds: [unitId], stage: "Working" }, db)).filter((b) => b.stepId === step.id && !b.auxiliary && b.qty > 0) : [];
  const raw = Array.isArray(input.inputs) ? input.inputs : [];
  if (!raw.length) errors._inputs = "Pilih minimal satu No. Job atau No. Stok.";
  const taken: { line_no: number; job_id: number | null; bucket_id: number; qty: number; bucket: BucketView }[] = [];
  const seenJobs = new Set<number>();
  const seenBuckets = new Set<number>();
  for (const [i, it] of raw.entries()) {
    const key = (f: string) => `inputs.${i}.${f}`;
    const jobId = Number(it.job_id) || null;
    if (jobId) {
      const job = (await jobsByIds([jobId], db)).get(jobId);
      const rows = held.filter((b) => b.jobId === jobId).sort((x, y) => x.lotNo.localeCompare(y.lotNo));
      const twin = job && !strict ? await db.prdMixingInput.findFirst({ where: { job_id: jobId, mixing: { status: "Draft", ...(selfId ? { id: { not: selfId } } : {}) } }, select: { mixing: { select: { mixing_no: true } } } }) : null;
      if (!job) errors[key("job_id")] = "No. Job tidak ditemukan.";
      else if (seenJobs.has(jobId)) errors[key("job_id")] = `No. Job ${job.no} dipilih lebih dari sekali.`;
      else if (!rows.length) errors[key("job_id")] = `No. Job ${job.no} tidak ada di proses Mixing unit ini.`;
      else if (twin) errors[key("job_id")] = `No. Job ${job.no} sudah ada di Draft ${twin.mixing.mixing_no}.`;
      else {
        seenJobs.add(jobId);
        // A Job is taken whole (W96).
        for (const b of rows) taken.push({ line_no: taken.length + 1, job_id: jobId, bucket_id: b.id, qty: b.qty, bucket: b });
      }
    } else {
      const bucket = held.find((b) => b.id === Number(it.bucket_id)) ?? null;
      const qty = parseQty(it.qty);
      if (!bucket) errors[key("bucket_id")] = "Pilih barang dari proses Mixing unit ini.";
      else if (bucket.jobId) errors[key("bucket_id")] = `No. Stok ${bucket.lotNo} ada di No. Job ${bucket.jobNo}: Mixing mengambil Job itu utuh.`;
      else if (seenBuckets.has(bucket.id)) errors[key("bucket_id")] = `No. Stok ${bucket.lotNo} dipilih lebih dari sekali.`;
      else if (!(qty > 0)) errors[key("qty")] = "Isi jumlah yang diambil.";
      else if (!fourDecimals(qty)) errors[key("qty")] = "Paling banyak 4 angka desimal.";
      else if (units(qty) > units(bucket.qty)) errors[key("qty")] = `Melebihi saldo (${bucket.qty} ${bucket.uomLabel}).`;
      else {
        seenBuckets.add(bucket.id);
        taken.push({ line_no: taken.length + 1, job_id: null, bucket_id: bucket.id, qty: fromUnits(units(qty)), bucket });
      }
    }
  }
  // One document, one partai (MX6).
  if (new Set(taken.map((t) => t.bucket.partaiId ?? null)).size > 1) errors._inputs = "Satu dokumen hanya untuk satu partai.";

  const rawOut = Array.isArray(input.outputs) ? input.outputs : [];
  const items = new Map(
    (
      await db.connectMItem.findMany({
        where: { id: { in: rawOut.flatMap((o) => (o.item_id ? [Number(o.item_id)] : [])) } },
        select: { id: true, item_label: true, item_type: true, track_stock: true, status: true, is_bjl: true, base_uom: { select: { uom_label: true } } },
      })
    ).map((r) => [r.id, r])
  );
  const outputs: { line_no: number; item_id: number; qty: number; grams: number }[] = [];
  rawOut.forEach((o, i) => {
    const k = (f: string) => `outputs.${i}.${f}`;
    const item = items.get(Number(o.item_id));
    const grams = parseQty(o.grams);
    if (!item) errors[k("item_id")] = "Pilih Item.";
    else if (item.item_type !== "Barang" || !item.track_stock || item.status !== "Active") errors[k("item_id")] = `${item.item_label} bukan Barang aktif dengan Kelola Stok.`;
    if (!(grams > 0)) errors[k("grams")] = "Isi gram lebih dari 0.";
    else if (!fourDecimals(grams)) errors[k("grams")] = "Paling banyak 4 angka desimal.";
    if (item && grams > 0) outputs.push({ line_no: outputs.length + 1, item_id: item.id, qty: item.base_uom.uom_label === GRAM_UOM ? grams : 1, grams });
  });
  if (strict && !rawOut.length) errors._outputs = "Isi minimal satu output.";
  // Mixing loses gram, never makes it; a Draft may still be incomplete (P307).
  const gramsIn = taken.reduce((a, t) => a + t.qty * (t.bucket.gramsEach ?? NaN), 0);
  const gramsOut = outputs.reduce((a, o) => a + o.grams, 0);
  if (strict && taken.length && units(gramsOut) > units(gramsIn)) errors._outputs = `Output ${fromUnits(units(gramsOut))} g melebihi input ${fromUnits(units(gramsIn))} g.`;

  const aux = await checkAuxLines(input.aux, unitId, errors, db);
  const wanted = [...new Set((Array.isArray(input.employee_ids) ? input.employee_ids : []).map(Number).filter((n) => n > 0))];
  const employees = wanted.length ? await db.mEmployee.findMany({ where: { id: { in: wanted }, status: "Active" }, select: { id: true } }) : [];
  if (employees.length !== wanted.length) errors.employee_ids = "Karyawan tidak ditemukan atau nonaktif.";
  if (Object.keys(errors).length) return { ok: false as const, errors };
  return {
    ok: true as const,
    data: { unit_id: unitId!, mixing_date: asDate(input.mixing_date), partai_id: taken[0]?.bucket.partaiId ?? null, note: text(input.note) },
    unit: unit!,
    step: step!,
    employeeIds: wanted,
    taken,
    outputs,
    aux,
    items,
  };
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "prd_mixing", row_id: id, action, event, by } });
}

async function nextNo(tx: Prisma.TransactionClient, series: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
  const row = await tx.prdMixing.findFirst({ where: { mixing_no: { startsWith: series } }, orderBy: { mixing_no: "desc" }, select: { mixing_no: true } });
  return nextDailyNumber(series, row?.mixing_no ?? null);
}

type Checked = Extract<Awaited<ReturnType<typeof check>>, { ok: true }>;
const rowsOf = (c: Checked) => ({
  inputs: { create: c.taken.map((t) => ({ line_no: t.line_no, job_id: t.job_id, bucket_id: t.bucket_id, base_qty: t.qty })) },
  outputs: { create: c.outputs.map((o) => ({ line_no: o.line_no, item_id: o.item_id, base_qty: o.qty, grams: o.grams })) },
  aux: { create: c.aux.map(({ line_no, bucket_id, qty }) => ({ line_no, bucket_id, base_qty: qty })) },
  employees: { create: c.employeeIds.map((employee_id) => ({ employee_id })) },
});

export async function createMixing(input: MixingInput, actorId: number): Promise<MixingResult> {
  const c = await check(prisma, input, false);
  if (!c.ok) return c;
  const made = await prisma.$transaction(async (tx) => {
    const row = await tx.prdMixing.create({ data: { ...c.data, mixing_no: await nextNo(tx, unitSeries("MIX", c.unit.unit_label, c.data.mixing_date)), created_by: actorId, ...rowsOf(c) } });
    await audit(tx, row.id, "TAMBAH", "create", actorId);
    return row;
  });
  return { ok: true, id: made.id, no: made.mixing_no };
}

export async function updateMixing(id: number, input: MixingInput, actorId: number): Promise<MixingResult> {
  const current = await prisma.prdMixing.findUnique({ where: { id }, select: { status: true, mixing_no: true } });
  if (!current) return { ok: false, errors: { _form: "Dokumen tidak ditemukan." } };
  if (current.status !== "Draft") return { ok: false, errors: { _form: "Hanya Draft yang dapat diubah." } };
  const c = await check(prisma, input, false, id);
  if (!c.ok) return c;
  const no = await prisma.$transaction(async (tx) => {
    const series = unitSeries("MIX", c.unit.unit_label, c.data.mixing_date);
    const mixing_no = current.mixing_no.startsWith(series) ? current.mixing_no : await nextNo(tx, series);
    await tx.prdMixingInput.deleteMany({ where: { mixing_id: id } });
    await tx.prdMixingOutput.deleteMany({ where: { mixing_id: id } });
    await tx.prdAuxUse.deleteMany({ where: { mixing_id: id } });
    await tx.prdMixingEmployee.deleteMany({ where: { mixing_id: id } });
    await tx.prdMixing.update({ where: { id }, data: { ...c.data, mixing_no, updated_by: actorId, ...rowsOf(c) } });
    await audit(tx, id, "UPDATE", "edit", actorId);
    return mixing_no;
  });
  return { ok: true, id, no };
}

type Stored = Prisma.PrdMixingGetPayload<{ include: { inputs: true; outputs: true; aux: true; employees: true } }>;

/** The stored Draft as its form sent it: a Job once, whole; a loose No. Stok with what it takes. */
const asInput = (m: Stored): MixingInput => {
  const ins = [...m.inputs].sort((x, y) => x.line_no - y.line_no);
  const jobs = new Set<number>();
  return {
    unit_id: m.unit_id,
    mixing_date: isoDay(m.mixing_date),
    note: m.note ?? "",
    inputs: ins.flatMap((i): MixingTakeInput[] => {
      if (!i.job_id) return [{ job_id: null, bucket_id: i.bucket_id, qty: i.base_qty.toString() }];
      if (jobs.has(i.job_id)) return [];
      jobs.add(i.job_id);
      return [{ job_id: i.job_id, bucket_id: null, qty: "" }];
    }),
    outputs: [...m.outputs].sort((x, y) => x.line_no - y.line_no).map((o) => ({ item_id: o.item_id, grams: o.grams.toString() })),
    aux: [...m.aux].sort((x, y) => x.line_no - y.line_no).map((a) => ({ bucket_id: a.bucket_id, qty: a.base_qty.toString() })),
    employee_ids: m.employees.map((e) => e.employee_id),
  };
};

export async function transitionMixing(id: number, action: ProdDocAction, actorId: number, reason?: string) {
  const m = await prisma.prdMixing.findUnique({ where: { id }, include: { inputs: true, outputs: true, aux: true, employees: true } });
  if (!m) return { ok: false as const, errors: { _form: "Dokumen tidak ditemukan." } };
  if (!prodDocTransitionAllowed(MIXING_WORKFLOW, action, m.status as ProdDocStatus)) return { ok: false as const, errors: { _form: "Status dokumen sudah berubah. Muat ulang." } };

  if (action === "cancel") {
    const why = text(reason);
    if (!why) return { ok: false as const, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      await tx.prdMixing.update({ where: { id }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true as const };
  }

  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, isoDay(m.mixing_date));
      const c = await check(tx, asInput(m), true, id);
      if (!c.ok) throw new Refused({ _form: `Belum bisa diposting: ${firstError(c.errors)}` });
      const done = await tx.prdMixing.updateMany({ where: { id, status: "Draft" }, data: { status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });

      const source = { docTypeId: await docTypeId(tx, "prd_mixing"), docId: id, no: m.mixing_no };
      const date = c.data.mixing_date;
      const common = { date, source, actorId };
      const moves: ValueMove[] = [];
      const costs: (CostCharge | null)[] = [];

      // Each input leaves at its value and, Mixing being the Unit's first process, pays gram × its locked rate (P370).
      const taken: { bucketId: number; lotId: number; qty: number; grams: number; value: number; cost: number; rateVersionId: number; routingId: number | null }[] = [];
      for (const t of c.taken) {
        const out = await consumeBucket(tx, { bucketId: t.bucket_id, baseQty: t.qty, ...common });
        const grams = await gramsOf(tx, { lotId: out.lotId, itemId: out.itemId, qty: t.qty });
        const locked = await lockRateVersion(tx, { lotId: out.lotId, partaiId: out.partaiId, actorId });
        const cost = await chargeUnit(tx, { unitId: c.data.unit_id, stepId: c.step.id, rateVersionId: locked.rateVersionId, lotId: out.lotId, partaiId: out.partaiId, grams, isRework: out.qcCheckId != null, date });
        costs.push(cost.charge);
        moves.push({ itemId: out.itemId, amount: -out.value });
        taken.push({ bucketId: t.bucket_id, lotId: out.lotId, qty: t.qty, grams: grams.toNumber(), value: out.value, cost: cost.amount, ...locked });
      }
      let auxValue = 0;
      for (const a of c.aux) {
        const used = await consumeBucket(tx, { bucketId: a.bucket_id, baseQty: a.qty, ...common });
        await tx.prdAuxUse.update({ where: { id: m.aux.find((x) => x.line_no === a.line_no)!.id }, data: { base_cost_amount: used.value } });
        moves.push({ itemId: used.itemId, amount: -used.value });
        auxValue += used.value;
      }

      // One pool for the whole document (MX8, P370).
      const total = taken.reduce((x, t) => x + t.value + t.cost, 0) + auxValue;
      const flagged = c.outputs.map((o) => ({ ...o, isBjl: c.items.get(o.item_id)!.is_bjl }));
      const share = shareModal(total, flagged);
      // Every output is numbered from the input that gave the most gram (T7), the first of them on a tie.
      const parent = taken.reduce((a, b) => (b.grams > a.grams ? b : a));
      const weights = taken.map((t) => t.grams);
      for (const [i, o] of flagged.entries()) {
        const made = await registerDerivedStock(tx, { parentLotId: parent.lotId, itemId: o.item_id, ...common });
        await recordTrackingInfo(tx, { lotId: made.id, grams: o.grams, form: c.items.get(o.item_id)!.base_uom.uom_label === GRAM_UOM ? "Bulk" : "Piece", rateVersionId: parent.rateVersionId, routingId: parent.routingId, actorId });
        // Outputs carry no No. Job (P240); they wait in the next process, Job Order.
        const placed = await produceIntoBucket(tx, { lotId: made.id, itemId: o.item_id, unitId: c.data.unit_id, afterStepId: c.step.id, partaiId: c.data.partai_id, jobId: null, baseQty: o.qty, value: share.values[i], ...common });
        // Every output comes from every input, shared by the inputs' gram.
        const qtys = shareQty(o.qty, weights);
        const values = shareByWeight(share.values[i], weights);
        for (const [k, t] of taken.entries()) await linkTracking(tx, { fromBucketId: t.bucketId, fromLotId: t.lotId, toLotId: made.id, qty: qtys[k], value: values[k], source });
        await tx.prdMixingOutput.update({ where: { mixing_id_line_no: { mixing_id: id, line_no: o.line_no } }, data: { is_bjl: o.isBjl, tracking_id: made.id, tracking_no: made.no, base_cost_amount: share.values[i], to_bucket_id: placed.bucketId } });
        moves.push({ itemId: o.item_id, amount: share.values[i] });
      }
      // What was taken, as taken: a Job's contents are read again at Posting.
      await tx.prdMixingInput.deleteMany({ where: { mixing_id: id } });
      await tx.prdMixingInput.createMany({
        data: c.taken.map((x, k) => ({ mixing_id: id, line_no: x.line_no, job_id: x.job_id, bucket_id: x.bucket_id, base_qty: x.qty, grams: taken[k].grams, base_cost_amount: taken[k].value, base_process_amount: taken[k].cost })),
      });

      await postToErp(tx, { source, docTable: "prd_mixing", date, description: `${m.mixing_no} · Mixing ${c.unit.unit_label}`, moves, costs, scrap: share.scrap, actorId });
      await tx.prdMixing.update({
        where: { id },
        data: {
          grams: taken.reduce((x, t) => x + t.grams, 0),
          base_input_amount: taken.reduce((x, t) => x + t.value, 0),
          base_process_amount: taken.reduce((x, t) => x + t.cost, 0),
          base_aux_amount: auxValue,
          base_scrap_amount: share.scrap,
        },
      });
      await audit(tx, id, "UPDATE", "post", actorId);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type MixingListRow = { id: number; no: string; date: string; status: ProdDocStatus; unitLabel: string; unitName: string; partaiNo: string | null; lines: number; grams: number };

/** The buckets a Draft names: *Ada di Draft* in the Workspace. */
export async function mixingDraftBucketIds(): Promise<number[]> {
  return (await prisma.prdMixingInput.findMany({ where: { mixing: { status: "Draft" } }, select: { bucket_id: true } })).map((r) => r.bucket_id);
}

/** The Draft that already takes this Job, so opening the Job again opens it. */
export async function mixingDraftOfJob(jobId: number): Promise<number | null> {
  return (await prisma.prdMixingInput.findFirst({ where: { job_id: jobId, mixing: { status: "Draft" } }, select: { mixing_id: true } }))?.mixing_id ?? null;
}

export async function mixingUnitId(id: number): Promise<number | null> {
  return (await prisma.prdMixing.findUnique({ where: { id }, select: { unit_id: true } }))?.unit_id ?? null;
}

/** `units`: the actor's Units, or null for all (P260). */
export async function listMixings(units: number[] | null = null): Promise<MixingListRow[]> {
  const rows = await prisma.prdMixing.findMany({
    where: units ? { unit_id: { in: units } } : undefined,
    orderBy: [{ mixing_date: "desc" }, { id: "desc" }],
    include: { unit: true, partai: { select: { partai_no: true } }, outputs: { select: { grams: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.mixing_no,
    date: isoDay(r.mixing_date),
    status: r.status as ProdDocStatus,
    unitLabel: r.unit.unit_label,
    unitName: r.unit.unit_name,
    partaiNo: r.partai?.partai_no ?? null,
    lines: r.outputs.length,
    grams: r.status === "Posted" ? r.grams.toNumber() : r.outputs.reduce((a, o) => a + o.grams.toNumber(), 0),
  }));
}

export type MixingView = {
  id: number;
  no: string;
  date: string;
  status: ProdDocStatus;
  unitId: number;
  unitLabel: string;
  unitName: string;
  partaiNo: string | null;
  note: string | null;
  reason: string | null;
  jobNos: Record<number, string>;
  /** What it takes: stored figures once posted. */
  inputs: { bucketId: number; jobId: number | null; qty: number; grams: number }[];
  outputs: { itemId: number; grams: number; isBjl: boolean; trackingNo: string | null }[];
  aux: { bucketId: number; qty: number }[];
  employeeIds: number[];
};

export async function getMixing(id: number): Promise<MixingView | null> {
  const m = await prisma.prdMixing.findUnique({
    where: { id },
    include: { unit: true, partai: { select: { partai_no: true } }, inputs: { orderBy: { line_no: "asc" } }, outputs: { orderBy: { line_no: "asc" } }, aux: { orderBy: { line_no: "asc" } }, employees: true },
  });
  if (!m) return null;
  const jobs = await jobsByIds(m.inputs.flatMap((i) => (i.job_id ? [i.job_id] : [])));
  return {
    id: m.id,
    no: m.mixing_no,
    date: isoDay(m.mixing_date),
    status: m.status as ProdDocStatus,
    unitId: m.unit_id,
    unitLabel: m.unit.unit_label,
    unitName: m.unit.unit_name,
    partaiNo: m.partai?.partai_no ?? null,
    note: m.note,
    reason: m.status_reason,
    jobNos: Object.fromEntries([...jobs].map(([k, v]) => [k, v.no])),
    inputs: m.inputs.map((i) => ({ bucketId: i.bucket_id, jobId: i.job_id, qty: i.base_qty.toNumber(), grams: i.grams.toNumber() })),
    outputs: m.outputs.map((o) => ({ itemId: o.item_id, grams: o.grams.toNumber(), isBjl: o.is_bjl, trackingNo: o.tracking_no })),
    aux: m.aux.map((a) => ({ bucketId: a.bucket_id, qty: a.base_qty.toNumber() })),
    employeeIds: m.employees.map((e) => e.employee_id),
  };
}

export type MixingOptions = {
  units: { id: number; label: string; name: string }[];
  inputs: BucketOption[];
  aux: BucketOption[];
  items: { id: number; label: string; name: string; uomLabel: string; isBjl: boolean }[];
  employees: { id: number; label: string; name: string }[];
};

export async function mixingOptions(keep: number[] = []): Promise<MixingOptions> {
  const units = await prisma.connectRefUnit.findMany({ where: { steps: { some: { process: "Mixing" } }, status: "Active" }, orderBy: { unit_label: "asc" } });
  const ids = units.map((u) => u.id);
  const [inputs, aux, items, employees] = await Promise.all([
    persiapanOptions(ids, keep, prisma, "Mixing"),
    auxOptions(ids, keep),
    prisma.connectMItem.findMany({ where: { item_type: "Barang", track_stock: true, status: "Active" }, orderBy: { item_label: "asc" }, include: { base_uom: true } }),
    prisma.mEmployee.findMany({ where: { status: "Active" }, orderBy: { employee_name: "asc" }, select: { id: true, employee_label: true, employee_name: true } }),
  ]);
  return {
    units: units.map((u) => ({ id: u.id, label: u.unit_label, name: u.unit_name })),
    inputs,
    aux,
    items: items.map((i) => ({ id: i.id, label: i.item_label, name: i.item_name, uomLabel: i.base_uom.uom_label, isBjl: i.is_bjl })),
    employees: employees.map((e) => ({ id: e.id, label: e.employee_label, name: e.employee_name })),
  };
}

export async function mixingNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdMixing.findMany({ where: { id: { in: ids } }, select: { id: true, mixing_no: true } });
  return new Map(rows.map((r) => [r.id, r.mixing_no]));
}
