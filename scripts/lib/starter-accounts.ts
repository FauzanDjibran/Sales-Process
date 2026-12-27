/**
 * Starter chart of accounts and the account pointers that hang off it
 * (Claude-ERP.md P130): the accounts every posting document needs, under the
 * seeded skeleton, then Account Mapping, the Kategori Item accounts and the
 * Jenis PPh accounts pointed at them, and the starter Jenis Biaya (R9).
 *
 * **Idempotent and additive, never overwriting.** An account is matched on its
 * name (case-insensitive) and created only when missing, with the next free
 * code and the next free number under its subcategory. A mapping, a Kategori
 * Item account or a Jenis PPh account is filled only where it is still empty,
 * so a chart the user built by hand keeps every choice they made.
 *
 * Shared by `scripts/seed-accounts.ts` (safe for production) and
 * `scripts/seed-makloon.ts` (development data).
 */
import { prisma } from "../../src/lib/prisma";
import { ENTITIES, CUSTOMER_CATEGORY, SUPPLIER_CATEGORY } from "../../src/lib/erp/entities";
import { nextCode } from "../../src/lib/erp/records";

type AccountSpec = {
  key: string;
  /** The seeded Account Subcategory the account sits under. */
  sub: string;
  name: string;
  normal: "Debit" | "Kredit";
  /** Every line names a Partner of this category (P25). */
  partner?: typeof CUSTOMER_CATEGORY | typeof SUPPLIER_CATEGORY;
  /** Posted by documents only; the manual journal refuses it (P16). */
  control?: boolean;
  note?: string;
};

const C = CUSTOMER_CATEGORY;
const S = SUPPLIER_CATEGORY;

