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
import {
  type CostCharge,
  availableBuckets,
  consumeBucket,
  jobsByIds,
  partaiNosByIds,
  unitStepsOf,
  type BucketView,
  gramsOf,
  linkTracking,
  lockRateVersion,
  produceIntoBucket,
  chargeUnit,
  recordTrackingInfo,
  registerAssembledStock,
} from "./production-ledger";
import { PACKING_WORKFLOW } from "./production-execution-workflow";
import { prodDocTransitionAllowed, type ProdDocAction, type ProdDocStatus } from "./production-doc-workflow";

/**
 * Packing (P375, PK1–PK8; `Moulding-Packing-Plan.md` §5), Pola Hasil (P376). At a Unit's
 * Packing process each line is **one finished good**: an item, a quantity typed in its base
 * unit, and the inputs it was made from — a Job taken whole, a No. Stok without one in part
 * (W96). No BoM, piece or CAIQ. Partai may mix within a document (PK4). **Each line is one
 * pool**: its inputs' value + the Unit rate on their gram (Packing is its Unit's one process,
 * P370) + its share of the document's bahan penolong by gram. It becomes a new No. Stok
 * `PCK-<ddmmyy>-<nnn>` in Stand By without a Job, linked only to its own inputs; its partai is
 * the inputs' when they share one, else none.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type PackingTakeInput = { job_id: number | null; bucket_id: number | null; qty: number | string };
export type PackingLineInput = { item_id: number | null; qty: number | string; inputs: PackingTakeInput[] };
export type PackingInput = { unit_id: number | null; packing_date: string; note: string; lines: PackingLineInput[]; aux: AuxInput[] };
export type PackingResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };

const GRAM_UOM = "GR";

type Take = { seq: number; job_id: number | null; bucket_id: number; qty: number; bucket: BucketView };

async function check(db: Db, input: PackingInput, strict: boolean, selfId: number | null = null) {
  const errors: Record<string, string> = {};
  const unitId = Number(input.unit_id) || null;
  const unit = unitId ? await db.connectRefUnit.findUnique({ where: { id: unitId } }) : null;
  const step = unit ? (await unitStepsOf(db, unit.id)).find((x) => x.process === "Packing") : null;
  if (!unit) errors.unit_id = "Pilih Unit.";
  else if (!step) errors.unit_id = `${unit.unit_label} tidak punya proses Packing.`;
  else if (unit.status !== "Active") errors.unit_id = `Unit ${unit.unit_label} nonaktif.`;
  if (!DAY.test(input.packing_date)) errors.packing_date = "Isi tanggal.";

  const held = unitId && step ? (await availableBuckets({ unitIds: [unitId], stage: "Working" }, db)).filter((b) => b.stepId === step.id && !b.auxiliary && b.qty > 0) : [];
  const rawLines = Array.isArray(input.lines) ? input.lines : [];
  if (!rawLines.length) errors._lines = "Isi minimal satu barang jadi.";
  const items = new Map(
    (
      await db.connectMItem.findMany({
        where: { id: { in: rawLines.flatMap((l) => (l.item_id ? [Number(l.item_id)] : [])) } },
        select: { id: true, item_label: true, item_type: true, track_stock: true, status: true, is_bjl: true, base_uom: { select: { uom_label: true } } },
      })
    ).map((r) => [r.id, r])
  );

  const seenJobs = new Set<number>();
  const takenOf = new Map<number, number>(); // loose bucket → units taken across lines
  const lines: { line_no: number; item_id: number; qty: number; takes: Take[] }[] = [];
  for (const [li, l] of rawLines.entries()) {
    const k = (f: string) => `lines.${li}.${f}`;
    const item = items.get(Number(l.item_id));
    const qty = parseQty(l.qty);
    if (!item) errors[k("item_id")] = "Pilih barang jadi.";
    else if (item.item_type !== "Barang" || !item.track_stock || item.status !== "Active") errors[k("item_id")] = `${item.item_label} bukan Barang aktif dengan Kelola Stok.`;
    if (!(qty > 0)) errors[k("qty")] = "Isi qty lebih dari 0.";
    else if (!fourDecimals(qty)) errors[k("qty")] = "Paling banyak 4 angka desimal.";

    const takes: Take[] = [];
    const rawIn = Array.isArray(l.inputs) ? l.inputs : [];
    if (strict && !rawIn.length) errors[k("inputs")] = "Pilih input barang jadi ini.";
    for (const [i, it] of rawIn.entries()) {
      const ik = (f: string) => `lines.${li}.inputs.${i}.${f}`;
      const jobId = Number(it.job_id) || null;
      if (jobId) {
        const job = (await jobsByIds([jobId], db)).get(jobId);
        const rows = held.filter((b) => b.jobId === jobId).sort((x, y) => x.lotNo.localeCompare(y.lotNo));
        const twin = job && !strict ? await db.prdPackingInput.findFirst({ where: { job_id: jobId, packing: { status: "Draft", ...(selfId ? { id: { not: selfId } } : {}) } }, select: { packing: { select: { packing_no: true } } } }) : null;
        if (!job) errors[ik("job_id")] = "No. Job tidak ditemukan.";
        else if (seenJobs.has(jobId)) errors[ik("job_id")] = `No. Job ${job.no} dipilih lebih dari sekali.`;
        else if (!rows.length) errors[ik("job_id")] = `No. Job ${job.no} tidak ada di proses Packing unit ini.`;
        else if (twin) errors[ik("job_id")] = `No. Job ${job.no} sudah ada di Draft ${twin.packing.packing_no}.`;
        else {
          seenJobs.add(jobId);
          // A Job is taken whole (W96).
          for (const b of rows) takes.push({ seq: takes.length + 1, job_id: jobId, bucket_id: b.id, qty: b.qty, bucket: b });
        }
      } else {
        const bucket = held.find((b) => b.id === Number(it.bucket_id)) ?? null;
        const q = parseQty(it.qty);
        const before = bucket ? (takenOf.get(bucket.id) ?? 0) : 0;
        if (!bucket) errors[ik("bucket_id")] = "Pilih barang dari proses Packing unit ini.";
        else if (bucket.jobId) errors[ik("bucket_id")] = `No. Stok ${bucket.lotNo} ada di No. Job ${bucket.jobNo}: Packing mengambil Job itu utuh.`;
        else if (takes.some((t) => t.bucket_id === bucket.id)) errors[ik("bucket_id")] = `No. Stok ${bucket.lotNo} dipilih lebih dari sekali di baris ini.`;
        else if (!(q > 0)) errors[ik("qty")] = "Isi jumlah yang diambil.";
        else if (!fourDecimals(q)) errors[ik("qty")] = "Paling banyak 4 angka desimal.";
        else if (before + units(q) > units(bucket.qty)) errors[ik("qty")] = `Melebihi saldo (${bucket.qty} ${bucket.uomLabel}).`;
        else {
          takenOf.set(bucket.id, before + units(q));
          takes.push({ seq: takes.length + 1, job_id: null, bucket_id: bucket.id, qty: fromUnits(units(q)), bucket });
        }
      }
    }
    // An item held in gram is its gram: its quantity is what its inputs weigh (PK6).
    const grams = takes.reduce((a, t) => a + t.qty * (t.bucket.gramsEach ?? NaN), 0);
    if (strict && item && item.base_uom.uom_label === GRAM_UOM && takes.length && units(qty) !== units(grams)) errors[k("qty")] = `${item.item_label} disimpan dalam gram: qty harus sama dengan gram inputnya (${fromUnits(units(grams))} g).`;
    if (item && qty > 0) lines.push({ line_no: lines.length + 1, item_id: item.id, qty: fromUnits(units(qty)), takes });
  }

  const aux = await checkAuxLines(input.aux, unitId, errors, db);
  if (Object.keys(errors).length) return { ok: false as const, errors };
  return {
    ok: true as const,
    data: { unit_id: unitId!, packing_date: asDate(input.packing_date), note: text(input.note) },
    unit: unit!,
    step: step!,
    lines,
    aux,
    items,
  };
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "prd_packing", row_id: id, action, event, by } });
}

async function nextNo(tx: Prisma.TransactionClient, series: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
  const row = await tx.prdPacking.findFirst({ where: { packing_no: { startsWith: series } }, orderBy: { packing_no: "desc" }, select: { packing_no: true } });
  return nextDailyNumber(series, row?.packing_no ?? null);
}

type Checked = Extract<Awaited<ReturnType<typeof check>>, { ok: true }>;
const rowsOf = (c: Checked) => ({
  lines: { create: c.lines.map((l) => ({ line_no: l.line_no, item_id: l.item_id, base_qty: l.qty })) },
  inputs: { create: c.lines.flatMap((l) => l.takes.map((t) => ({ line_no: l.line_no, seq: t.seq, job_id: t.job_id, bucket_id: t.bucket_id, base_qty: t.qty }))) },
  aux: { create: c.aux.map(({ line_no, bucket_id, qty }) => ({ line_no, bucket_id, base_qty: qty })) },
});

export async function createPacking(input: PackingInput, actorId: number): Promise<PackingResult> {
  const c = await check(prisma, input, false);
  if (!c.ok) return c;
  const made = await prisma.$transaction(async (tx) => {
    const row = await tx.prdPacking.create({ data: { ...c.data, packing_no: await nextNo(tx, unitSeries("PCK", c.unit.unit_label, c.data.packing_date)), created_by: actorId, ...rowsOf(c) } });
    await audit(tx, row.id, "TAMBAH", "create", actorId);
    return row;
  });
  return { ok: true, id: made.id, no: made.packing_no };
}

export async function updatePacking(id: number, input: PackingInput, actorId: number): Promise<PackingResult> {
  const current = await prisma.prdPacking.findUnique({ where: { id }, select: { status: true, packing_no: true } });
  if (!current) return { ok: false, errors: { _form: "Dokumen tidak ditemukan." } };
  if (current.status !== "Draft") return { ok: false, errors: { _form: "Hanya Draft yang dapat diubah." } };
  const c = await check(prisma, input, false, id);
  if (!c.ok) return c;
  const no = await prisma.$transaction(async (tx) => {
    const series = unitSeries("PCK", c.unit.unit_label, c.data.packing_date);
    const packing_no = current.packing_no.startsWith(series) ? current.packing_no : await nextNo(tx, series);
    await tx.prdPackingInput.deleteMany({ where: { packing_id: id } });
    await tx.prdPackingLine.deleteMany({ where: { packing_id: id } });
    await tx.prdAuxUse.deleteMany({ where: { packing_id: id } });
    await tx.prdPacking.update({ where: { id }, data: { ...c.data, packing_no, updated_by: actorId, ...rowsOf(c) } });
    await audit(tx, id, "UPDATE", "edit", actorId);
    return packing_no;
  });
  return { ok: true, id, no };
}

type Stored = Prisma.PrdPackingGetPayload<{ include: { lines: true; inputs: true; aux: true } }>;

/** The stored Draft as its form sent it: a Job once per line, whole; a loose No. Stok with what it takes. */
const asInput = (p: Stored): PackingInput => ({
  unit_id: p.unit_id,
  packing_date: isoDay(p.packing_date),
  note: p.note ?? "",
  lines: [...p.lines]
    .sort((x, y) => x.line_no - y.line_no)
    .map((l) => {
      const jobs = new Set<number>();
      return {
        item_id: l.item_id,
        qty: l.base_qty.toString(),
        inputs: p.inputs
          .filter((i) => i.line_no === l.line_no)
          .sort((x, y) => x.seq - y.seq)
          .flatMap((i): PackingTakeInput[] => {
            if (!i.job_id) return [{ job_id: null, bucket_id: i.bucket_id, qty: i.base_qty.toString() }];
            if (jobs.has(i.job_id)) return [];
            jobs.add(i.job_id);
            return [{ job_id: i.job_id, bucket_id: null, qty: "" }];
          }),
      };
    }),
  aux: [...p.aux].sort((x, y) => x.line_no - y.line_no).map((a) => ({ bucket_id: a.bucket_id, qty: a.base_qty.toString() })),
});

