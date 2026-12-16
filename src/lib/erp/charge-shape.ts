/**
 * Tagihan Lain-lain Penjualan / Pembelian (Tagihan-Lain-lain-Plan.md): what the
 * form and the posting share. Client-safe — no database, no `server-only`.
 *
 * PPN is taken once on the total, as on Perizinan (`computePermitTotals`); the
 * DPP is then shared over the lines by their amount, the largest absorbing the
 * rounding, so each line's account takes exactly its part and the parts add up
 * to the document's DPP.
 */
import { allocate, computePermitTotals, type PpnRates, type PriceMode } from "./sales-tax";
import { INVOICE_TRANSITIONS, type InvoiceAbilities, type InvoiceAction, type InvoiceTransition } from "./ar-invoice-workflow";

export type ChargeSide = "sales" | "purchase";

export type ChargeFigures = {
  amount: number;
  dpp: number;
  dppOther: number;
  ppn: number;
  total: number;
  pph: number;
  /** Each line's share of the DPP, in line order. */
  lineDpp: number[];
};

export function computeCharge(input: {
  amounts: number[];
  mode: PriceMode;
  taxable: boolean;
  rates: PpnRates | null;
  withholdingRate: number | null;
}): ChargeFigures {
  const amounts = input.amounts.map((a) => Math.round(a || 0));
  const t = computePermitTotals({ prices: amounts, mode: input.mode, taxable: input.taxable, rates: input.rates, withholdingRate: input.withholdingRate });
  return { amount: t.amount, dpp: t.dpp, dppOther: t.dppOther, ppn: t.ppn, total: t.total, pph: t.pph, lineDpp: allocate(t.dpp, amounts) };
}

export const CHARGE_BASE: Record<ChargeSide, string> = {
  sales: "/finance/invoice/sales-charge",
  purchase: "/finance/invoice/purchase-charge",
};

export const CHARGE_TITLE: Record<ChargeSide, string> = {
  sales: "Tagihan Lain-lain Penjualan",
  purchase: "Tagihan Lain-lain Pembelian",
};

export const CHARGE_TRANSITIONS: Record<ChargeSide, Record<InvoiceAction, InvoiceTransition>> = {
  sales: {
    post: {
      ...INVOICE_TRANSITIONS.post,
      permission: "SALES_CHARGE_POST",
      title: "Posting Tagihan Lain-lain Penjualan",
      body:
        "Piutang, pendapatan tiap Jenis Tagihan dan PPN Keluaran diakui dengan journal di bawah ini " +
        "pada Tanggal Tagihan, dan piutangnya dapat dilunasi lewat Penerimaan. Tagihan yang sudah " +
        "diposting tidak dapat diubah atau dibatalkan.",
      done: "Tagihan Lain-lain Penjualan diposting",
    },
    cancel: {
      ...INVOICE_TRANSITIONS.cancel,
      permission: "SALES_CHARGE_CANCEL",
      title: "Batalkan Tagihan Lain-lain Penjualan",
      body: "Draft ditandai Dibatalkan. Tidak ada journal yang dibuat. Status ini final.",
      reason: "Mengapa tagihan ini dibatalkan…",
      done: "Tagihan Lain-lain Penjualan dibatalkan",
    },
  },
  purchase: {
    post: {
      ...INVOICE_TRANSITIONS.post,
      permission: "PURCHASE_CHARGE_POST",
      title: "Posting Tagihan Lain-lain Pembelian",
      body:
        "Biaya tiap Jenis Tagihan, PPN Masukan, hutang dan Hutang PPh diakui dengan journal di bawah " +
        "ini pada Tanggal Tagihan, dan hutangnya dapat dibayar lewat Pengeluaran. Tagihan yang sudah " +
        "diposting tidak dapat diubah atau dibatalkan.",
      done: "Tagihan Lain-lain Pembelian diposting",
    },
    cancel: {
      ...INVOICE_TRANSITIONS.cancel,
      permission: "PURCHASE_CHARGE_CANCEL",
      title: "Batalkan Tagihan Lain-lain Pembelian",
      body: "Draft ditandai Dibatalkan dan No. Tagihan Supplier-nya dapat dicatat lagi. Tidak ada journal yang dibuat. Status ini final.",
      reason: "Mengapa tagihan ini dibatalkan…",
      done: "Tagihan Lain-lain Pembelian dibatalkan",
    },
  },
};

export function chargeAbilities(side: ChargeSide, permissions: Iterable<string>): InvoiceAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  const p = side === "sales" ? "SALES_CHARGE" : "PURCHASE_CHARGE";
  return { create: held.has(`${p}_CREATE`), edit: held.has(`${p}_EDIT`), post: held.has(`${p}_POST`), cancel: held.has(`${p}_CANCEL`) };
}
