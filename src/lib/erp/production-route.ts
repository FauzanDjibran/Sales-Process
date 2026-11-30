import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * The routing as Produksi reads it (P263, P341 step 6): from `connect_prd_line` and
 * `connect_prd_routing(_step)`, the copies of the ERP's masters.
 */

export type RouteMap = {
  /** Active lines, for the Workspace's Line tabs. */
  lines: { id: number; label: string; name: string }[];
  /** Every routing, an inactive one too: goods keep the version they locked (P347). Only an active one starts goods. */
  routings: { id: number; lineId: number | null; active: boolean; steps: { unitId: number; workstationId: number | null; checkpoint: boolean }[] }[];
};

/**
 * Where goods at a Unit go next, by the routing they follow: their partai's, or
 * the segment before the partai. The last Unit of the segment hands over to a
 * line's first Unit by the BSTB that forms the partai; with several lines that
 * line is chosen on the BSTB, so no single next Unit is named (W83).
 */
export function nextStep(map: RouteMap, unitId: number, routingId: number | null): { unitId: number; exit: "Push" | "BSTB" } | null {
  const routing = routingId ? map.routings.find((r) => r.id === routingId) : map.routings.find((r) => r.lineId === null && r.active);
  if (!routing) return null;
  const i = routing.steps.findIndex((s) => s.unitId === unitId);
  if (i < 0) return null;
  const here = routing.steps[i];
  const next = routing.steps[i + 1];
  if (next) return { unitId: next.unitId, exit: here.workstationId != null && here.workstationId === next.workstationId ? "Push" : "BSTB" };
  if (routing.lineId !== null) return null;
  const lines = map.routings.filter((r) => r.lineId !== null && r.active && r.steps.length);
  return lines.length === 1 ? { unitId: lines[0].steps[0].unitId, exit: "BSTB" } : null;
}

/** The Unit ends a line's routing: what leaves its Stand By goes to Finish Goods (P303). */
export const endsLine = (map: RouteMap, unitId: number) => map.routings.some((r) => r.lineId !== null && r.active && r.steps.at(-1)?.unitId === unitId);

/**
 * Every routing in order, active or kept for the goods that follow it, with the Workstation of each step: which lines
 * a Unit serves, and where goods go next (P263). The routing and its Units are
 * the ERP's masters; Produksi reads its copies of them (P341).
 */
export async function routeMap(): Promise<RouteMap> {
  const [lines, routings] = await Promise.all([
    prisma.connectPrdLine.findMany({ where: { status: "Active" }, orderBy: { line_code: "asc" }, select: { id: true, line_label: true, line_name: true } }),
    prisma.connectPrdRouting.findMany({
      orderBy: { id: "asc" },
      select: { id: true, line_id: true, status: true, steps: { orderBy: { seq: "asc" }, select: { unit_id: true, is_checkpoint: true, unit: { select: { workstation_id: true } } } } },
    }),
  ]);
  return {
    lines: lines.map((l) => ({ id: l.id, label: l.line_label, name: l.line_name })),
    routings: routings.map((r) => ({
      id: r.id,
      lineId: r.line_id,
      active: r.status === "Active",
      steps: r.steps.map((s) => ({ unitId: s.unit_id, workstationId: s.unit.workstation_id, checkpoint: s.is_checkpoint })),
    })),
  };
}