export async function transitionPacking(id: number, action: ProdDocAction, actorId: number, reason?: string) {
  const p = await prisma.prdPacking.findUnique({ where: { id }, include: { lines: true, inputs: true, aux: true } });
  if (!p) return { ok: false as const, errors: { _form: "Dokumen tidak ditemukan." } };
  if (!prodDocTransitionAllowed(PACKING_WORKFLOW, action, p.status as ProdDocStatus)) return { ok: false as const, errors: { _form: "Status dokumen sudah berubah. Muat ulang." } };

  if (action === "cancel") {
    const why = text(reason);
    if (!why) return { ok: false as const, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      await tx.prdPacking.update({ where: { id }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true as const };
  }

  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdProductionPeriod(tx, isoDay(p.packing_date));
      const c = await check(tx, asInput(p), true, id);
      if (!c.ok) throw new Refused({ _form: `Belum bisa diposting: ${firstError(c.errors)}` });
      const done = await tx.prdPacking.updateMany({ where: { id, status: "Draft" }, data: { status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });

      const source = { docTypeId: await docTypeId(tx, "prd_packing"), docId: id, no: p.packing_no };
      const date = c.data.packing_date;
      const common = { date, source, actorId };
      const moves: ValueMove[] = [];
      const costs: (CostCharge | null)[] = [];

      // Every input leaves at its value and, Packing being its Unit's one process, pays gram × its locked rate (P370).
      type Taken = { lineNo: number; seq: number; bucketId: number; lotId: number; partaiId: number | null; qty: number; grams: number; value: number; cost: number; rateVersionId: number; routingId: number | null };
      const taken: Taken[] = [];
      for (const l of c.lines) {
        for (const t of l.takes) {
          const out = await consumeBucket(tx, { bucketId: t.bucket_id, baseQty: t.qty, ...common });
          const grams = await gramsOf(tx, { lotId: out.lotId, itemId: out.itemId, qty: t.qty });
          const locked = await lockRateVersion(tx, { lotId: out.lotId, partaiId: out.partaiId, actorId });
          const cost = await chargeUnit(tx, { unitId: c.data.unit_id, stepId: c.step.id, rateVersionId: locked.rateVersionId, lotId: out.lotId, partaiId: out.partaiId, grams, isRework: out.qcCheckId != null, date });
          costs.push(cost.charge);
          moves.push({ itemId: out.itemId, amount: -out.value });
          taken.push({ lineNo: l.line_no, seq: t.seq, bucketId: t.bucket_id, lotId: out.lotId, partaiId: out.partaiId, qty: t.qty, grams: grams.toNumber(), value: out.value, cost: cost.amount, ...locked });
        }
      }
      let auxValue = 0;
      for (const a of c.aux) {
        const used = await consumeBucket(tx, { bucketId: a.bucket_id, baseQty: a.qty, ...common });
        await tx.prdAuxUse.update({ where: { id: p.aux.find((x) => x.line_no === a.line_no)!.id }, data: { base_cost_amount: used.value } });
        moves.push({ itemId: used.itemId, amount: -used.value });
        auxValue += used.value;
      }

      const ofLine = (n: number) => taken.filter((t) => t.lineNo === n);
      const lineGrams = c.lines.map((l) => ofLine(l.line_no).reduce((a, t) => a + t.grams, 0));
      // Bahan penolong belongs to the whole document: shared over the lines by gram (PK7).
      const auxShares = shareByWeight(auxValue, lineGrams);
      let scrap = 0;
      for (const [i, l] of c.lines.entries()) {
        const ins = ofLine(l.line_no);
        const item = c.items.get(l.item_id)!;
        // Each line is one pool, its finished good the one output (P370).
        const share = shareModal(ins.reduce((a, t) => a + t.value + t.cost, 0) + auxShares[i], [{ grams: lineGrams[i], isBjl: item.is_bjl }]);
        scrap += share.scrap;
        const value = share.values[0];
        const partais = new Set(ins.map((t) => t.partaiId));
        const partaiId = partais.size === 1 ? ins[0].partaiId : null;
        const made = await registerAssembledStock(tx, { prefix: "PCK", itemId: l.item_id, ...common });
        await recordTrackingInfo(tx, { lotId: made.id, grams: lineGrams[i], form: item.base_uom.uom_label === GRAM_UOM ? "Bulk" : "Piece", rateVersionId: ins[0].rateVersionId, routingId: ins[0].routingId, actorId });
        // Stand By (or QC Check) without a Job; the next Push gives it one (W92).
        const placed = await produceIntoBucket(tx, { lotId: made.id, itemId: l.item_id, unitId: c.data.unit_id, afterStepId: c.step.id, partaiId, jobId: null, baseQty: l.qty, value, ...common });
        // Linked only to its own line's inputs (PK3), shared by their gram.
        const weights = ins.map((t) => t.grams);
        const qtys = shareQty(l.qty, weights);
        const values = shareByWeight(value, weights);
        for (const [k, t] of ins.entries()) await linkTracking(tx, { fromBucketId: t.bucketId, fromLotId: t.lotId, toLotId: made.id, qty: qtys[k], value: values[k], source });
        await tx.prdPackingLine.update({
          where: { packing_id_line_no: { packing_id: id, line_no: l.line_no } },
          data: { grams: lineGrams[i], is_bjl: item.is_bjl, partai_id: partaiId, tracking_id: made.id, tracking_no: made.no, base_cost_amount: value, to_bucket_id: placed.bucketId },
        });
        moves.push({ itemId: l.item_id, amount: value });
      }
      // What was taken, as taken: a Job's contents are read again at Posting.
      await tx.prdPackingInput.deleteMany({ where: { packing_id: id } });
      await tx.prdPackingInput.createMany({
        data: taken.map((t) => ({ packing_id: id, line_no: t.lineNo, seq: t.seq, job_id: c.lines.find((l) => l.line_no === t.lineNo)!.takes.find((x) => x.seq === t.seq)!.job_id, bucket_id: t.bucketId, base_qty: t.qty, grams: t.grams, base_cost_amount: t.value, base_process_amount: t.cost })),
      });

      await postToErp(tx, { source, docTable: "prd_packing", date, description: `${p.packing_no} · Packing ${c.unit.unit_label}`, moves, costs, scrap, actorId });
      await tx.prdPacking.update({
        where: { id },
        data: {
          grams: lineGrams.reduce((a, g) => a + g, 0),
          base_input_amount: taken.reduce((x, t) => x + t.value, 0),
          base_process_amount: taken.reduce((x, t) => x + t.cost, 0),
          base_aux_amount: auxValue,
          base_scrap_amount: scrap,
        },
      });
      await audit(tx, id, "UPDATE", "post", actorId);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type PackingListRow = { id: number; no: string; date: string; status: ProdDocStatus; unitLabel: string; unitName: string; lines: number; qty: number; grams: number };

/** The buckets a Draft names: *Ada di Draft* in the Workspace. */
export async function packingDraftBucketIds(): Promise<number[]> {
  return (await prisma.prdPackingInput.findMany({ where: { packing: { status: "Draft" } }, select: { bucket_id: true } })).map((r) => r.bucket_id);
}

/** The Draft that already takes this Job, so opening the Job again opens it. */
export async function packingDraftOfJob(jobId: number): Promise<number | null> {
  return (await prisma.prdPackingInput.findFirst({ where: { job_id: jobId, packing: { status: "Draft" } }, select: { packing_id: true } }))?.packing_id ?? null;
}

export async function packingUnitId(id: number): Promise<number | null> {
  return (await prisma.prdPacking.findUnique({ where: { id }, select: { unit_id: true } }))?.unit_id ?? null;
}

/** `units`: the actor's Units, or null for all (P260). */
export async function listPackings(units: number[] | null = null): Promise<PackingListRow[]> {
  const rows = await prisma.prdPacking.findMany({
    where: units ? { unit_id: { in: units } } : undefined,
    orderBy: [{ packing_date: "desc" }, { id: "desc" }],
    include: { unit: true, lines: { select: { base_qty: true } }, inputs: { select: { grams: true, base_qty: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.packing_no,
    date: isoDay(r.packing_date),
    status: r.status as ProdDocStatus,
    unitLabel: r.unit.unit_label,
    unitName: r.unit.unit_name,
    lines: r.lines.length,
    qty: r.lines.reduce((a, l) => a + l.base_qty.toNumber(), 0),
    grams: r.grams.toNumber(),
  }));
}

export type PackingView = {
  id: number;
  no: string;
  date: string;
  status: ProdDocStatus;
  unitId: number;
  unitLabel: string;
  unitName: string;
  note: string | null;
  reason: string | null;
  jobNos: Record<number, string>;
  lines: { lineNo: number; itemId: number; qty: number; grams: number; isBjl: boolean; trackingNo: string | null; partaiNo: string | null; inputs: { bucketId: number; jobId: number | null; qty: number; grams: number }[] }[];
  aux: { bucketId: number; qty: number }[];
};

export async function getPacking(id: number): Promise<PackingView | null> {
  const p = await prisma.prdPacking.findUnique({
    where: { id },
    include: { unit: true, lines: { orderBy: { line_no: "asc" } }, inputs: { orderBy: [{ line_no: "asc" }, { seq: "asc" }] }, aux: { orderBy: { line_no: "asc" } } },
  });
  if (!p) return null;
  const [jobs, partais] = await Promise.all([
    jobsByIds(p.inputs.flatMap((i) => (i.job_id ? [i.job_id] : []))),
    partaiNosByIds(p.lines.flatMap((l) => (l.partai_id ? [l.partai_id] : []))),
  ]);
  return {
    id: p.id,
    no: p.packing_no,
    date: isoDay(p.packing_date),
    status: p.status as ProdDocStatus,
    unitId: p.unit_id,
    unitLabel: p.unit.unit_label,
    unitName: p.unit.unit_name,
    note: p.note,
    reason: p.status_reason,
    jobNos: Object.fromEntries([...jobs].map(([k, v]) => [k, v.no])),
    lines: p.lines.map((l) => ({
      lineNo: l.line_no,
      itemId: l.item_id,
      qty: l.base_qty.toNumber(),
      grams: l.grams.toNumber(),
      isBjl: l.is_bjl,
      trackingNo: l.tracking_no,
      partaiNo: l.partai_id ? (partais.get(l.partai_id) ?? null) : null,
      inputs: p.inputs.filter((i) => i.line_no === l.line_no).map((i) => ({ bucketId: i.bucket_id, jobId: i.job_id, qty: i.base_qty.toNumber(), grams: i.grams.toNumber() })),
    })),
    aux: p.aux.map((a) => ({ bucketId: a.bucket_id, qty: a.base_qty.toNumber() })),
  };
}

export type PackingOptions = {
  units: { id: number; label: string; name: string }[];
  inputs: BucketOption[];
  aux: BucketOption[];
  items: { id: number; label: string; name: string; uomLabel: string; isBjl: boolean }[];
};

export async function packingOptions(keep: number[] = []): Promise<PackingOptions> {
  const units = await prisma.connectRefUnit.findMany({ where: { steps: { some: { process: "Packing" } }, status: "Active" }, orderBy: { unit_label: "asc" } });
  const ids = units.map((u) => u.id);
  const [inputs, aux, items] = await Promise.all([
    persiapanOptions(ids, keep, prisma, "Packing"),
    auxOptions(ids, keep),
    prisma.connectMItem.findMany({ where: { item_type: "Barang", track_stock: true, status: "Active" }, orderBy: { item_label: "asc" }, include: { base_uom: true } }),
  ]);
  return {
    units: units.map((u) => ({ id: u.id, label: u.unit_label, name: u.unit_name })),
    inputs,
    aux,
    items: items.map((i) => ({ id: i.id, label: i.item_label, name: i.item_name, uomLabel: i.base_uom.uom_label, isBjl: i.is_bjl })),
  };
}

export async function packingNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.prdPacking.findMany({ where: { id: { in: ids } }, select: { id: true, packing_no: true } });
  return new Map(rows.map((r) => [r.id, r.packing_no]));
}
