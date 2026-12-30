/**
 * The report catalogue — every Report View in the application, declared once.
 *
 * A **Report View** is a screen whose whole purpose is to show a report: it is
 * parameterised, it restates what it was run for, it reconciles its own
 * arithmetic, and it never writes. The convention is recorded in CLAUDE.md §12;
 * this file is its index.
 *
 * Declared in code rather than in a table for the same reason the permission
 * catalogue is: a report is a page somebody wrote, so a row created at runtime
 * would name a report that does not exist. `sys_*` holds no report definitions.
 *
 * Client-safe on purpose — no `server-only` and no database import — so the
 * navigation, the route and the page body all read the same entry.
 */
import type { IconName } from "@/components/icon";
import type { PermissionCode } from "./permissions";

/**
 * Which parameters a report takes.
 *
 * Each set below is one shape of filter. A new one arrives
 * when a report needs different parameters — as an added member here, so the
 * route keeps resolving parameters in one place rather than each report parsing
 * the query string its own way.
 */
export type ReportParams =
  | "cash-bank-period"
  | "account-period"
  /**
   * A date range, nothing else — the Trial Balance, whose subject is every
   * account by definition. `?all=1` lists the silent ones too.
   */
  | "period"
  /**
   * A fiscal year and a period in it, optionally a second pair to compare
   * against — the financial statements. Always a period viewpoint: a Laba Rugi
   * or a Neraca is read for a month of a year, never for two arbitrary dates.
   */
  | "fiscal-period"
  /** An optional customer and the one date the figures stand at (P75). */
  | "ar-asof"
  /** Customers, a date range and the book — Buku and Saldo Piutang (P233). */
  | "ar-book"
  /** An optional supplier and the one date the figures stand at (B33). */
  | "ap-asof"
  /** Suppliers, a date range and the book — Buku and Saldo Hutang (P233). */
  | "ap-book"
  /** One item, optionally a warehouse, and a date range — a stock card (P120). */
  | "stock-period"
  /** Optionally an item and a warehouse, and the one date the stock stands at (P120). */
  | "stock-asof"
  /** The one date production stands at, optionally units (R18). */
  | "production-asof"
  /** Units, items, No. Stok and a date range (P310). */
  | "production-period"
  /** One lot number to look up (R27). */
  | "production-lot"
  /** A range of fiscal periods (Makloon-Plan.md step 6). */
  | "makloon-period";

export type ReportDef = {
  key: string;
  /** URL segment under the module's `report/` namespace. */
  slug: string;
  module: "finance" | "accounting" | "inventory" | "production" | "makloon";
  name: string;
  /** Singular subject line shown under the title. */
  desc: string;
  icon: IconName;
  permission: PermissionCode;
  params: ReportParams;
  /** Whether the report can run without a subject chosen. */
  subjectRequired: boolean;
};

