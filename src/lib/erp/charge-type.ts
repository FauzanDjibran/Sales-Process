import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Jenis Tagihan Lain-lain (`ref_charge_type`, Tagihan-Lain-lain-Plan.md §3):
 * one side, one account. The account takes the line's DPP — revenue on a
 * sales bill, expense on a purchase bill — so it is a postable leaf that is
 * neither a control account nor one asking for a Partner (the Partner sits on
 * Piutang / Hutang).
 */

type Db = Prisma.TransactionClient | typeof prisma;

export async function chargeAccountError(id: number | null, db: Db = prisma): Promise<string | null> {
  if (!id) return null;
  const a = await db.accAccount.findUnique({
    where: { id },
    select: { is_postable: true, is_active: true, is_control_account: true, require_partner: true, _count: { select: { children: true } } },
  });
  if (!a || !a.is_postable || a._count.children > 0 || !a.is_active) return "Pilih account aktif yang dapat diposting.";
  if (a.is_control_account) return "Control Account tidak dapat dipakai.";
  if (a.require_partner) return "Pilih account yang tidak mewajibkan Partner.";
  return null;
}

export async function checkChargeType(values: Record<string, unknown>, db: Db = prisma): Promise<Record<string, string>> {
  const e = await chargeAccountError(Number(values.account_id) || null, db);
  return e ? { account_id: e } : {};
}

/** The Jenis Tagihan booking to this account — read before the account is deactivated. */
export async function chargeTypesUsingAccount(accountId: number, db: Db = prisma): Promise<string[]> {
  const rows = await db.refChargeType.findMany({ where: { account_id: accountId }, select: { charge_label: true } });
  return rows.map((r) => r.charge_label);
}
