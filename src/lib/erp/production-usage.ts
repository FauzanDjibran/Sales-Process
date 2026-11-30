import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * What Produksi has used of the ERP's masters and periods (P341 step 6), read from
 * `connect_prd_usage`, which Produksi's book writes the first time something appears in it.
 * The ERP locks a master or refuses a year close from this, never from the production tables.
 */

type Db = Pick<typeof prisma, "connectPrdUsage">;

const used = async (table: string, id: number, db: Db = prisma) =>
  Boolean(await db.connectPrdUsage.findUnique({ where: { source_table_source_id: { source_table: table, source_id: id } }, select: { id: true } }));

/** Whether any stock of the item has ever been in production — what locks its BJL flag (W32). */
export const itemUsedInProduction = (itemId: number) => used("m_item", itemId);

/** A routing goods follow keeps its steps (P227). */
export const routingInUse = (routingId: number) => used("prd_routing", routingId);

/** Every routing goods follow, for the Routing list's Terkunci column. */
export async function routingsInUse(): Promise<Set<number>> {
  const rows = await prisma.connectPrdUsage.findMany({ where: { source_table: "prd_routing" }, select: { source_id: true } });
  return new Set(rows.map((r) => r.source_id));
}

/** A Unit's process goods have passed through keeps its id (P276). */
export const unitStepHasHistory = (stepId: number) => used("ref_unit_step", stepId);

/** Whether production moved anything in a fiscal period between `from` and `to` (R28). */
export async function hasProductionMovement(from: Date, to: Date): Promise<boolean> {
  const periods = await prisma.accFiscalPeriod.findMany({ where: { start_date: { lte: to }, end_date: { gte: from } }, select: { id: true } });
  if (!periods.length) return false;
  return Boolean(await prisma.connectPrdUsage.findFirst({ where: { source_table: "acc_fiscal_period", source_id: { in: periods.map((p) => p.id) } }, select: { id: true } }));
}
