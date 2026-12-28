import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

/**
 * The period locks of the two month-end closes. Penutupan Biaya Produksi (R15, P416) journals the
 * variance of the period's cost, so nothing dated inside it may touch the accounts that cost was read
 * from; production's own book refuses its documents (`production-period.ts`), and stock is not locked.
 * Shared kernel: the books ask it at their one write point; only the closes write it.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** A posting the period lock refuses; callers show its message. */
export class PeriodLockRefusal extends Error {}
const asDay = (date: Date | string) => (typeof date === "string" ? new Date(`${date}T00:00:00Z`) : date);

/**
 * Why a journal dated `date` with lines on these accounts is refused, or null.
 * The lock rows of one period come from the close that wrote them: Penutupan Biaya
 * Produksi or Penutupan HPP Makloon.
 */
export async function lockedAccountRefusal(date: Date | string, accountIds: number[], db: Db = prisma): Promise<string | null> {
  if (!accountIds.length) return null;
  const day = asDay(date);
  const hit = await db.accFiscalPeriodLock.findFirst({
    where: { account_id: { in: accountIds }, period: { start_date: { lte: day }, end_date: { gte: day } } },
    select: { period: { select: { period_name: true, production_costed_at: true, makloon_closed_at: true } } },
  });
  if (!hit) return null;
  // A lock row does not say which close wrote it, so a period closed by both names both.
  const by = [...(hit.period.production_costed_at ? ["ditutup biayanya (Penutupan Biaya Produksi)"] : []), ...(hit.period.makloon_closed_at ? ["ditutup HPP Makloon"] : [])].join(" dan ");
  return `Fiscal period ${hit.period.period_name} sudah ${by}: account biaya dan pembebanannya tidak menerima posting bertanggal di dalamnya.`;
}

/** Why a Makloon posting — a Makloon document, or a Barang Jadi Makloon moving — dated `date` is refused, or null (step 5). */
export async function makloonClosedRefusal(date: Date | string, db: Db = prisma): Promise<string | null> {
  const day = asDay(date);
  const p = await db.accFiscalPeriod.findFirst({ where: { start_date: { lte: day }, end_date: { gte: day }, makloon_closed_at: { not: null } }, select: { period_name: true } });
  return p ? `Fiscal period ${p.period_name} sudah ditutup HPP Makloon: tidak ada posting Makloon bertanggal di dalamnya.` : null;
}

/** Marks a period closed by Penutupan HPP Makloon and locks it for these accounts — the close's last write. */
export async function lockMakloonPeriod(tx: Prisma.TransactionClient, periodId: number, accountIds: number[], actorId: number): Promise<void> {
  await tx.accFiscalPeriod.update({ where: { id: periodId }, data: { makloon_closed_at: new Date(), makloon_closed_by: actorId } });
  const ids = [...new Set(accountIds)];
  if (ids.length) await tx.accFiscalPeriodLock.createMany({ data: ids.map((account_id) => ({ period_id: periodId, account_id })), skipDuplicates: true });
}

/** Marks a period closed by Penutupan Biaya Produksi and locks it for these accounts — the close's last write. */
export async function lockCostedPeriod(tx: Prisma.TransactionClient, periodId: number, accountIds: number[], actorId: number): Promise<void> {
  await tx.accFiscalPeriod.update({ where: { id: periodId }, data: { production_costed_at: new Date(), production_costed_by: actorId } });
  const ids = [...new Set(accountIds)];
  if (ids.length) await tx.accFiscalPeriodLock.createMany({ data: ids.map((account_id) => ({ period_id: periodId, account_id })), skipDuplicates: true });
}