export const STARTER_ACCOUNTS: AccountSpec[] = [
  // ---- assets
  { key: "ar", sub: "1.1.3", name: "Piutang Usaha", normal: "Debit", partner: C, control: true, note: "Tagihan invoice penjualan yang belum dibayar, per customer" },
  { key: "goodsDelivered", sub: "1.1.5", name: "Barang Terkirim Belum Ditagih", normal: "Debit", partner: C, control: true, note: "Kliring antara Delivery Note dan Invoice Penjualan, per customer" },
  { key: "invRaw", sub: "1.1.5", name: "Persediaan Bahan Baku", normal: "Debit", control: true },
  { key: "invPack", sub: "1.1.5", name: "Persediaan Bahan Kemas", normal: "Debit", control: true },
  { key: "invWip", sub: "1.1.5", name: "Persediaan Barang Setengah Jadi", normal: "Debit", control: true },
  { key: "inventory", sub: "1.1.5", name: "Persediaan Barang Jadi", normal: "Debit", control: true },
  { key: "invTrade", sub: "1.1.5", name: "Persediaan Barang Dagangan", normal: "Debit", control: true },
  { key: "invSupplies", sub: "1.1.5", name: "Persediaan Barang Habis Pakai", normal: "Debit", control: true },
  { key: "purchaseReturnHolding", sub: "1.1.6", name: "Penampung Retur Pembelian", normal: "Debit", partner: S, control: true, note: "Nilai barang yang diretur ke supplier setelah ditagih, menunggu Keputusan Retur Pembelian dijalankan, per supplier" },
  { key: "purchaseAdvance", sub: "1.1.6", name: "Uang Muka Pembelian", normal: "Debit", partner: S, control: true, note: "Uang muka yang sudah dibayar ke supplier, per supplier" },
  { key: "pph23", sub: "1.1.7", name: "PPh 23 Dibayar Dimuka", normal: "Debit", note: "PPh 23 yang dipotong customer — dikreditkan dengan bukti potong" },
  { key: "pph22", sub: "1.1.7", name: "PPh 22 Dibayar Dimuka", normal: "Debit", note: "PPh 22 yang dipungut pembeli atas barang" },
  { key: "wip", sub: "1.1.5", name: "Persediaan Barang Dalam Proses", normal: "Debit", control: true, note: "Nilai barang yang sedang berada di produksi (WIP), sebesar buku produksi" },
  { key: "accDepMachine", sub: "1.3.9", name: "Akumulasi Penyusutan Mesin & Peralatan", normal: "Kredit", note: "Lawan Biaya Penyusutan Mesin & Peralatan" },
  { key: "inputVat", sub: "1.1.7", name: "PPN Masukan", normal: "Debit", control: true, note: "PPN dari faktur pajak supplier" },
  // ---- liabilities
  { key: "ap", sub: "2.1.1", name: "Hutang Usaha", normal: "Kredit", partner: S, control: true, note: "Tagihan invoice pembelian yang belum dibayar, per supplier" },
  { key: "grir", sub: "2.1.1", name: "Barang Diterima Belum Ditagih", normal: "Kredit", partner: S, control: true, note: "Kliring antara Receipt Note dan Invoice Pembelian, per supplier" },
  { key: "vat", sub: "2.1.2", name: "PPN Keluaran", normal: "Kredit", control: true, note: "PPN terutang atas penyerahan dan uang muka" },
  { key: "pph23Payable", sub: "2.1.2", name: "Hutang PPh 23", normal: "Kredit", note: "PPh 23 yang dipotong dari supplier, disetor ke negara" },
  { key: "productionCostPayable", sub: "2.1.3", name: "Hutang Biaya Produksi", normal: "Kredit", note: "Biaya produksi (listrik, upah, jasa) yang sudah ditagih dan belum dibayar" },
  { key: "advance", sub: "2.1.4", name: "Uang Muka Penjualan", normal: "Kredit", partner: C, control: true, note: "Kewajiban menyerahkan barang atas uang muka yang sudah diterima" },
  { key: "returnHolding", sub: "2.1.4", name: "Penampung Retur Penjualan", normal: "Kredit", partner: C, control: true, note: "Nilai barang yang kembali setelah ditagih, menunggu Keputusan Retur dijalankan, per customer" },
  { key: "permitAdvance", sub: "2.1.4", name: "Uang Muka Perizinan", normal: "Kredit", partner: C, control: true, note: "Kewajiban mengurus perizinan atas uang muka yang sudah diterima, per customer" },
  // ---- equity
  { key: "capital", sub: "3.1.1", name: "Modal Disetor", normal: "Kredit" },
  { key: "plPrior", sub: "3.3.1", name: "Laba/Rugi Tahun Sebelumnya", normal: "Kredit" },
  { key: "plCurrent", sub: "3.4.1", name: "Laba/Rugi Tahun Berjalan", normal: "Kredit" },
  // ---- income
  { key: "sales", sub: "4.1.1", name: "Penjualan Barang", normal: "Kredit" },
  { key: "permitRevenue", sub: "4.1.1", name: "Pendapatan Perizinan", normal: "Kredit", note: "Pendapatan jasa pengurusan perizinan, diakui saat Invoice Perizinan diposting" },
  { key: "returns", sub: "4.1.8", name: "Retur Penjualan", normal: "Debit" },
  { key: "otherIncome", sub: "4.9.1", name: "Pendapatan Lain-lain", normal: "Kredit" },
  { key: "stockOtherReceipt", sub: "4.9.1", name: "Penerimaan Persediaan Lain-lain", normal: "Kredit", note: "Lawan Persediaan untuk barang yang masuk gudang tanpa dokumen sumber" },
  { key: "fx", sub: "4.9.1", name: "Laba/Rugi Selisih Kurs", normal: "Kredit" },
  { key: "freightIncome", sub: "4.9.1", name: "Pendapatan Ongkos Kirim", normal: "Kredit", note: "Ongkos kirim yang ditagih ke customer lewat Tagihan Lain-lain Penjualan" },
  // ---- costs and expenses
  { key: "cogs", sub: "5.1.1", name: "HPP Barang", normal: "Debit" },
  { key: "cogsTrade", sub: "5.1.1", name: "HPP Barang Dagangan", normal: "Debit" },
  { key: "prodVariance", sub: "5.1.1", name: "Varians Produksi", normal: "Debit", control: true, note: "Selisih biaya aktual dan standar, dijurnal Closing Costing Produksi" },
  { key: "toll", sub: "5.1.1", name: "Biaya Jasa Maklon", normal: "Debit" },
  { key: "permitCost", sub: "5.1.1", name: "Biaya Perizinan", normal: "Debit", note: "Biaya pengurusan perizinan yang dibayar sebesar realisasinya, tanpa pajak" },
  // Production cost (R9, R10): not Control Accounts, so a manual journal (e.g.
  // depreciation) may post to them too; the month-end close pools them.
  { key: "costLabor", sub: "5.1.1", name: "Biaya Tenaga Kerja Langsung", normal: "Debit", note: "Biaya produksi, dibebankan saat penutupan bulan" },
  { key: "costIndirectLabor", sub: "5.1.1", name: "Biaya Tenaga Kerja Tidak Langsung", normal: "Debit", note: "Biaya produksi, dibebankan saat penutupan bulan" },
  { key: "costUtility", sub: "5.1.1", name: "Biaya Listrik & Utilitas Pabrik", normal: "Debit", note: "Biaya produksi, dibebankan saat penutupan bulan" },
  { key: "costDepreciation", sub: "5.1.1", name: "Biaya Penyusutan Mesin & Peralatan", normal: "Debit", note: "Biaya produksi, dibebankan saat penutupan bulan" },
  { key: "costMaintenance", sub: "5.1.1", name: "Biaya Pemeliharaan Mesin", normal: "Debit", note: "Biaya produksi, dibebankan saat penutupan bulan" },
  { key: "costOverhead", sub: "5.1.1", name: "Biaya Overhead Pabrik Lain-lain", normal: "Debit", note: "Biaya produksi, dibebankan saat penutupan bulan" },
  { key: "costAbsorbed", sub: "5.1.1", name: "Biaya Produksi Dibebankan", normal: "Kredit", control: true, note: "Dikredit penutupan bulan sebesar biaya produksi yang dibebankan ke WIP, Persediaan dan HPP" },
  // Makloon (P390): WIP and HPP per Kelompok HPP, BOP contra; seed-makloon adds the groups.
  { key: "mklWip", sub: "1.1.5", name: "WIP Makloon", normal: "Debit", note: "Bahan kelompok Makloon yang dipakai; sisanya terbawa ke bulan berikutnya" },
  { key: "nmkWip", sub: "1.1.5", name: "WIP Non Makloon", normal: "Debit", note: "Bahan kelompok Non Makloon yang dipakai; sisanya terbawa ke bulan berikutnya" },
  { key: "mklHpp", sub: "5.1.1", name: "HPP Makloon", normal: "Debit" },
  { key: "nmkHpp", sub: "5.1.1", name: "HPP Non Makloon", normal: "Debit" },
  { key: "mklBopApplied", sub: "5.1.1", name: "BOP Makloon Dibebankan", normal: "Kredit", note: "Dikredit Penutupan HPP Makloon sebesar BOP yang masuk ke barang jadi" },
  { key: "mklCostLabor", sub: "5.1.1", name: "Biaya Tenaga Kerja Makloon", normal: "Debit", note: "Biaya makloon, dibebankan Penutupan HPP Makloon; terpisah dari biaya produksi" },
  { key: "mklCostUtility", sub: "5.1.1", name: "Biaya Listrik & Air Makloon", normal: "Debit", note: "Biaya makloon, dibebankan Penutupan HPP Makloon; terpisah dari biaya produksi" },
  { key: "mklCostMaintenance", sub: "5.1.1", name: "Biaya Pemeliharaan Mesin Makloon", normal: "Debit", note: "Biaya makloon, dibebankan Penutupan HPP Makloon; terpisah dari biaya produksi" },
  { key: "mklCostOverhead", sub: "5.1.1", name: "Biaya Overhead Makloon Lain-lain", normal: "Debit", note: "Biaya makloon, dibebankan Penutupan HPP Makloon; terpisah dari biaya produksi" },
  { key: "stockDifference", sub: "5.1.9", name: "Selisih Persediaan", normal: "Debit", note: "Selisih hitungan Stock Adjustment, kurang di debit" },
  { key: "purchaseReturnDifference", sub: "5.1.9", name: "Selisih Retur Pembelian", normal: "Debit", note: "Selisih nilai stok keluar dan nilai terima pada retur ke supplier" },
  { key: "salesReturnDifference", sub: "5.1.9", name: "Selisih Retur Penjualan", normal: "Debit", note: "Selisih nilai barang yang dikirim atas Keputusan Retur dan nilai saat barang itu diterima" },
  { key: "stockRevaluation", sub: "5.1.9", name: "Penyesuaian Nilai Persediaan", normal: "Debit", note: "Lawan Persediaan untuk Stock Revaluation, nilai turun di debit" },
  { key: "stockDisposal", sub: "5.1.9", name: "Beban Pemusnahan Persediaan", normal: "Debit", note: "Nilai barang gudang yang dimusnahkan" },
  { key: "stockSample", sub: "5.1.9", name: "Beban Pengambilan Sampel", normal: "Debit", note: "Nilai barang gudang yang diambil untuk uji atau contoh" },
  { key: "productionScrap", sub: "5.1.9", name: "Beban Pemusnahan Produksi", normal: "Debit", note: "Nilai barang produksi yang dimusnahkan" },
  { key: "freight", sub: "5.2.1", name: "Beban Pengiriman", normal: "Debit" },
  { key: "bankFee", sub: "5.3.1", name: "Beban Bank", normal: "Debit" },
  { key: "admin", sub: "5.3.1", name: "Beban Umum & Administrasi", normal: "Debit" },
  { key: "supplies", sub: "5.3.1", name: "Beban Bahan Habis Pakai", normal: "Debit", note: "Barang yang dibeli tanpa Kelola Stok" },
  { key: "maintenance", sub: "5.3.1", name: "Beban Pemeliharaan", normal: "Debit" },
  { key: "consulting", sub: "5.3.1", name: "Beban Jasa Profesional", normal: "Debit" },
  { key: "otherServices", sub: "5.3.1", name: "Beban Jasa Lain-lain", normal: "Debit" },
  { key: "rent", sub: "5.3.1", name: "Beban Sewa", normal: "Debit" },
  { key: "utility", sub: "5.3.1", name: "Beban Listrik & Air", normal: "Debit" },
  { key: "invoiceDiff", sub: "5.9.1", name: "Selisih Tagihan Supplier", normal: "Debit", note: "Selisih dalam toleransi antara tagihan supplier dan Invoice Pembelian" },
];

