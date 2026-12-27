import "server-only";

import { makloonUsesOfAccount } from "./makloon-master";
import { costTypesUsingAccount } from "./production-cost";

/**
 * Production and Makloon each close their own cost, reading it off their own expense accounts
 * (Closing-Produksi-Plan.md CP11): an account serves a Jenis Biaya or a Makloon master, never both.
 */
export async function sharedCostAccountError(entity: "acc_cost_type" | "mkl_cost_type", accountId: number): Promise<string | null> {
  if (!accountId) return null;
  const uses = entity === "acc_cost_type" ? await makloonUsesOfAccount(accountId) : (await costTypesUsingAccount(accountId)).map((l) => `Jenis Biaya ${l}`);
  return uses.length ? `Account ini sudah dipakai ${uses.join(", ")}. Biaya Produksi dan Makloon harus memakai account yang berbeda.` : null;
}
