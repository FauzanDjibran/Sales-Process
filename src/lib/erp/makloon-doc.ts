import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { InsufficientFunds } from "./cash-bank";
import { BASE_CURRENCY_LABEL } from "./currency";
import { PeriodShut } from "./fiscal";
import { InventoryRefusal } from "./inventory";
import { PostingDryRun } from "./journal";

/** What the three Makloon documents share on the server (Makloon-Plan.md steps 2–4). */

export type Db = Prisma.TransactionClient | typeof prisma;
export type Errors = Record<string, string>;
export type DocResult = { ok: true; id: number; no: string } | { ok: false; errors: Errors };

export const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
export const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
export const text = (v: string | null | undefined) => String(v ?? "").trim() || null;
export const parse = (v: unknown) => Number(String(v ?? "").replace(",", "."));
export const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
/** Typed quantities carry at most four decimals (P359). */
export const fourDecimals = (q: number) => Math.abs(q * 10_000 - Math.round(q * 10_000)) <= 1e-6;
/** Quantities are compared in millionths: the books keep six decimals. */
export const micro = (n: number) => Math.round(n * 1_000_000);

export class Refused extends Error {
  constructor(readonly errors: Errors) {
    super("refused");
  }
}

/** Turns the refusals a posting may raise into a result; a dry run hands back its journal. */
export async function refusable<T>(run: () => Promise<T>): Promise<T | { ok: false; errors: Errors }> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof Refused) return { ok: false, errors: e.errors };
    if (e instanceof PeriodShut) return { ok: false, errors: { _form: e.message } };
    if (e instanceof InventoryRefusal || e instanceof InsufficientFunds) return { ok: false, errors: { _form: `Belum bisa diproses: ${e.message}` } };
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

/** The first refusal of a check, said once at a step. */
export const firstError = (errors: Errors) => `Belum bisa diproses: ${Object.entries(errors).find(([k]) => k !== "_lines")?.[1] ?? errors._lines}`;

export async function audit(db: Db, table: string, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: table, row_id: id, action, event, by } });
}

export async function docTypeId(db: Db, table: string, name: string): Promise<number> {
  const id = (await db.sysDocType.findFirst({ where: { doc_table: table }, select: { id: true } }))?.id;
  if (!id) throw new Refused({ _form: `Tipe dokumen ${name} belum ada. Jalankan npm run db:seed.` });
  return id;
}

export async function baseCurrencyId(db: Db): Promise<number> {
  const base = await db.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  if (!base) throw new Refused({ _form: "Mata uang dasar tidak ditemukan." });
  return base.id;
}