/** Account Mapping keys → the starter account each points at (P61). */
export const STARTER_MAPPINGS: [setting: string, account: string][] = [
  ["fx_account", "fx"],
  ["accumulated_pl_account", "plPrior"],
  ["current_pl_account", "plCurrent"],
  ["sales_advance_account", "advance"],
  ["output_vat_account", "vat"],
  ["bank_charge_account", "bankFee"],
  ["goods_delivered_account", "goodsDelivered"],
  ["return_holding_account", "returnHolding"],
  ["sales_return_difference_account", "salesReturnDifference"],
  ["cogs_account", "cogs"],
  ["inventory_account", "inventory"],
  ["stock_difference_account", "stockDifference"],
  ["purchase_return_holding_account", "purchaseReturnHolding"],
  ["purchase_return_difference_account", "purchaseReturnDifference"],
  ["stock_revaluation_account", "stockRevaluation"],
  ["stock_disposal_account", "stockDisposal"],
  ["stock_sample_account", "stockSample"],
  ["stock_other_receipt_account", "stockOtherReceipt"],
  ["receivable_account", "ar"],
  ["sales_revenue_account", "sales"],
  ["sales_return_account", "returns"],
  ["permit_advance_account", "permitAdvance"],
  ["permit_revenue_account", "permitRevenue"],
  ["permit_cost_account", "permitCost"],
  ["goods_received_account", "grir"],
  ["payable_account", "ap"],
  ["purchase_advance_account", "purchaseAdvance"],
  ["input_vat_account", "inputVat"],
  ["supplier_invoice_diff_account", "invoiceDiff"],
  ["production_cost_payable_account", "productionCostPayable"],
  ["production_scrap_account", "productionScrap"],
  ["production_absorbed_account", "costAbsorbed"],
  ["production_variance_account", "prodVariance"],
  ["makloon_bop_applied_account", "mklBopApplied"],
];

