import "server-only";

import { prisma } from "@/lib/prisma";
import { availableBuckets, type UnitStep } from "./production-ledger";
import { endsLine, endsStartLine, nextStep, routeMap, type RouteMap } from "./production-route";
import { gradingDraftBucketIds } from "./production-grading";
import { resultNotesOfJobs, assignDraftBucketIds } from "./production-assign";
import { qcDraftBucketIds } from "./production-qc";

/**
 * Workspace Unit (`Workspace-Unit-Diff.md`, P261–P263): one door to every Unit's
 * work. It reads only; the documents it opens are made in their own menus.
 */

/** The ordered steps of a Unit (T1): the tabs of its page. */
export type WorkspaceStep = { id: number; process: UnitStep["process"] };

export type WorkspaceUnit = {
  id: number;
  label: string;
  name: string;
  workstation: string | null;
  steps: WorkspaceStep[];
  /** Results of the last step wait in QC Check (P281). */
  hasQc: boolean;
  allowRework: boolean;
};

type UnitRow = {
  id: number;
  unit_label: string;
  unit_name: string;
  allow_rework: boolean;
  has_qc: boolean;
  workstation: { workstation_name: string } | null;
  steps: { id: number; seq: number; process: UnitStep["process"] }[];
};

const toUnit = (u: UnitRow): WorkspaceUnit => ({
  id: u.id,
  label: u.unit_label,
  name: u.unit_name,
  workstation: u.workstation?.workstation_name ?? null,
  steps: u.steps.slice().sort((a, b) => a.seq - b.seq).map((s) => ({ id: s.id, process: s.process })),
  hasQc: u.has_qc,
  allowRework: u.allow_rework,
});

/** Where a Unit sits on the active routings: the lines it serves, and what leaving it means (P433). */
function placesOf(map: RouteMap, unitId: number) {
  const on = map.routings.filter((r) => r.active && r.steps.some((s) => s.unitId === unitId));
  return {
    lineIds: [...new Set(on.map((r) => r.lineId))],
    checkpoint: on.some((r) => r.steps.some((s) => s.unitId === unitId && s.checkpoint)),
    // Its Stand By leaves a Persiapan Line by Transfer Line (P433).
    endsStart: on.some((r) => r.start && r.steps.at(-1)?.unitId === unitId),
    // Its Stand By goes to Finish Goods (P303).
    endsLine: endsLine(map, unitId),
  };
}

export type CardUnit = WorkspaceUnit & { lineIds: number[]; checkpoint: boolean; endsStart: boolean };
export type WorkspaceCards = { units: CardUnit[]; lines: RouteMap["lines"] };

/** Active Units and where each sits: information cards, no counts (Workspace-Alur-Proses-Plan §2.4). `only`: the actor's Units, or null for all (P260). */
export async function unitCards(only: number[] | null = null): Promise<WorkspaceCards> {
  const [units, map] = await Promise.all([
    prisma.connectRefUnit.findMany({ where: { status: "Active", ...(only ? { id: { in: only } } : {}) }, orderBy: { unit_code: "asc" }, include: { workstation: true, steps: true } }),
    routeMap(),
  ]);
  const order = new Map<number, number>();
  // The Persiapan Line first, as goods meet the Units.
  for (const r of map.routings.filter((x) => x.active).sort((a, b) => Number(b.start) - Number(a.start))) for (const s of r.steps) if (!order.has(s.unitId)) order.set(s.unitId, order.size);
  return {
    units: units
      .map((u) => ({ ...toUnit(u), ...placesOf(map, u.id) }))
      .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999)),
    lines: map.lines,
  };
}

export async function unitByLabel(label: string): Promise<(WorkspaceUnit & ReturnType<typeof placesOf> & { lines: RouteMap["lines"] }) | null> {
  const u = await prisma.connectRefUnit.findFirst({ where: { unit_label: label }, include: { workstation: true, steps: true } });
  if (!u) return null;
  const map = await routeMap();
  const places = placesOf(map, u.id);
  return { ...toUnit(u), ...places, lines: map.lines.filter((l) => places.lineIds.includes(l.id)) };
}

export type BoardRow = {
  id: number;
  lotNo: string;
  itemLabel: string;
  itemName: string;
  stage: "Preparation" | "Working" | "QcCheck" | "StandBy" | "InTransit";
  /** The step goods wait at, for the Persiapan and Sedang Dikerjakan tabs. */
  stepId: number | null;
  partaiId: number | null;
  partaiNo: string | null;
  lineId: number | null;
  lineName: string | null;
  jobId: number | null;
  jobNo: string | null;
  qty: number;
  uomLabel: string;
  value: number;
  isBjl: boolean;
  since: string | null;
  /** Turned back by a QC Check (W66). */
  balikQc: boolean;
  /** Named by a Draft document. */
  inDraft: boolean;
  notes: string[];
  next: { label: string; exit: "Push" | "BSTB" | "FinishGoods" | "TransferLine" | "Warehouse" } | null;
};

/** One Unit's goods by stage, with where each goes next: the Unit page's tables (W111). */
export async function unitBoard(unitId: number): Promise<BoardRow[]> {
  // shortcut: loads every held bucket of one Unit and groups them in memory; move the grouping and paging to SQL (prd_balance_held_idx) once a Unit holds thousands of rows.
  const [buckets, map, drafts] = await Promise.all([
    availableBuckets({ unitIds: [unitId] }),
    routeMap(),
    Promise.all([gradingDraftBucketIds(), assignDraftBucketIds(), qcDraftBucketIds()]).then((l) => new Set(l.flat())),
  ]);
  const goods = buckets.filter((b) => !b.auxiliary && b.qty > 0);
  const notes = await resultNotesOfJobs([...new Set(goods.flatMap((b) => (b.jobId ? [b.jobId] : [])))]);
  const nextIds = new Set<number>();
  const steps = new Map(goods.map((b) => [b.id, b.isBjl ? null : nextStep(map, unitId, b)]));
  for (const s of steps.values()) if (s) nextIds.add(s.unitId);
  const labels = new Map((await prisma.connectRefUnit.findMany({ where: { id: { in: [...nextIds] } }, select: { id: true, unit_label: true } })).map((u) => [u.id, u.unit_label]));
  const toStock = endsLine(map, unitId);
  return goods.map((b) => {
    const s = steps.get(b.id);
    // BJL leaves for the warehouse from wherever it appeared; the end of a Persiapan Line by Transfer Line (P433).
    const after = b.isBjl
      ? ({ label: "Gudang", exit: "Warehouse" } as const)
      : endsStartLine(map, unitId, b)
        ? ({ label: "Transfer Line", exit: "TransferLine" } as const)
        : toStock
          ? ({ label: "Finish Goods", exit: "FinishGoods" } as const)
          : null;
    return {
      id: b.id,
      lotNo: b.lotNo,
      itemLabel: b.itemLabel,
      itemName: b.itemName,
      stage: b.stage,
      stepId: b.stepId,
      partaiId: b.partaiId,
      partaiNo: b.partaiNo,
      lineId: b.lineId,
      lineName: b.lineName,
      jobId: b.jobId,
      jobNo: b.jobNo,
      qty: b.qty,
      uomLabel: b.uomLabel,
      value: b.value,
      isBjl: b.isBjl,
      since: b.since,
      balikQc: b.qcCheckId != null,
      inDraft: drafts.has(b.id),
      notes: b.jobId ? (notes.get(b.jobId) ?? []) : [],
      next: s ? { label: labels.get(s.unitId) ?? "", exit: s.exit } : after,
    };
  });
}