const FIXED_REPORTS = [
  {
    key: "cash_bank_ledger",
    slug: "cash-bank-ledger",
    module: "finance",
    name: "Buku Kas & Bank",
    desc:
      "Seluruh mutasi satu atau beberapa resource kas dan bank pada rentang tanggal yang dipilih, " +
      "lengkap dengan saldo awal dan saldo akhir.",
    icon: "book",
    permission: "REPORT_CASH_BANK_LEDGER_VIEW",
    params: "cash-bank-period",
    // A book is a book *of* something: without a resource there is nothing to
    // show, so the report asks before it runs.
    subjectRequired: false,
  },
  {
    key: "cash_bank_balance",
    slug: "cash-bank-balance",
    module: "finance",
    name: "Saldo Kas & Bank",
    desc:
      "Saldo awal, total penerimaan, total pengeluaran, dan saldo akhir setiap " +
      "resource kas dan bank pada rentang tanggal yang dipilih.",
    icon: "wallet",
    permission: "REPORT_CASH_BANK_BALANCE_VIEW",
    params: "cash-bank-period",
    // Every resource at once is the useful default; narrowing to one is a
    // filter, not a precondition.
    subjectRequired: false,
  },
  {
    key: "ar_ledger",
    slug: "ar-ledger",
    module: "finance",
    name: "Buku Piutang",
    desc:
      "Setiap perubahan pada Piutang Usaha atau Uang Muka Customer per customer pada " +
      "rentang tanggal, masing-masing buku dengan arahnya sendiri.",
    icon: "book",
    permission: "REPORT_AR_LEDGER_VIEW",
    params: "ar-book",
    subjectRequired: false,
  },
  {
    key: "ar_balance",
    slug: "ar-balance",
    module: "finance",
    name: "Saldo Piutang",
    desc:
      "Saldo awal, bertambah, berkurang dan saldo akhir setiap customer, dengan item " +
      "penyusunnya: asal dokumennya dan progres penyelesaiannya.",
    icon: "wallet",
    permission: "REPORT_AR_LEDGER_VIEW",
    params: "ar-book",
    subjectRequired: false,
  },
  {
    key: "ar_aging",
    slug: "ar-aging",
    module: "finance",
    name: "Umur Piutang",
    desc:
      "Invoice yang belum lunas per customer menurut umur jatuh temponya, beserta uang " +
      "muka yang masih dipegang dan posisi bersihnya.",
    icon: "clock",
    permission: "REPORT_AR_AGING_VIEW",
    params: "ar-asof",
    subjectRequired: false,
  },
  {
    key: "customer_advance",
    slug: "customer-advance",
    module: "finance",
    name: "Uang Muka Customer",
    desc:
      "Uang muka yang sudah diterima dan belum dipakai invoice, per customer dan Sales " +
      "Order, dicocokkan dengan account Uang Muka Penjualan.",
    icon: "wallet",
    permission: "REPORT_CUSTOMER_ADVANCE_VIEW",
    params: "ar-asof",
    subjectRequired: false,
  },
  {
    key: "ap_ledger",
    slug: "ap-ledger",
    module: "finance",
    name: "Buku Hutang",
    desc: "Setiap perubahan pada Hutang Usaha atau Uang Muka Supplier per supplier pada rentang tanggal, masing-masing buku dengan arahnya sendiri.",
    icon: "book",
    permission: "REPORT_AP_LEDGER_VIEW",
    params: "ap-book",
    subjectRequired: false,
  },
  {
    key: "ap_balance",
    slug: "ap-balance",
    module: "finance",
    name: "Saldo Hutang",
    desc: "Saldo awal, bertambah, berkurang dan saldo akhir setiap supplier, dengan item penyusunnya: asal dokumennya dan progres penyelesaiannya.",
    icon: "wallet",
    permission: "REPORT_AP_LEDGER_VIEW",
    params: "ap-book",
    subjectRequired: false,
  },
  {
    key: "ap_aging",
    slug: "ap-aging",
    module: "finance",
    name: "Umur Hutang",
    desc: "Invoice pembelian yang belum lunas per supplier menurut umur jatuh temponya, beserta uang muka yang sudah dibayar dan posisi bersihnya.",
    icon: "clock",
    permission: "REPORT_AP_AGING_VIEW",
    params: "ap-asof",
    subjectRequired: false,
  },
  {
    key: "supplier_advance",
    slug: "supplier-advance",
    module: "finance",
    name: "Uang Muka Supplier",
    desc: "Uang muka yang sudah dibayar ke supplier dan belum dipakai invoice, per supplier dan Purchase Order, dicocokkan dengan account Uang Muka Pembelian.",
    icon: "wallet",
    permission: "REPORT_SUPPLIER_ADVANCE_VIEW",
    params: "ap-asof",
    subjectRequired: false,
  },
  {
    key: "stock_ledger",
    slug: "stock-ledger",
    module: "inventory",
    name: "Kartu Stok",
    desc: "Mutasi jumlah pada rentang tanggal, per barang dengan saldo awal dan akhir, atau per gudang.",
    icon: "book",
    permission: "REPORT_STOCK_LEDGER_VIEW",
    params: "stock-period",
    // A block per item or per warehouse; none chosen reads every one.
    subjectRequired: false,
  },
  {
    key: "stock_balance",
    slug: "stock-balance",
    module: "inventory",
    name: "Saldo Stok",
    desc: "Barang ada di gudang mana saja, atau gudang berisi barang apa saja, pada satu tanggal.",
    icon: "layers",
    permission: "REPORT_STOCK_BALANCE_VIEW",
    params: "stock-asof",
    subjectRequired: false,
  },
  {
    key: "stock_valuation_ledger",
    slug: "stock-valuation-ledger",
    module: "inventory",
    name: "Kartu Nilai Persediaan",
    desc: "Mutasi jumlah dan nilai per barang pada rentang tanggal, dengan saldo dan harga rata-rata setelahnya.",
    icon: "book",
    permission: "REPORT_STOCK_VALUATION_LEDGER_VIEW",
    params: "stock-period",
    subjectRequired: false,
  },
  {
    key: "stock_valuation",
    slug: "stock-valuation",
    module: "inventory",
    name: "Nilai Persediaan",
    desc: "Jumlah, nilai dan harga rata-rata per barang pada satu tanggal, dicocokkan dengan account Persediaan.",
    icon: "coin",
    permission: "REPORT_STOCK_VALUATION_VIEW",
    params: "stock-asof",
    subjectRequired: false,
  },
  {
    key: "general_ledger",
    slug: "general-ledger",
    module: "accounting",
    name: "General Ledger",
    desc:
      "Mutasi setiap account yang dipilih pada rentang tanggal, lengkap dengan saldo " +
      "awal dan saldo akhir — satu tabel per account.",
    icon: "tree",
    permission: "REPORT_GENERAL_LEDGER_VIEW",
    params: "account-period",
    // A ledger is a ledger *of* an account: without one there is nothing to
    // show. Several at once is the point, but zero is not a run.
    subjectRequired: false,
  },
  {
    key: "trial_balance",
    slug: "trial-balance",
    module: "accounting",
    name: "Trial Balance",
    desc:
      "Saldo awal, mutasi debit, mutasi kredit, dan saldo akhir seluruh account pada " +
      "rentang tanggal, per tipe dan kelompok — dengan uji keseimbangan debit dan kredit.",
    icon: "calc",
    permission: "REPORT_TRIAL_BALANCE_VIEW",
    params: "period",
    // Every account at once is the whole idea of a trial balance.
    subjectRequired: false,
  },
  {
    key: "profit_loss",
    slug: "profit-loss",
    module: "accounting",
    name: "Laba Rugi",
    desc:
      "Pendapatan, harga pokok dan beban per periode tahun buku — " +
      "bertingkat sampai Laba Bersih, dengan pembanding opsional.",
    icon: "trend",
    permission: "REPORT_PROFIT_LOSS_VIEW",
    params: "fiscal-period",
    // The statement covers the whole chart; the period is what is chosen, and
    // the route defaults it to the latest one.
    subjectRequired: false,
  },
  {
    key: "balance_sheet",
    slug: "balance-sheet",
    module: "accounting",
    name: "Neraca",
    desc:
      "Aktiva, pasiva dan ekuitas pada akhir periode tahun buku, " +
      "dengan laba rugi yang belum ditutup di ekuitas dan pembanding opsional.",
    icon: "scale",
    permission: "REPORT_BALANCE_SHEET_VIEW",
    params: "fiscal-period",
    subjectRequired: false,
  },
  // The production reports (R18, P209), read from the production ledger.
  {
    key: "wip_balance",
    slug: "wip-balance",
    module: "production",
    name: "Saldo Produksi",
    desc: "Barang ada di unit mana saja, atau unit berisi barang apa saja, menurut tahapnya pada satu tanggal.",
    icon: "layers",
    permission: "REPORT_WIP_BALANCE_VIEW",
    params: "production-asof",
    subjectRequired: false,
  },
  {
    key: "production_card",
    slug: "production-card",
    module: "production",
    name: "Kartu Produksi",
    desc: "Mutasi per unit atau per barang menurut tahapnya pada rentang tanggal, atau seluruh perjalanan sebuah No. Stok.",
    icon: "book",
    permission: "REPORT_PRODUCTION_CARD_VIEW",
    params: "production-period",
    subjectRequired: false,
  },
  {
    key: "trace",
    slug: "trace",
    module: "production",
    name: "Telusur Produksi",
    desc: "Dari sebuah No. Stok: mundur lewat setiap eksekusi sampai No. Stok dari supplier, maju sampai barang di unit, di stok, atau terkirim ke customer.",
    icon: "tree",
    permission: "REPORT_PRODUCTION_TRACE_VIEW",
    params: "production-lot",
    subjectRequired: true,
  },
  // Their value side, for finance (P436).
  {
    key: "partai_card",
    slug: "partai-card",
    module: "production",
    name: "Kartu Partai",
    desc: "Riwayat, biaya dan HPP setiap partai.",
    icon: "book",
    permission: "REPORT_PARTAI_CARD_VIEW",
    params: "production-period",
    subjectRequired: false,
  },
  {
    key: "production_value_card",
    slug: "production-value-card",
    module: "production",
    name: "Kartu Nilai Produksi",
    desc: "Mutasi nilai setiap No. Stok di produksi pada rentang tanggal.",
    icon: "trend",
    permission: "REPORT_PRODUCTION_VALUE_VIEW",
    params: "production-period",
    subjectRequired: false,
  },
  {
    key: "wip_value",
    slug: "wip-value",
    module: "production",
    name: "Saldo Nilai Produksi",
    desc: "Nilai WIP ada di unit mana, atau pada barang apa, pada satu tanggal.",
    icon: "layers",
    permission: "REPORT_WIP_VALUE_VIEW",
    params: "production-asof",
    subjectRequired: false,
  },
  // Makloon (step 6): HPP per fiscal period, closed ones as stored, the running one as it stands.
  {
    key: "makloon_hpp",
    slug: "hpp",
    module: "makloon",
    name: "HPP Makloon per Fiscal Period",
    desc: "Bahan terpakai, BOP, WIP akhir, hasil, HPP dan persediaan akhir per Kelompok HPP Makloon untuk setiap fiscal period.",
    icon: "trend",
    permission: "REPORT_MAKLOON_HPP_VIEW",
    params: "makloon-period",
    subjectRequired: false,
  },
] as const satisfies readonly ReportDef[];

export const REPORTS: readonly ReportDef[] = FIXED_REPORTS;

export type ReportKey = (typeof FIXED_REPORTS)[number]["key"];

const BY_SLUG = new Map<string, ReportDef>(REPORTS.map((r) => [r.slug, r]));

export function reportBySlug(slug: string): ReportDef | undefined {
  return BY_SLUG.get(slug);
}

/** `/finance/report/cash-bank-ledger` — the one place a report URL is built. */
export function reportHref(
  slug: string,
  params?: Record<string, string | number | null | undefined>
): string {
  const report = BY_SLUG.get(slug.replace(/\/export$/, ""));
  const base = `/${report?.module ?? "finance"}/report/${slug}`;
  if (!params) return base;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") {
      query.set(key, String(value));
    }
  }
  const search = query.toString();
  return search ? `${base}?${search}` : base;
}