/**
 * Starter Jenis Biaya (R9): label, name and the expense account it books to.
 * Penyusutan has one so the close pools its account, though it is journalled
 * by hand rather than billed (R10).
 */
export const STARTER_COST_TYPES: [label: string, name: string, expense: string][] = [
  ["UPAH-LANGSUNG", "Upah Tenaga Kerja Langsung", "costLabor"],
  ["UPAH-TIDAK-LANGSUNG", "Upah Tenaga Kerja Tidak Langsung", "costIndirectLabor"],
  ["LISTRIK-PABRIK", "Listrik & Utilitas Pabrik", "costUtility"],
  ["PENYUSUTAN-MESIN", "Penyusutan Mesin & Peralatan", "costDepreciation"],
  ["PEMELIHARAAN-MESIN", "Pemeliharaan Mesin", "costMaintenance"],
  ["OVERHEAD-LAIN", "Overhead Pabrik Lain-lain", "costOverhead"],
];

/** Starter Jenis Tagihan Lain-lain (Tagihan-Lain-lain-Plan.md §3): label, name, side and account. */
export const STARTER_CHARGE_TYPES: [label: string, name: string, usage: "Sales" | "Purchase", account: string][] = [
  ["ONGKIR", "Ongkos Kirim", "Sales", "freightIncome"],
  ["DOK-EKSPOR", "Biaya Dokumen Ekspor", "Sales", "otherIncome"],
  ["HANDLING", "Handling / THC", "Sales", "otherIncome"],
  ["ASURANSI", "Asuransi Pengiriman", "Sales", "otherIncome"],
  ["LAIN-JUAL", "Biaya Lain-lain", "Sales", "otherIncome"],
  ["ONGKIR-BELI", "Ongkos Kirim Pembelian", "Purchase", "freight"],
  ["EKSPEDISI", "Jasa Ekspedisi / EMKL", "Purchase", "freight"],
  ["SEWA", "Sewa", "Purchase", "rent"],
  ["LISTRIK", "Listrik & Air", "Purchase", "utility"],
  ["LAIN-BELI", "Biaya Lain-lain", "Purchase", "admin"],
];

