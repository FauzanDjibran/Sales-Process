/**
 * The Uang Muka a Purchase Order plans (P388, PO-Advance-Tab-Plan.md UP2–UP3).
 * Client-safe, so the form checks a plan row exactly as Simpan and Ajukan do.
 * The tab plans one advance; Setujui makes it a Draft Uang Muka Pembelian
 * (`ap-advance.ts`). Any further advance is made in the Uang Muka menu.
 */
import { advanceAmountOf, advanceAmountProblem, orderAdvanceValue, type AdvanceAmountType, type AdvanceBasis } from "./sales-tax";

export type AdvancePlanInput = {
  amount_type: string;
  amount_value: number;
  planned_date: string;
  due_days: number;
  description: string;
  note: string;
};

export type CheckedAdvancePlan = {
  seq: number;
  amount_type: AdvanceAmountType;
  amount_value: number;
  planned_date: string;
  due_days: number;
  description: string;
  note: string | null;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const ONE_PLAN = "Tab Uang Muka membuat satu uang muka. Uang muka berikutnya dibuat di menu Uang Muka Pembelian.";

/** Why plan row `i` cannot stand, or null; the rows before it spend the order's room first. */
export function advancePlanProblems(
  plans: AdvancePlanInput[],
  basis: Pick<AdvanceBasis, "mode" | "taxable" | "dpp" | "total">,
  orderDate: string,
  scale = 1
): (string | null)[] {
  const value = orderAdvanceValue(basis);
  let left = value;
  return plans.map((p) => {
    const type = p.amount_type;
    if (type !== "Percent" && type !== "Amount") return "Pilih cara mengisi nilai uang muka.";
    const problem = advanceAmountProblem(type, Number(p.amount_value), value, left, scale);
    if (problem) return problem.replace("PO Customer", "Purchase Order");
    left -= advanceAmountOf(type, Number(p.amount_value), value, scale);
    if (!DAY.test(String(p.planned_date ?? ""))) return "Rencana tanggal tagihan wajib diisi.";
    if (DAY.test(orderDate) && p.planned_date < orderDate) return "Rencana tanggal tagihan tidak boleh sebelum tanggal Purchase Order.";
    const due = Number(p.due_days);
    if (!Number.isInteger(due) || due < 0) return "Jatuh tempo diisi jumlah hari, 0 atau lebih.";
    if (!String(p.description ?? "").trim()) return "Uraian wajib diisi — tercetak pada tagihan.";
    return null;
  });
}

/** The rows as stored, or the first problem keyed for the form's Uang Muka tab. */
export function checkAdvancePlans(
  plans: AdvancePlanInput[],
  basis: Pick<AdvanceBasis, "mode" | "taxable" | "dpp" | "total">,
  orderDate: string,
  scale = 1
): { ok: true; rows: CheckedAdvancePlan[] } | { ok: false; errors: Record<string, string> } {
  if (plans.length > 1) return { ok: false, errors: { advance_plans: ONE_PLAN } };
  const problems = advancePlanProblems(plans, basis, orderDate, scale);
  const i = problems.findIndex(Boolean);
  if (i >= 0) return { ok: false, errors: { advance_plans: `Uang muka ke-${i + 1}: ${problems[i]}` } };
  return {
    ok: true,
    rows: plans.map((p, k) => ({
      seq: k + 1,
      amount_type: p.amount_type as AdvanceAmountType,
      amount_value: Number(p.amount_value),
      planned_date: p.planned_date,
      due_days: Number(p.due_days),
      description: String(p.description).trim(),
      note: String(p.note ?? "").trim() || null,
    })),
  };
}

/** `YYYY-MM-DD` plus whole days. */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
