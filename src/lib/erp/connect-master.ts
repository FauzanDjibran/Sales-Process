import "server-only";

import { prisma } from "@/lib/prisma";
import { formatRate } from "@/lib/format";

/**
 * The parts of a master copy Produksi shows under it (P341 C-7): a Unit's processes,
 * a Routing's steps, a Standard Cost's rates, a BoM's bahan penolong. Read from the
 * connect_ copies only, so the page needs nothing of the ERP.
 */
export type ConnectPart = { id: number; label: string; name: string };

const PROCESS_TEXT: Record<string, string> = { Grading: "Grading", Mixing: "Mixing", JobOrder: "Job Order", Assign: "Assign", Work: "Cabut", Packing: "Packing" };

export async function connectParts(key: string, id: number): Promise<ConnectPart[] | null> {
  switch (key) {
    case "connect_ref_unit":
      return (await prisma.connectRefUnitStep.findMany({ where: { unit_id: id }, orderBy: { seq: "asc" } })).map((s) => ({
        id: s.id,
        label: String(s.seq),
        name: PROCESS_TEXT[s.process] ?? s.process,
      }));
    case "connect_prd_routing":
      return (await prisma.connectPrdRoutingStep.findMany({ where: { routing_id: id }, orderBy: { seq: "asc" }, include: { unit: true } })).map((s) => ({
        id: s.unit_id,
        label: `${s.seq} · ${s.unit.unit_label}`,
        name: [s.unit.unit_name, s.forms_partai ? "buat partai" : "", s.is_checkpoint ? "checkpoint" : "", s.is_skippable ? "boleh dilewati" : ""].filter(Boolean).join(" · "),
      }));
    case "connect_prd_rate_version":
      return (await prisma.connectPrdRateVersionLine.findMany({ where: { rate_version_id: id }, include: { unit: true }, orderBy: { unit: { unit_label: "asc" } } })).map((l) => ({
        id: l.unit_id,
        label: l.unit.unit_label,
        name: `${formatRate(l.rate.toNumber())} per qty`,
      }));
    default:
      return null;
  }
}
