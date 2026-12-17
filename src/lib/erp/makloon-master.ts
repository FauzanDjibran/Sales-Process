import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

/**
 * The Makloon masters (P390): Kelompok HPP Makloon and Jenis Biaya Makloon.
 * The registry writes their rows; this module holds the rules the registry
 * cannot say. Named only by the Makloon module (`mkl_` tables, M3).
 */

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * An account a Makloon master books to: postable, a leaf, active, and taking
 * no Partner — Pemakaian Bahan, Pengeluaran Biaya and the closing journal name
 * none (M14).
 */
async function accountError(id: number | null, db: Db): Promise<string | null> {
  if (!id) return null;
  const a = await db.accAccount.findUnique({
    where: { id },
    select: { is_postable: true, is_active: true, require_partner: true, _count: { select: { children: true } } },
  });
  if (!a || !a.is_postable || a._count.children > 0 || !a.is_active) return "Pilih account aktif yang dapat diposting.";
  if (a.require_partner) return "Pilih account yang tidak mewajibkan Partner.";
  return null;
}

const idOf = (v: unknown) => Number(v) || null;

/** Kelompok HPP Makloon: both accounts, and its unit fixed once finished goods of it were received. */
export async function checkHppGroup(values: Record<string, unknown>, currentId: number | null = null, db: Db = prisma): Promise<Record<string, string>> {
  const errors: Record<string, string> = {};
  if (currentId) {
    const was = await db.mklHppGroup.findUnique({ where: { id: currentId }, select: { uom_id: true } });
    const received = await db.mklReceiptLine.findFirst({ where: { hpp_group_id: currentId, receipt: { status: "Received" } }, select: { id: true } });
    if (was && received && idOf(values.uom_id) !== was.uom_id) errors.uom_id = "Satuan tidak dapat diubah: kelompok ini sudah punya Penerimaan Barang Jadi.";
  }
  for (const f of ["wip_account_id", "hpp_account_id"]) {
    const e = await accountError(idOf(values[f]), db);
    if (e) errors[f] = e;
  }
  if (!errors.wip_account_id && idOf(values.wip_account_id) && idOf(values.wip_account_id) === idOf(values.hpp_account_id)) {
    errors.hpp_account_id = "Account HPP harus berbeda dari Account WIP.";
  }
  return errors;
}

/** Jenis Biaya Makloon: its expense account. */
export async function checkMakloonCostType(values: Record<string, unknown>, db: Db = prisma): Promise<Record<string, string>> {
  const e = await accountError(idOf(values.expense_account_id), db);
  return e ? { expense_account_id: e } : {};
}

/** The Makloon masters booking to this account — read before the account is deactivated. */
export async function makloonUsesOfAccount(accountId: number, db: Db = prisma): Promise<string[]> {
  const [groups, types] = await Promise.all([
    db.mklHppGroup.findMany({ where: { OR: [{ wip_account_id: accountId }, { hpp_account_id: accountId }] }, select: { hpp_group_label: true } }),
    db.mklCostType.findMany({ where: { expense_account_id: accountId }, select: { cost_type_label: true } }),
  ]);
  return [...groups.map((g) => `Kelompok HPP Makloon ${g.hpp_group_label}`), ...types.map((t) => `Jenis Biaya Makloon ${t.cost_type_label}`)];
}

/** A Kelompok HPP named by an Item is not deactivated while that Item is active. */
export async function hppGroupDeactivateRefusal(groupId: number, db: Db = prisma): Promise<string | null> {
  const items = await db.mItem.findMany({ where: { mkl_hpp_group_id: groupId, status: "Active" }, select: { item_label: true }, take: 5 });
  return items.length ? `Kelompok ini dipakai Item aktif (${items.map((i) => i.item_label).join(", ")}) dan tidak dapat dinonaktifkan.` : null;
}