/** Jenis PPh label → its account: PPh Dibayar Dimuka for sales, Hutang PPh for purchases (P122). */
export const STARTER_WHT_ACCOUNTS: [whtLabel: string, account: string][] = [
  ["PPH22", "pph22"],
  ["PPH23", "pph23"],
  ["PPH23-15", "pph23"],
  ["PPH23-BELI", "pph23Payable"],
];

/** Kategori Item → [Persediaan, HPP, Beban]; a Jasa category takes Beban only (P122); a Barang category also takes WIP (R16). */
export const STARTER_CATEGORY_ACCOUNTS: [category: string, inventory: string | null, cogs: string | null, expense: string][] = [
  ["BHN-BAKU", "invRaw", "cogs", "supplies"],
  ["BHN-KEMAS", "invPack", "cogs", "supplies"],
  ["BRG-SETENGAH-JADI", "invWip", "cogs", "supplies"],
  ["BRG-JADI", "inventory", "cogs", "supplies"],
  ["BRG-DAGANG", "invTrade", "cogsTrade", "supplies"],
  ["BRG-HABIS-PAKAI", "invSupplies", "cogs", "supplies"],
  ["JASA-PEMELIHARAAN", null, null, "maintenance"],
  ["JASA-KONSULTASI", null, null, "consulting"],
  ["JASA-PENGIRIMAN", null, null, "freight"],
  ["JASA-MAKLON", null, null, "toll"],
  ["JASA-LAIN", null, null, "otherServices"],
];

