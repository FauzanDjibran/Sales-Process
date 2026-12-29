import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * The routing as Produksi reads it (P263, P341 step 6): from `connect_prd_line` and
 * `connect_prd_routing(_step)`, the copies of the ERP's masters.
 */

export type RouteMap = {
  /** Active lines, for the Workspace's Line tabs. */
  lines: { id: number; label: string; name: string; start: boolean }[];
  /** Every routing, an inactive one too: goods keep the version they locked (P347). Only an active one starts goods. */
  routings: { id: number; lineId: number; /** Its Line is where bahan enters (P433). */ start: boolean; active: boolean; steps: { unitId: number; workstationId: number | null; checkpoint: boolean }[] }[];
};

/** The routing goods follow: their partai's, else the active one of their Line (P433). */
const routingOf = (map: RouteMap, g: { routingId: number | null; lineId: number | null }) =>
  map.routings.find((r) => (g.routingId ? r.id === g.routingId : r.active && r.lineId === g.lineId)) ?? null;

/** Where goods at a Unit go next, by the routing they follow; nothing after the last Unit of a Line. */
export function nextStep(map: RouteMap, unitId: number, goods: { routingId: number | null; lineId: number | null }): { unitId: number; exit: "Push" | "BSTB" } | null {
  const routing = routingOf(map, goods);
  if (!routing) return null;
  const i = routing.steps.findIndex((s) => s.unitId === unitId);
  const here = routing.steps[i];
  const next = routing.steps[i + 1];
  if (!here || !next) return null;
  return { unitId: next.unitId, exit: exitBetween(here.workstationId, next.workstationId) };
}

/** Inside a Workstation goods move at once, across they are received (W64). */
export const exitBetween = (from: number | null, to: number | null): "Push" | "BSTB" => (from != null && from === to ? "Push" : "BSTB");

/** The Unit is the last of the Start line these goods are in: its Mixing ends the first partai, and its Stand By leaves by Transfer Line (P433). */
export function endsStartLine(map: RouteMap, unitId: number, goods: { routingId: number | null; lineId: number | null }): boolean {
  const routing = routingOf(map, goods);
  return Boolean(routing?.start && routing.steps.at(-1)?.unitId === unitId);
}

/** The Unit ends a Main line's routing: what leaves its Stand By goes to Finish Goods (P303). */
export const endsLine = (map: RouteMap, unitId: number) => map.routings.some((r) => r.active && !r.start && r.steps.at(-1)?.unitId === unitId);

/**
 * Every routing in order, active or kept for the goods that follow it, with the Workstation of each step: which lines
 * a Unit serves, and where goods go next (P263). The routing and its Units are
 * the ERP's masters; Produksi reads its copies of them (P341).
 */
export async function routeMap(): Promise<RouteMap> {
  const [lines, routings] = await Promise.all([
    prisma.connectPrdLine.findMany({ where: { status: "Active" }, orderBy: { line_code: "asc" }, select: { id: true, line_label: true, line_name: true, line_type: true } }),
    prisma.connectPrdRouting.findMany({
      orderBy: { id: "asc" },
      select: { id: true, line_id: true, status: true, line: { select: { line_type: true } }, steps: { orderBy: { seq: "asc" }, select: { unit_id: true, is_checkpoint: true, unit: { select: { workstation_id: true } } } } },
    }),
  ]);
  return {
    lines: lines.map((l) => ({ id: l.id, label: l.line_label, name: l.line_name, start: l.line_type === "Start" })),
    routings: routings.map((r) => ({
      id: r.id,
      lineId: r.line_id,
      start: r.line.line_type === "Start",
      active: r.status === "Active",
      steps: r.steps.map((s) => ({ unitId: s.unit_id, workstationId: s.unit.workstation_id, checkpoint: s.is_checkpoint })),
    })),
  };
}
