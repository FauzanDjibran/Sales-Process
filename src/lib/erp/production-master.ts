import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { parseList } from "./partner-shape";
import { routingInUse, routingsInUse, unitStepHasHistory } from "./production-usage";
import { lastUnitCostDate } from "./production-posting";
import {
  RATES_KEY,
  STEPS_KEY,
  STEP_PROCESSES,
  UNIT_STEPS_KEY,
  rateErrors,
  stepErrors,
  stepRuleErrors,
  unitStepRuleErrors,
  type RateDraft,
  type RouteUnit,
  type StepDraft,
  type StepProcess,
  type UnitStepDraft,
} from "./production-master-shape";

/**
 * The collections of the two production masters that own one — a Routing's
 * steps and a Standard Cost's rates (P225). Part of the record: edited on its
 * form's tab, saved with it in one transaction, as an Item's conversions are.
 *
 * A routing's steps are replaced as a whole on every save: nothing refers to a
 * step by id. A Standard Cost version is written once and never again (P226).
 */

// -------------------------------------------------------------------- reads

/** The Unit goods enter production at: the first step of the segment before the partai (W2). */
export async function firstProductionUnit(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<number | null> {
  const segment = await db.prdRouting.findFirst({
    where: { line_id: null, status: "Active" },
    select: { steps: { orderBy: { seq: "asc" }, take: 1, select: { unit_id: true } } },
  });
  return segment?.steps[0]?.unit_id ?? null;
}

export async function routingCollections(routingId: number): Promise<{ steps: StepDraft[] }> {
  const rows = await prisma.prdRoutingStep.findMany({ where: { routing_id: routingId }, orderBy: { seq: "asc" } });
  return {
    steps: rows.map((r) => ({
      id: r.id,
      key: `s${r.id}`,
      unit_id: r.unit_id,
      is_checkpoint: r.is_checkpoint,
      is_skippable: r.is_skippable,
    })),
  };
}

export async function rateCollections(versionId: number): Promise<{ rates: RateDraft[] }> {
  const rows = await prisma.prdRateVersionLine.findMany({ where: { rate_version_id: versionId }, orderBy: { id: "asc" } });
  return { rates: rows.map((r) => ({ id: r.id, key: `r${r.id}`, unit_id: r.unit_id, rate: r.rate.toString() })) };
}

// --------------------------------------------------------------- validation

type UnitInfo = RouteUnit & { unit_label: string; status: string };

async function unitsById(ids: number[]): Promise<Map<number, UnitInfo>> {
  const rows = await prisma.refUnit.findMany({
    where: { id: { in: ids } },
    select: { id: true, unit_label: true, status: true, workstation_id: true, steps: { select: { process: true } } },
  });
  return new Map(rows.map((r) => [r.id, { id: r.id, unit_label: r.unit_label, status: r.status, workstation_id: r.workstation_id, processes: r.steps.map((s) => s.process) }]));
}

export type RoutingCollections = { steps: (Omit<StepDraft, "key" | "id" | "unit_id"> & { unit_id: number })[] };

/** A step may keep an inactive Unit it already had; it may not pick one. */
async function stillOffered(routingId: number | null, unit: UnitInfo): Promise<boolean> {
  if (unit.status === "Active") return true;
  if (!routingId) return false;
  return (await prisma.prdRoutingStep.count({ where: { routing_id: routingId, unit_id: unit.id } })) > 0;
}

/**
 * One active routing per line, and one active segment before the partai (P347): a changed flow is a
 * new routing, the old one deactivated first; partai already running keep theirs. Older versions stay.
 */
export async function activeRoutingClash(lineId: number | null, routingId: number | null): Promise<string | null> {
  const other = await prisma.prdRouting.findFirst({
    where: { line_id: lineId, status: "Active", ...(routingId ? { id: { not: routingId } } : {}) },
    select: { routing_label: true },
  });
  if (!other) return null;
  return lineId
    ? `Line ini sudah punya routing aktif: ${other.routing_label}. Nonaktifkan dulu routing itu.`
    : `Segmen sebelum partai yang aktif: ${other.routing_label}. Nonaktifkan dulu segmen itu.`;
}

/** The last Unit of the segment before the partai, where every line's routing takes over: the same Unit in every version (P347). */
export async function segmentEnd(exceptRoutingId: number | null = null): Promise<RouteUnit | null> {
  const step = await prisma.prdRoutingStep.findFirst({
    where: { routing: { line_id: null, status: "Active", ...(exceptRoutingId ? { id: { not: exceptRoutingId } } : {}) } },
    orderBy: { seq: "desc" },
    select: { unit: { select: { id: true, workstation_id: true, steps: { select: { process: true } } } } },
  });
  return step ? { id: step.unit.id, workstation_id: step.unit.workstation_id, processes: step.unit.steps.map((s) => s.process) } : null;
}

/** A routing goods follow keeps its steps: a different order is a new routing (P227). */
async function changesUsedRouting(routingId: number | null, steps: RoutingCollections["steps"]): Promise<boolean> {
  if (!routingId || !(await routingInUse(routingId))) return false;
  const stored = await prisma.prdRoutingStep.findMany({ where: { routing_id: routingId }, orderBy: { seq: "asc" } });
  const shape = (s: RoutingCollections["steps"][number]) => [s.unit_id, s.is_checkpoint, s.is_skippable].join("|");
  return stored.map(shape).join(",") !== steps.map(shape).join(",");
}

export async function checkRoutingCollections(
  values: Record<string, unknown>,
  routingId: number | null
): Promise<{ errors: Record<string, string>; clean: RoutingCollections }> {
  const clean: RoutingCollections = { steps: [] };
  const list = parseList<Partial<StepDraft>>(values[STEPS_KEY]);
  if (list === null) return { errors: { [STEPS_KEY]: "Data langkah tidak terbaca." }, clean };

  const units = await unitsById(list.map((s) => Number(s.unit_id)).filter(Boolean));
  const problems: string[] = [];
  const taken: number[] = [];
  for (const [i, s] of list.entries()) {
    const found = stepErrors({ ...s, unit_id: Number(s.unit_id) || null }, taken);
    if (Object.keys(found).length) {
      problems.push(`Langkah ${i + 1}: ${Object.values(found)[0]}`);
      continue;
    }
    const unit = units.get(Number(s.unit_id));
    if (!unit) {
      problems.push(`Langkah ${i + 1}: unit tidak ditemukan.`);
      continue;
    }
    if (!(await stillOffered(routingId, unit))) {
      problems.push(`Langkah ${i + 1}: unit ${unit.unit_label} nonaktif.`);
      continue;
    }
    taken.push(unit.id);
    clean.steps.push({
      unit_id: unit.id,
      is_checkpoint: Boolean(s.is_checkpoint),
      is_skippable: Boolean(s.is_skippable),
    });
  }
  if (!problems.length) {
    const hasLine = Number(values.line_id) > 0;
    // shortcut: a segment saved after its lines is not rechecked against them; a used one is locked anyway.
    problems.push(...stepRuleErrors(clean.steps, hasLine, (id) => units.get(id), await segmentEnd(hasLine ? null : routingId)));
  }
  const errors: Record<string, string> = problems.length ? { [STEPS_KEY]: problems.join(" ") } : {};
  const clash = values.status === "Inactive" ? null : await activeRoutingClash(Number(values.line_id) || null, routingId);
  if (clash) errors.status = clash;
  if (!problems.length && (await changesUsedRouting(routingId, clean.steps))) {
    errors[STEPS_KEY] = "Routing ini sudah dipakai: langkahnya tidak dapat diubah. Buat routing baru untuk line ini.";
  }
  return { errors, clean };
}

export type RateCollections = { rates: { unit_id: number; rate: string }[] };

const dmy = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");

/**
 * A new version begins after the latest one and after the last day a Unit's rate was charged, so a
 * posting already made never falls under a version it did not use (Line-Rate-Plan §3.3).
 */
async function effectiveFromError(raw: unknown): Promise<string | null> {
  // An empty or unreadable date is the registry's own required-field error.
  const day = String(raw ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T00:00:00Z`);
  const [latest, charged] = await Promise.all([
    prisma.prdRateVersion.findFirst({ orderBy: { effective_from: "desc" }, select: { rate_label: true, effective_from: true } }),
    lastUnitCostDate(prisma),
  ]);
  if (latest && date <= latest.effective_from) return `Harus sesudah ${dmy(latest.effective_from)}, tanggal berlaku ${latest.rate_label}.`;
  if (charged && date <= charged) return `Harus sesudah ${dmy(charged)}: biaya unit sudah diposting sampai tanggal itu.`;
  return null;
}

export async function checkRateCollections(
  values: Record<string, unknown>
): Promise<{ errors: Record<string, string>; clean: RateCollections }> {
  const clean: RateCollections = { rates: [] };
  const list = parseList<Partial<RateDraft>>(values[RATES_KEY]);
  if (list === null) return { errors: { [RATES_KEY]: "Data rate tidak terbaca." }, clean };

  const unitRows = await prisma.refUnit.findMany({
    where: { id: { in: list.map((r) => Number(r.unit_id)).filter(Boolean) } },
    select: { id: true, unit_label: true, status: true },
  });
  const unitsFound = new Map(unitRows.map((u) => [u.id, u]));
  const problems: string[] = [];
  const taken: number[] = [];
  for (const [i, r] of list.entries()) {
    const found = rateErrors({ ...r, unit_id: Number(r.unit_id) || null }, taken);
    if (Object.keys(found).length) {
      problems.push(`Rate ${i + 1}: ${Object.values(found)[0]}`);
      continue;
    }
    const unit = unitsFound.get(Number(r.unit_id));
    if (!unit) {
      problems.push(`Rate ${i + 1}: unit tidak ditemukan.`);
      continue;
    }
    if (unit.status !== "Active") {
      problems.push(`Rate ${i + 1}: unit ${unit.unit_label} nonaktif.`);
      continue;
    }
    taken.push(unit.id);
    clean.rates.push({ unit_id: unit.id, rate: String(r.rate).trim() });
  }
  const errors: Record<string, string> = problems.length ? { [RATES_KEY]: problems.join(" ") } : {};
  const dateError = await effectiveFromError(values.effective_from);
  if (dateError) errors.effective_from = dateError;
  return { errors, clean };
}

// ------------------------------------------------------------ unit steps

export async function unitCollections(unitId: number): Promise<{ unit_steps: UnitStepDraft[] }> {
  const rows = await prisma.refUnitStep.findMany({ where: { unit_id: unitId }, orderBy: { seq: "asc" } });
  return { unit_steps: rows.map((r) => ({ id: r.id, key: `u${r.id}`, process: r.process })) };
}

export type UnitCollections = { steps: { process: StepProcess }[] };

/** A step goods have waited at cannot be taken away. */
async function stepInUse(stepId: number): Promise<boolean> {
  return unitStepHasHistory(stepId);
}

export async function checkUnitCollections(
  values: Record<string, unknown>,
  unitId: number | null
): Promise<{ errors: Record<string, string>; clean: UnitCollections }> {
  const clean: UnitCollections = { steps: [] };
  const list = parseList<Partial<UnitStepDraft>>(values[UNIT_STEPS_KEY]);
  if (list === null) return { errors: { [UNIT_STEPS_KEY]: "Data proses tidak terbaca." }, clean };
  const valid = list.map((s) => ({ process: (STEP_PROCESSES as readonly string[]).includes(String(s.process)) ? (s.process as StepProcess) : null }));
  const problems = unitStepRuleErrors(valid);
  if (!problems.length && unitId) {
    // A process goods have passed, or a Standard Cost rates, stays: buckets and rates name its step.
    const stored = await prisma.refUnitStep.findMany({ where: { unit_id: unitId }, orderBy: { seq: "asc" } });
    const next = valid.map((s) => s.process);
    for (const row of stored) {
      if (!next.includes(row.process) && (await stepInUse(row.id))) problems.push(`Proses ${row.process} sudah dipakai barang atau Standard Cost: tidak dapat dihapus.`);
    }
  }
  // Produksi 1 holds each No. Stok whole: a Unit of the segment before the partai does no Job Order (P347).
  if (!problems.length && unitId && valid.some((s) => s.process === "JobOrder") && (await prisma.prdRoutingStep.count({ where: { unit_id: unitId, routing: { line_id: null } } })) > 0) {
    problems.push("Unit ini ada di segmen sebelum partai: proses Job Order tidak diizinkan di sana.");
  }
  if (!problems.length) clean.steps = valid.map((s) => ({ process: s.process! }));
  return { errors: problems.length ? { [UNIT_STEPS_KEY]: problems.join(" ") } : {}, clean };
}

/** Keeps the id of a process that stays (buckets and rates name it), moves the order, adds and removes the rest. */
export async function writeUnitCollections(tx: Prisma.TransactionClient, unitId: number, clean: UnitCollections): Promise<void> {
  const stored = await tx.refUnitStep.findMany({ where: { unit_id: unitId } });
  const keep = new Set(clean.steps.map((s) => s.process));
  const gone = stored.filter((r) => !keep.has(r.process)).map((r) => r.id);
  if (gone.length) await tx.refUnitStep.deleteMany({ where: { id: { in: gone } } });
  // Park the survivors out of the way so a reorder never meets its own unique (unit_id, seq).
  for (const r of stored.filter((x) => keep.has(x.process))) await tx.refUnitStep.update({ where: { id: r.id }, data: { seq: -r.id } });
  for (const [i, s] of clean.steps.entries()) {
    const row = stored.find((r) => r.process === s.process);
    if (row) await tx.refUnitStep.update({ where: { id: row.id }, data: { seq: i + 1 } });
    else await tx.refUnitStep.create({ data: { unit_id: unitId, seq: i + 1, process: s.process } });
  }
}

// --------------------------------------------------------------- page facts

/** Step counts and which routings are locked by the goods following them (P227). */
export async function routingFacts(): Promise<Map<number, { steps: number; locked: boolean }>> {
  const [steps, used] = await Promise.all([prisma.prdRoutingStep.groupBy({ by: ["routing_id"], _count: { _all: true } }), routingsInUse()]);
  const out = new Map<number, { steps: number; locked: boolean }>();
  for (const s of steps) out.set(s.routing_id, { steps: s._count._all, locked: used.has(s.routing_id) });
  return out;
}

/** The rows a Workstation or a Line lists on its page: its Units, its Routings. */
export async function unitsOfWorkstation(id: number) {
  const rows = await prisma.refUnit.findMany({ where: { workstation_id: id }, orderBy: { unit_label: "asc" } });
  return rows.map((r) => ({ id: r.id, label: r.unit_label, name: r.unit_name }));
}

export async function routingsOfLine(id: number) {
  const rows = await prisma.prdRouting.findMany({ where: { line_id: id }, orderBy: { routing_label: "asc" } });
  return rows.map((r) => ({ id: r.id, label: r.routing_label, name: r.routing_name }));
}

export async function unitCountsByWorkstation(): Promise<Map<number, number>> {
  const groups = await prisma.refUnit.groupBy({ by: ["workstation_id"], _count: { _all: true } });
  return new Map(groups.flatMap((g) => (g.workstation_id == null ? [] : [[g.workstation_id, g._count._all]])));
}

/** Units in the order goods meet them: the segment, then each line's routing, the rest after. */
export async function unitRoutingOrder(): Promise<Map<number, number>> {
  const steps = await prisma.prdRoutingStep.findMany({
    orderBy: [{ routing: { line_id: { sort: "asc", nulls: "first" } } }, { routing_id: "asc" }, { seq: "asc" }],
    select: { unit_id: true },
  });
  const order = new Map<number, number>();
  for (const s of steps) if (!order.has(s.unit_id)) order.set(s.unit_id, order.size);
  return order;
}

/** A copy of a routing's steps for a new routing; the source stays locked, the copy does not. */
export async function routingCopy(id: number) {
  const routing = await prisma.prdRouting.findUnique({ where: { id }, select: { line_id: true } });
  if (!routing) return null;
  const { steps } = await routingCollections(id);
  return { lineId: routing.line_id, steps: steps.map((s, i) => ({ ...s, id: undefined, key: `c${i}` })) };
}

/** The label of the version saving a new one would close. */
export async function activeRateVersion(): Promise<string | null> {
  const row = await prisma.prdRateVersion.findFirst({ where: { status: "Active" }, select: { rate_label: true } });
  return row?.rate_label ?? null;
}

/** Whether the Unit sits on any routing, so moving it changes that routing's moves. */
export async function unitOnRouting(id: number): Promise<boolean> {
  return (await prisma.prdRoutingStep.count({ where: { unit_id: id } })) > 0;
}

// ------------------------------------------------------------------- writes

export async function writeRoutingCollections(
  tx: Prisma.TransactionClient,
  routingId: number,
  clean: RoutingCollections
): Promise<void> {
  await tx.prdRoutingStep.deleteMany({ where: { routing_id: routingId } });
  if (clean.steps.length) {
    await tx.prdRoutingStep.createMany({ data: clean.steps.map((s, i) => ({ ...s, routing_id: routingId, seq: i + 1 })) });
  }
}

/** Writes a new version's rates, closes the active version and makes this one active. */
export async function writeRateCollections(
  tx: Prisma.TransactionClient,
  versionId: number,
  clean: RateCollections,
  actorId: number
): Promise<void> {
  if (clean.rates.length) {
    await tx.prdRateVersionLine.createMany({ data: clean.rates.map((r) => ({ ...r, rate_version_id: versionId })) });
  }
  const active = await tx.prdRateVersion.findMany({ where: { status: "Active" }, select: { id: true } });
  await tx.prdRateVersion.updateMany({ where: { status: "Active" }, data: { status: "Inactive", updated_by: actorId } });
  await tx.prdRateVersion.update({ where: { id: versionId }, data: { status: "Active" } });
  if (active.length) {
    await tx.auditLog.createMany({
      data: active.map((v) => ({ entity_key: "prd_rate_version", row_id: v.id, action: "UPDATE" as const, event: "deactivate", by: actorId })),
    });
  }
}
