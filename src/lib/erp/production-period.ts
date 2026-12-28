import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { formatDate } from "@/lib/format";

/**
 * Whether a production posting may be dated in a period (P341 step 6), read from Produksi's copy
 * `connect_acc_fiscal_period` only: the year Open, the period neither Locked nor Closed, and not
 * costed by the Penutupan Biaya Produksi (R15).
 */

type Tx = Prisma.TransactionClient;

/** A production posting refused because of its period; caught like any refusal. */
export class ProductionPeriodShut extends Error {}

const asDay = (date: Date | string) => (typeof date === "string" ? new Date(`${date.slice(0, 10)}T00:00:00Z`) : date);

/** Why a production posting dated `date` is refused, or null when it may post. */
export async function productionPeriodRefusal(db: Tx, date: Date | string): Promise<string | null> {
  const day = asDay(date);
  const p = await db.connectAccFiscalPeriod.findFirst({ where: { start_date: { lte: day }, end_date: { gte: day } } });
  if (!p) return `Tanggal ${formatDate(day)} tidak berada dalam tahun buku manapun. Minta Accounting membuka tahun bukunya.`;
  if (!p.year_open) return `Tahun buku tanggal ${formatDate(day)} belum dibuka atau sudah ditutup.`;
  if (p.status !== "Open") return `Periode ${p.period_name} sedang dikunci atau sudah ditutup.`;
  if (p.production_costed_at) return `Periode ${p.period_name} sudah ditutup biayanya (Penutupan Biaya Produksi): tidak ada posting produksi bertanggal di dalamnya.`;
  return null;
}

/**
 * Holds the period for the rest of the posting's transaction and refuses one that is shut.
 * shortcut: takes the ERP's shared closing lock while there is one database, so a year close
 * waits for it; with two, the month's cut-off does this (Goods-Movement-Plan §7.4).
 */
export async function holdProductionPeriod(tx: Tx, date: Date | string): Promise<void> {
  const day = asDay(date);
  const p = await tx.connectAccFiscalPeriod.findFirst({ where: { start_date: { lte: day }, end_date: { gte: day } }, select: { fiscal_year_id: true } });
  if (p) {
    const key = `acc_fiscal_closing:${p.fiscal_year_id}`;
    await tx.$queryRaw`SELECT 1 AS held FROM (SELECT pg_advisory_xact_lock_shared(hashtext(${key}))) AS lock`;
  }
  const why = await productionPeriodRefusal(tx, day);
  if (why) throw new ProductionPeriodShut(why);
}

/** The book's own guard (R15): a costed period takes no production movement, whatever document moves it, but the warehouse taking in what was sent. */
export async function productionCostedRefusal(db: Tx, date: Date | string): Promise<string | null> {
  const day = asDay(date);
  const p = await db.connectAccFiscalPeriod.findFirst({ where: { start_date: { lte: day }, end_date: { gte: day }, production_costed_at: { not: null } }, select: { period_name: true } });
  return p ? `Periode ${p.period_name} sudah ditutup biayanya (Penutupan Biaya Produksi): tidak ada posting produksi bertanggal di dalamnya.` : null;
}