const accountEntity = () => {
  const e = ENTITIES.find((x) => x.key === "acc_account");
  if (!e) throw new Error("Registry entity acc_account not found");
  return e;
};

/** The next free account number directly under a subcategory: `1.1.3` → `1.1.3.2`. */
export async function nextAccountLabel(sub: string): Promise<string> {
  const rows = await prisma.accAccount.findMany({
    where: { account_label: { startsWith: `${sub}.` } },
    select: { account_label: true },
  });
  let max = 0;
  for (const r of rows) {
    const n = Number(r.account_label.slice(sub.length + 1).split(".")[0]);
    if (Number.isInteger(n) && n > max) max = n;
  }
  return `${sub}.${max + 1}`;
}

export type StarterAccountsResult = {
  /** Starter key → account id, for the accounts found or created. */
  accountId: Map<string, number>;
  /** What was created or filled, by kind. */
  made: Record<string, number>;
};

/** Create the starter accounts and fill every empty pointer to them. */
export async function seedStarterAccounts(actor: number): Promise<StarterAccountsResult> {
  const made: Record<string, number> = {};
  const tally = (what: string) => (made[what] = (made[what] ?? 0) + 1);

  const categories = new Map(
    (await prisma.sysPartnerCategory.findMany()).map((c) => [c.category_label, c.id]),
  );

  const accountId = new Map<string, number>();
  for (const a of STARTER_ACCOUNTS) {
    let row = await prisma.accAccount.findFirst({ where: { account_name: { equals: a.name, mode: "insensitive" } } });
    if (!row) {
      const sub = await prisma.accAccountSubcategory.findFirst({ where: { subcategory_label: a.sub } });
      if (!sub) throw new Error(`Account subcategory ${a.sub} is missing. Run \`npm run db:seed\` first.`);
      const partnerCategory = a.partner ? categories.get(a.partner) : null;
      if (a.partner && !partnerCategory) throw new Error(`Partner Category ${a.partner} is missing. Run \`npm run db:seed\` first.`);
      row = await prisma.accAccount.create({
        data: {
          account_code: await nextCode(accountEntity()),
          account_label: await nextAccountLabel(a.sub),
          account_name: a.name,
          account_subcategory_id: sub.id,
          is_postable: true,
          normal_balance: a.normal,
          is_control_account: Boolean(a.control),
          require_partner: Boolean(a.partner),
          partner_category_id: partnerCategory ?? null,
          note: a.note ?? null,
          created_by: actor,
        },
      });
      await prisma.auditLog.create({
        data: { entity_key: "acc_account", row_id: row.id, action: "TAMBAH", event: "create", by: actor },
      });
      tally("accounts");
    }
    accountId.set(a.key, row.id);
  }

  // ---- Account Mapping — only where still empty.
  for (const [key, account] of STARTER_MAPPINGS) {
    const current = await prisma.sysSetting.findUnique({ where: { setting_key: key } });
    if (current?.setting_value) continue;
    const value = String(accountId.get(account));
    await prisma.sysSetting.upsert({
      where: { setting_key: key },
      update: { setting_value: value, updated_by: actor },
      create: { setting_key: key, setting_value: value, updated_by: actor },
    });
    tally("account mappings");
  }

  // ---- Jenis PPh accounts — only where still empty.
  for (const [whtLabel, account] of STARTER_WHT_ACCOUNTS) {
    const done = await prisma.refWithholdingTax.updateMany({
      where: { wht_label: whtLabel, account_id: null },
      data: { account_id: accountId.get(account), updated_by: actor },
    });
    if (done.count) tally("jenis PPh accounts");
  }

  // ---- Kategori Item accounts — each column only where still empty.
  for (const [label, inventory, cogs, expense] of STARTER_CATEGORY_ACCOUNTS) {
    const category = await prisma.sysItemCategory.findFirst({ where: { category_label: label } });
    if (!category) continue;
    const want = {
      inventory_account_id: inventory ? accountId.get(inventory)! : null,
      cogs_account_id: cogs ? accountId.get(cogs)! : null,
      wip_account_id: inventory ? accountId.get("wip")! : null,
      expense_account_id: accountId.get(expense)!,
    };
    const current = await prisma.accItemCategoryAccount.findUnique({ where: { category_id: category.id } });
    const fill = {
      inventory_account_id: current?.inventory_account_id ?? want.inventory_account_id,
      cogs_account_id: current?.cogs_account_id ?? want.cogs_account_id,
      wip_account_id: current?.wip_account_id ?? want.wip_account_id,
      expense_account_id: current?.expense_account_id ?? want.expense_account_id,
    };
    if (
      current &&
      current.inventory_account_id === fill.inventory_account_id &&
      current.cogs_account_id === fill.cogs_account_id &&
      current.wip_account_id === fill.wip_account_id &&
      current.expense_account_id === fill.expense_account_id
    ) continue;
    const row = await prisma.accItemCategoryAccount.upsert({
      where: { category_id: category.id },
      update: { ...fill, updated_by: actor },
      create: { category_id: category.id, ...fill, created_by: actor },
    });
    await prisma.auditLog.create({
      data: { entity_key: "acc_item_category_account", row_id: row.id, action: "UPDATE", event: "update", by: actor },
    });
    tally("kategori item accounts");
  }

  // ---- Jenis Biaya — created only when none has its label.
  const costTypeEntity = ENTITIES.find((x) => x.key === "acc_cost_type");
  if (!costTypeEntity) throw new Error("Registry entity acc_cost_type not found");
  for (const [label, name, expense] of STARTER_COST_TYPES) {
    if (await prisma.accCostType.findFirst({ where: { cost_type_label: { equals: label, mode: "insensitive" } } })) continue;
    const row = await prisma.accCostType.create({
      data: { cost_type_code: await nextCode(costTypeEntity), cost_type_label: label, cost_type_name: name, expense_account_id: accountId.get(expense)!, created_by: actor },
    });
    await prisma.auditLog.create({ data: { entity_key: "acc_cost_type", row_id: row.id, action: "TAMBAH", event: "create", by: actor } });
    tally("jenis biaya");
  }

  // ---- Jenis Tagihan Lain-lain — created only when none has its label.
  const chargeEntity = ENTITIES.find((x) => x.key === "ref_charge_type");
  if (!chargeEntity) throw new Error("Registry entity ref_charge_type not found");
  for (const [label, name, usage, account] of STARTER_CHARGE_TYPES) {
    if (await prisma.refChargeType.findFirst({ where: { charge_label: { equals: label, mode: "insensitive" } } })) continue;
    const row = await prisma.refChargeType.create({
      data: { charge_code: await nextCode(chargeEntity), charge_label: label, charge_name: name, usage, account_id: accountId.get(account)!, created_by: actor },
    });
    await prisma.auditLog.create({ data: { entity_key: "ref_charge_type", row_id: row.id, action: "TAMBAH", event: "create", by: actor } });
    tally("jenis tagihan lain-lain");
  }

  return { accountId, made };
}
