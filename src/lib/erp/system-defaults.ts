/**
 * The settings catalogue — every value the application assumes, and every
 * account a posting is sent to, declared in code (Claude-ERP.md P61).
 *
 * Declared in code for the same reason the permission catalogue is: a setting
 * is a branch somewhere in the application, so one that could be created at
 * runtime would be a row nothing reads. `sys_setting` holds only what each key
 * is currently set to.
 *
 * The catalogue is one store read by **two pages**, so two different kinds of
 * decision never share a screen:
 *
 * - **System Default** (`page: "default"`) — application-wide configuration:
 *   the base currency (shown, never set — it is a constant in `currency.ts`)
 *   and the PPN rate and DPP Nilai Lain factor every taxable document
 *   snapshots (P60), and the Gudang Transit stock transfers pass through (P300).
 * - **Account Mapping** (`page: "account"`) — where a kind of posting lands:
 *   the FX difference account and the two Laba/Rugi equity accounts, one each
 *   for the one company (P9, P23). A mapping is added only when the document
 *   that posts it is built. PPh accounts stay on each Jenis PPh (P44), and
 *   item accounts on the Kategori Item mapping (C25).
 *
 * - **Profil Perusahaan** (`page: "company"`) and **Tanda Tangan Dokumen**
 *   (`page: "signature"`) — the seller's identity a printed document carries,
 *   and who signs each printed document (P362). A document's signature slots
 *   are fixed by its format: `DOCUMENT_SIGNATURES` declares them, and the page
 *   only fills in who stands in each.
 *
 * Client-safe on purpose — no `server-only`, no database import: the settings
 * forms read the same catalogue the Server Action writes against.
 */
import type { IconName } from "@/components/icon";

export type SystemDefaultKey =
  | "company_name"
  | "company_trade_name"
  | "company_logo_file_id"
  | "company_nitku"
  | "company_pkp_status"
  | "company_pkp_date"
  | "company_phone"
  | "company_fax"
  | "company_email"
  | "company_website"
  | "company_address"
  | "company_city"
  | "company_province"
  | "company_postal_code"
  | "company_npwp"
  | "company_tax_name"
  | "company_nib"
  | "company_tax_address"
  | "company_doc_footer"
  | "sign_ar_advance_issuer_name"
  | "sign_permit_advance_issuer_name"
  | "sign_ar_invoice_issuer_name"
  | "sign_permit_invoice_issuer_name"
  | "fx_account"
  | "accumulated_pl_account"
  | "current_pl_account"
  | "sales_advance_account"
  | "output_vat_account"
  | "bank_charge_account"
  | "receivable_account"
  | "sales_revenue_account"
  | "sales_return_account"
  | "permit_advance_account"
  | "permit_revenue_account"
  | "permit_cost_account"
  | "goods_delivered_account"
  | "return_holding_account"
  | "sales_return_difference_account"
  | "cogs_account"
  | "inventory_account"
  | "stock_difference_account"
  | "purchase_return_difference_account"
  | "stock_revaluation_account"
  | "stock_disposal_account"
  | "stock_sample_account"
  | "stock_other_receipt_account"
  | "goods_received_account"
  | "payable_account"
  | "purchase_advance_account"
  | "input_vat_account"
  | "supplier_invoice_diff_account"
  | "supplier_invoice_tolerance"
  | "production_cost_payable_account"
  | "production_scrap_account"
  | "production_absorbed_account"
  | "production_variance_account"
  | "makloon_bop_applied_account"
  | "ppn_rate"
  | "ppn_dpp_other_numerator"
  | "ppn_dpp_other_denominator"
  | "transit_warehouse";

/** Which master a `ref` setting points at — a registry entity key. */
export type SystemDefaultRef = "acc_account" | "ref_warehouse";

/** The page a setting is edited on. */
export type SettingsPage = "default" | "account" | "company" | "signature";

export type SystemDefaultGroupKey =
  | "company_identity"
  | "company_address"
  | "company_tax"
  | "company_document"
  | "sign_ar_advance"
  | "sign_permit_advance"
  | "sign_ar_invoice"
  | "sign_permit_invoice"
  | "application"
  | "tax"
  | "purchase_rules"
  | "inventory"
  | "receipt"
  | "invoice"
  | "permit"
  | "delivery"
  | "purchase"
  | "production"
  | "makloon"
  | "fx"
  | "equity_pl";

export type SystemDefaultGroup = {
  key: SystemDefaultGroupKey;
  page: SettingsPage;
  name: string;
  desc: string;
  icon: IconName;
};

/** The cards the two pages are built from, in page order. */
export const SYSTEM_DEFAULT_GROUPS = [
  {
    key: "company_identity",
    page: "company",
    name: "Identitas",
    desc: "Nama dan kontak perusahaan yang tercetak di kop setiap dokumen dan di judul laporan yang diunduh.",
    icon: "build",
  },
  {
    key: "company_address",
    page: "company",
    name: "Alamat",
    desc: "Alamat perusahaan yang tercetak di kop dokumen.",
    icon: "pin",
  },
  {
    key: "company_tax",
    page: "company",
    name: "Pajak",
    desc: "Identitas pajak perusahaan sebagai penjual, untuk dokumen pajak.",
    icon: "scale",
  },
  {
    key: "company_document",
    page: "company",
    name: "Dokumen Cetak",
    desc: "Teks yang tercetak di kaki setiap dokumen.",
    icon: "print",
  },
  {
    key: "sign_ar_advance",
    page: "signature",
    name: "Uang Muka Penjualan",
    desc:
      "Nama di bawah Hormat kami pada Uang Muka Penjualan dan Proforma Invoice. Tercetak seperti tersimpan saat dicetak, juga pada " +
      "cetak ulang dokumen lama.",
    icon: "pen",
  },
  {
    key: "sign_permit_advance",
    page: "signature",
    name: "Uang Muka Perizinan",
    desc:
      "Nama di bawah Hormat kami pada Uang Muka Perizinan. Tercetak seperti tersimpan saat dicetak, juga pada " +
      "cetak ulang dokumen lama.",
    icon: "pen",
  },
  {
    key: "sign_ar_invoice",
    page: "signature",
    name: "Invoice Penjualan",
    desc:
      "Nama di bawah Hormat kami pada Invoice Penjualan. Tercetak seperti tersimpan saat dicetak, juga pada " +
      "cetak ulang dokumen lama.",
    icon: "pen",
  },
  {
    key: "sign_permit_invoice",
    page: "signature",
    name: "Invoice Perizinan",
    desc:
      "Nama di bawah Hormat kami pada Invoice Perizinan. Tercetak seperti tersimpan saat dicetak, juga pada " +
      "cetak ulang dokumen lama.",
    icon: "pen",
  },
  {
    key: "application",
    page: "default",
    name: "Aplikasi",
    desc:
      "Berlaku untuk seluruh pengguna. Base Currency adalah mata uang tempat seluruh buku diukur; ditetapkan " +
      "sekali dan tidak dapat diubah.",
    icon: "gear",
  },
  {
    key: "tax",
    page: "default",
    name: "Pajak",
    desc:
      "Tarif PPN dan faktor DPP Nilai Lain yang berlaku. Ubah hanya saat " +
      "ketentuan pajak berubah: setiap dokumen menyalin nilai yang berlaku " +
      "saat disimpan, sehingga dokumen yang sudah ada tidak ikut berubah.",
    icon: "scale",
  },
  {
    key: "purchase_rules",
    page: "default",
    name: "Pembelian",
    desc:
      "Batas selisih antara total tagihan supplier dan total Invoice Pembelian " +
      "yang dihitung dari Purchase Order. Selisih sampai batas ini dicatat ke " +
      "Account Selisih Tagihan Supplier; di atasnya Invoice Pembelian tidak dapat " +
      "diposting.",
    icon: "box",
  },
  {
    key: "inventory",
    page: "default",
    name: "Persediaan",
    desc:
      "Gudang Transit tempat stok berada selama Transfer Kirim belum diterima gudang tujuan. " +
      "Gudang ini tanpa lokasi, tidak bisa dipilih di dokumen gudang lain, dan tidak dapat " +
      "diganti selama masih menyimpan stok.",
    icon: "truck",
  },
  {
    key: "receipt",
    page: "account",
    name: "Penerimaan Penjualan",
    desc:
      "Account yang dipakai saat Penerimaan Kas & Bank diposting: kewajiban " +
      "uang muka dari customer, PPN Keluaran yang terutang, dan biaya transfer " +
      "yang dipotong bank. PPh yang dipotong customer memakai account pada " +
      "setiap Jenis PPh.",
    icon: "down",
  },
  {
    key: "invoice",
    page: "account",
    name: "Invoice Penjualan",
    desc:
      "Account yang dipakai saat Invoice Penjualan diposting: piutang usaha " +
      "atas barang yang ditagih dan penjualannya. Uang Muka Penjualan dan PPN " +
      "Keluaran memakai account pada Penerimaan Penjualan.",
    icon: "file",
  },
  {
    key: "permit",
    page: "account",
    name: "Perizinan",
    desc:
      "Account yang dipakai alur Perizinan: kewajiban atas Uang Muka Perizinan " +
      "yang diterima, pendapatan saat Invoice Perizinan diposting, dan biaya " +
      "perizinan yang dibayar. PPN Keluaran dan Piutang Usaha memakai account " +
      "pada Penerimaan Penjualan dan Invoice Penjualan.",
    icon: "clip",
  },
  {
    key: "delivery",
    page: "account",
    name: "Pengiriman Barang",
    desc:
      "Saat Delivery Note diposting, Persediaan pindah ke Barang Terkirim Belum " +
      "Ditagih; saat Invoice Penjualan diposting, nilainya menjadi HPP. Persediaan " +
      "dan HPP dipakai untuk barang yang Kategori Item-nya tidak menyebut account sendiri.",
    icon: "truck",
  },
  {
    key: "purchase",
    page: "account",
    name: "Pembelian",
    desc:
      "Account yang dipakai Receipt Note, Uang Muka Pembelian, Pengeluaran " +
      "Kas & Bank dan Invoice Pembelian. Persediaan dan Beban mengikuti " +
      "Kategori Item; PPh yang dipotong perusahaan memakai account pada " +
      "Jenis PPh pembelian.",
    icon: "box",
  },
  {
    key: "production",
    page: "account",
    name: "Produksi",
    desc:
      "Hutang atas setiap Tagihan Biaya, beban atas barang produksi yang " +
      "dimusnahkan, dan account yang dikredit saat penutupan bulan membebankan " +
      "biaya produksi. WIP tidak memiliki cadangan di sini: setiap Kategori Item " +
      "yang masuk produksi menentukan Account WIP-nya sendiri.",
    icon: "gear",
  },
  {
    key: "makloon",
    page: "account",
    name: "Makloon",
    desc:
      "Account yang dikredit Penutupan HPP Makloon sebesar BOP yang dibebankan " +
      "ke barang jadi makloon. WIP dan HPP mengikuti Kelompok HPP Makloon; " +
      "Persediaan barang jadi mengikuti Kategori Item.",
    icon: "layers",
  },
  {
    key: "fx",
    page: "account",
    name: "Selisih Kurs",
    desc:
      "Account tempat selisih kurs dicatat: gap antara nilai kewajiban saat " +
      "diakui dan harga currency yang dipakai melunasinya. Hanya terpakai " +
      "ketika dokumen mata uang asing diposting.",
    icon: "coin",
  },
  {
    key: "equity_pl",
    page: "account",
    name: "Laba/Rugi pada Ekuitas",
    desc:
      "Dua account ekuitas. Tahun Sebelumnya adalah tujuan posting saat " +
      "Fiscal Year ditutup, dan di bawahnya Neraca menampilkan laba rugi tiap " +
      "tahun yang belum ditutup; Tahun Berjalan adalah baris Neraca yang " +
      "nilainya dihitung, tidak pernah diposting.",
    icon: "calc",
  },
] as const satisfies readonly SystemDefaultGroup[];

type SystemDefaultBase = {
  key: SystemDefaultKey;
  /** Indonesian label shown on the settings page. */
  name: string;
  help: string;
  icon: IconName;
  group: SystemDefaultGroupKey;
};

export type SystemDefaultDef =
  | (SystemDefaultBase & {
      /** A `text` setting stores what was typed; empty is unset. */
      type: "text";
      /** When set, only this many digits are stored (separators dropped). */
      digits?: number;
      /** When set, only one of these is stored (a dropdown). */
      choices?: readonly string[];
      /** A date, stored as yyyy-mm-dd. */
      date?: true;
      /** Edited by its own control, not the generic text box (the logo). */
      custom?: true;
    })
  | (SystemDefaultBase & {
      /** A `ref` setting stores the referenced row's id as text. */
      type: "ref";
      /** Registry entity key the value points at. */
      ref: SystemDefaultRef;
    })
  | (SystemDefaultBase & {
      /** A `number` setting stores a figure as text; it is never empty. */
      type: "number";
      decimals: number;
      /** Exclusive lower bound and inclusive upper bound. */
      above: number;
      atMost: number;
      /** Typed in the percent field, with its `%`. */
      percent?: boolean;
    });

export const SYSTEM_DEFAULTS = [
  // ------------------------------------------------------ company (P362)
  //
  // The seller's identity (Company Setting, P28). `company_name` came from
  // System Default and keeps its key, so the downloaded reports still read it.
  {
    key: "company_name",
    name: "Nama Legal",
    help: "kop dokumen dan judul laporan yang diunduh",
    icon: "build",
    group: "company_identity",
    type: "text",
  },
  {
    key: "company_trade_name",
    name: "Nama Dagang",
    help: "nama yang dikenal pelanggan; kosong berarti sama dengan nama legal",
    icon: "build",
    group: "company_identity",
    type: "text",
  },
  {
    key: "company_logo_file_id",
    name: "Logo",
    help: "PNG atau JPG, maks. 1 MB",
    icon: "build",
    group: "company_identity",
    type: "text",
    custom: true,
  },
  {
    key: "company_nib",
    name: "NIB",
    help: "Nomor Induk Berusaha, 13 digit",
    icon: "tags",
    group: "company_identity",
    type: "text",
    digits: 13,
  },
  {
    key: "company_phone",
    name: "Telepon",
    help: "nomor kantor yang tercetak di kop",
    icon: "user",
    group: "company_identity",
    type: "text",
  },
  {
    key: "company_fax",
    name: "Fax",
    help: "tercetak di kop bersama Telepon",
    icon: "user",
    group: "company_identity",
    type: "text",
  },
  {
    key: "company_email",
    name: "Email",
    help: "alamat email yang tercetak di kop",
    icon: "user",
    group: "company_identity",
    type: "text",
  },
  {
    key: "company_website",
    name: "Website",
    help: "opsional",
    icon: "link",
    group: "company_identity",
    type: "text",
  },
  {
    key: "company_address",
    name: "Alamat",
    help: "nama jalan, nomor, RT/RW",
    icon: "pin",
    group: "company_address",
    type: "text",
  },
  {
    key: "company_city",
    name: "Kota / Kabupaten",
    help: "tercetak di baris kedua alamat dan di depan tanggal tanda tangan",
    icon: "pin",
    group: "company_address",
    type: "text",
  },
  {
    key: "company_province",
    name: "Provinsi",
    help: "tercetak di baris kedua alamat",
    icon: "pin",
    group: "company_address",
    type: "text",
  },
  {
    key: "company_postal_code",
    name: "Kode Pos",
    help: "tercetak di baris kedua alamat",
    icon: "pin",
    group: "company_address",
    type: "text",
  },
  {
    key: "company_npwp",
    name: "NPWP",
    help: "16 digit, tanpa titik",
    icon: "scale",
    group: "company_tax",
    type: "text",
    digits: 16,
  },
  {
    key: "company_nitku",
    name: "NITKU",
    help: "22 digit",
    icon: "scale",
    group: "company_tax",
    type: "text",
    digits: 22,
  },
  {
    key: "company_pkp_status",
    name: "Status PKP",
    help: "",
    icon: "scale",
    group: "company_tax",
    type: "text",
    choices: ["PKP", "Non-PKP"],
  },
  {
    key: "company_pkp_date",
    name: "Tanggal Pengukuhan PKP",
    help: "jika PKP",
    icon: "scale",
    group: "company_tax",
    type: "text",
    date: true,
  },
  {
    key: "company_tax_name",
    name: "Nama sesuai NPWP",
    help: "nama penjual pada dokumen pajak",
    icon: "scale",
    group: "company_tax",
    type: "text",
  },
  {
    key: "company_tax_address",
    name: "Alamat sesuai NPWP",
    help: "kosong berarti sama dengan alamat di atas",
    icon: "pin",
    group: "company_tax",
    type: "text",
  },
  {
    key: "company_doc_footer",
    name: "Catatan Kaki Dokumen",
    help: "mis. pembayaran dianggap sah setelah dana diterima",
    icon: "print",
    group: "company_document",
    type: "text",
  },

  // --------------------------------------------------- signatures (P362)
  //
  // One name per slot of `DOCUMENT_SIGNATURES`: no title is printed, and the
  // caption and the city come from the format and Profil Perusahaan (P411).
  {
    key: "sign_ar_advance_issuer_name",
    name: "Nama",
    help: "kosong tercetak sebagai garis kosong",
    icon: "user",
    group: "sign_ar_advance",
    type: "text",
  },
  {
    key: "sign_permit_advance_issuer_name",
    name: "Nama",
    help: "kosong tercetak sebagai garis kosong",
    icon: "user",
    group: "sign_permit_advance",
    type: "text",
  },
  {
    key: "sign_ar_invoice_issuer_name",
    name: "Nama",
    help: "kosong tercetak sebagai garis kosong",
    icon: "user",
    group: "sign_ar_invoice",
    type: "text",
  },
  {
    key: "sign_permit_invoice_issuer_name",
    name: "Nama",
    help: "kosong tercetak sebagai garis kosong",
    icon: "user",
    group: "sign_permit_invoice",
    type: "text",
  },

  // ------------------------------------------------------------------ tax
  //
  // PPN = round(Tarif PPN × round(DPP × pembilang / penyebut)) (P59, P60).
  // The factor is two whole numbers rather than a decimal because 11/12 has
  // no exact decimal form.
  {
    key: "ppn_rate",
    name: "Tarif PPN (%)",
    icon: "scale",
    type: "number",
    decimals: 2,
    above: 0,
    atMost: 100,
    percent: true,
    group: "tax",
    help: "dikalikan pada DPP Nilai Lain",
  },
  {
    key: "ppn_dpp_other_numerator",
    name: "DPP Nilai Lain — Pembilang",
    icon: "calc",
    type: "number",
    decimals: 0,
    above: 0,
    atMost: 1000,
    group: "tax",
    help: "DPP Nilai Lain = DPP × pembilang / penyebut",
  },
  {
    key: "ppn_dpp_other_denominator",
    name: "DPP Nilai Lain — Penyebut",
    icon: "calc",
    type: "number",
    decimals: 0,
    above: 0,
    atMost: 1000,
    group: "tax",
    help: "tidak boleh lebih kecil dari pembilang",
  },

  // ------------------------------------------------------------ inventory
  //
  // The stock transfer's transit warehouse (P300, Stock-Transfer-Plan.md §3.3).
  {
    key: "transit_warehouse",
    name: "Gudang Transit",
    icon: "truck",
    type: "ref",
    ref: "ref_warehouse",
    group: "inventory",
    help: "gudang tanpa lokasi, khusus barang dalam perjalanan",
  },
  // ------------------------------------------------------------- receipt
  //
  // Added with the document that posts them (P61): Penerimaan Kas & Bank.
  {
    key: "sales_advance_account",
    name: "Account Uang Muka Penjualan",
    icon: "wallet",
    type: "ref",
    ref: "acc_account",
    group: "receipt",
    help: "kewajiban atas uang muka yang diterima, per customer",
  },
  {
    key: "output_vat_account",
    name: "Account PPN Keluaran",
    icon: "scale",
    type: "ref",
    ref: "acc_account",
    group: "receipt",
    help: "PPN yang terutang saat uang muka diterima",
  },
  {
    key: "bank_charge_account",
    name: "Account Beban Bank",
    icon: "coin",
    type: "ref",
    ref: "acc_account",
    group: "receipt",
    help: "biaya transfer yang dipotong bank",
  },

  // ------------------------------------------------------------- invoice
  //
  // Added with the Invoice Penjualan (U22), one each for the company until the
  // Kategori Item mapping (C25) names them per category.
  {
    key: "receivable_account",
    name: "Account Piutang Usaha",
    icon: "wallet",
    type: "ref",
    ref: "acc_account",
    group: "invoice",
    help: "piutang customer atas invoice, per customer",
  },
  {
    key: "sales_revenue_account",
    name: "Account Penjualan",
    icon: "trend",
    type: "ref",
    ref: "acc_account",
    group: "invoice",
    help: "pendapatan atas barang yang ditagih",
  },
  {
    // The Credit Note Penjualan (P292): a contra account, so the Laba Rugi
    // keeps gross sales and their returns apart.
    key: "sales_return_account",
    name: "Account Retur Penjualan",
    icon: "trend",
    type: "ref",
    ref: "acc_account",
    group: "invoice",
    help: "pengurang penjualan atas barang yang dikembalikan customer",
  },

  // ------------------------------------------------------------- permit
  //
  // The Perizinan flow (P137, Perizinan-Concept.md Z22).
  {
    key: "permit_advance_account",
    name: "Account Uang Muka Perizinan",
    icon: "wallet",
    type: "ref",
    ref: "acc_account",
    group: "permit",
    help: "kewajiban atas uang muka perizinan yang diterima, per customer",
  },
  {
    key: "permit_revenue_account",
    name: "Account Pendapatan Perizinan",
    icon: "trend",
    type: "ref",
    ref: "acc_account",
    group: "permit",
    help: "pendapatan jasa pengurusan perizinan saat invoice diposting",
  },
  {
    key: "permit_cost_account",
    name: "Account Biaya Perizinan",
    icon: "coin",
    type: "ref",
    ref: "acc_account",
    group: "permit",
    help: "biaya perizinan yang dibayar sebesar realisasinya",
  },

  // ------------------------------------------------------------ delivery
  //
  // Added with the Delivery Note (U12), one each for the company until the
  // Kategori Item mapping (C25) names them per category.
  {
    key: "goods_delivered_account",
    name: "Account Barang Terkirim Belum Ditagih",
    icon: "truck",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "kliring antara Delivery Note dan Invoice Penjualan, per customer",
  },
  {
    key: "return_holding_account",
    name: "Account Penampung Retur Penjualan",
    icon: "clip",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "nilai barang yang kembali setelah ditagih, sampai Keputusan Retur dijalankan, per customer",
  },
  {
    key: "sales_return_difference_account",
    name: "Account Selisih Retur Penjualan",
    icon: "scale",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "selisih nilai barang yang dikirim atas Keputusan Retur dan nilai yang ditahan",
  },
  {
    key: "cogs_account",
    name: "Account HPP",
    icon: "trend",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "harga pokok barang yang ditagih",
  },
  {
    key: "inventory_account",
    name: "Account Persediaan",
    icon: "box",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "persediaan barang yang berkurang saat dikirim",
  },
  {
    key: "stock_difference_account",
    name: "Account Selisih Persediaan",
    icon: "scale",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "lawan Persediaan untuk selisih hitungan Stock Adjustment",
  },
  {
    key: "stock_revaluation_account",
    name: "Account Penyesuaian Nilai Persediaan",
    icon: "scale",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "lawan Persediaan untuk Stock Revaluation, nilai berubah tanpa kuantitas",
  },
  {
    key: "stock_disposal_account",
    name: "Account Beban Pemusnahan",
    icon: "trash",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "nilai barang Stock Issue Pemusnahan",
  },
  {
    key: "stock_sample_account",
    name: "Account Beban Pengambilan Sampel",
    icon: "layers",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "nilai barang Stock Issue Pengambilan Sampel",
  },
  {
    key: "stock_other_receipt_account",
    name: "Account Penerimaan Persediaan Lain-lain",
    icon: "down",
    type: "ref",
    ref: "acc_account",
    group: "delivery",
    help: "lawan Persediaan untuk Stock Receipt Penerimaan Lain-lain",
  },

  // ------------------------------------------------------------ purchase
  //
  // Added with the purchasing module (P121, P122), ahead of the documents
  // that post them, because they are its masters (Purchasing-Concept.md B5).
  {
    key: "supplier_invoice_tolerance",
    name: "Toleransi Selisih Tagihan Supplier (Rp)",
    icon: "scale",
    type: "number",
    decimals: 0,
    above: -1,
    atMost: 1_000_000_000,
    group: "purchase_rules",
    help: "0 berarti tagihan supplier harus sama persis",
  },
  {
    key: "purchase_return_difference_account",
    name: "Account Selisih Retur Pembelian",
    icon: "scale",
    type: "ref",
    ref: "acc_account",
    group: "purchase",
    help: "selisih nilai barang yang diretur ke supplier: nilai stok keluar dibanding nilai saat diterima",
  },
  {
    key: "goods_received_account",
    name: "Account Barang Diterima Belum Ditagih",
    icon: "box",
    type: "ref",
    ref: "acc_account",
    group: "purchase",
    help: "kliring antara Receipt Note dan Invoice Pembelian",
  },
  {
    key: "payable_account",
    name: "Account Hutang Usaha",
    icon: "wallet",
    type: "ref",
    ref: "acc_account",
    group: "purchase",
    help: "hutang ke supplier atas invoice, per supplier",
  },
  {
    key: "purchase_advance_account",
    name: "Account Uang Muka Pembelian",
    icon: "wallet",
    type: "ref",
    ref: "acc_account",
    group: "purchase",
    help: "uang muka yang dibayar ke supplier, per supplier",
  },
  {
    key: "input_vat_account",
    name: "Account PPN Masukan",
    icon: "scale",
    type: "ref",
    ref: "acc_account",
    group: "purchase",
    help: "PPN dari faktur pajak supplier",
  },
  {
    key: "supplier_invoice_diff_account",
    name: "Account Selisih Tagihan Supplier",
    icon: "calc",
    type: "ref",
    ref: "acc_account",
    group: "purchase",
    help: "selisih dalam toleransi antara tagihan supplier dan invoice",
  },

  // ----------------------------------------------------------- production
  //
  // WIP has no fallback here (R16): it is the Kategori Item's own.
  {
    key: "production_cost_payable_account",
    name: "Account Hutang Biaya Produksi",
    icon: "wallet",
    type: "ref",
    ref: "acc_account",
    group: "production",
    help: "sisi kredit setiap Tagihan Biaya; dilunasi oleh Pembayaran Biaya Produksi",
  },
  {
    key: "production_scrap_account",
    name: "Account Beban Pemusnahan Produksi",
    icon: "trash",
    type: "ref",
    ref: "acc_account",
    group: "production",
    help: "didebit senilai barang produksi yang dimusnahkan",
  },
  {
    key: "production_absorbed_account",
    name: "Account Biaya Produksi Dibebankan",
    icon: "layers",
    type: "ref",
    ref: "acc_account",
    group: "production",
    help: "dikredit saat penutupan bulan membebankan biaya produksi",
  },
  {
    // One account for the whole of production (P347): a period cost, not split by line or Unit, never charged to stock.
    key: "production_variance_account",
    name: "Account Varians Produksi",
    icon: "calc",
    type: "ref",
    ref: "acc_account",
    group: "production",
    help: "selisih biaya aktual dan standar saat Closing; biaya periode, tidak masuk persediaan",
  },
  {
    // Contra to the Jenis Biaya Makloon expense accounts (P390): the expenses keep the actual cost.
    key: "makloon_bop_applied_account",
    name: "Account BOP Makloon Dibebankan",
    icon: "layers",
    type: "ref",
    ref: "acc_account",
    group: "makloon",
    help: "dikredit Penutupan HPP Makloon sebesar BOP yang masuk ke barang jadi",
  },

  // ------------------------------------------------------------------ fx
  //
  // One account rather than a gain and a loss. A gain and a loss are the same
  // fact with opposite signs — the same payment produces one or the other
  // depending on which kurs was used — so netting them in one account is what
  // an accountant expects.
  {
    key: "fx_account",
    name: "Account Selisih Kurs",
    icon: "coin",
    type: "ref",
    ref: "acc_account",
    group: "fx",
    help: "hanya terpakai saat dokumen mata uang asing diposting",
  },

  // ---------------------------------------------------------- equity / P&L
  //
  // The **accumulated** account is a posting target: it is where a Fiscal
  // Year's result lands when the year is closed. It is also where the Neraca
  // anchors one computed line per year not closed yet, printed directly
  // beneath it. The **current** account is never posted to at all: the Neraca
  // places the reported year's result to date on it. Both are real accounts so
  // that the user decides what the lines are called and where they sit, by
  // editing the account; the report computes the figures.
  {
    key: "accumulated_pl_account",
    name: "Account Laba/Rugi Tahun Sebelumnya",
    icon: "hist",
    type: "ref",
    ref: "acc_account",
    group: "equity_pl",
    help: "tujuan posting saat Fiscal Year ditutup",
  },
  {
    key: "current_pl_account",
    name: "Account Laba/Rugi Tahun Berjalan",
    icon: "calc",
    type: "ref",
    ref: "acc_account",
    group: "equity_pl",
    help: "baris penyajian Neraca, tidak pernah diposting",
  },
] as const satisfies readonly SystemDefaultDef[];

/** What each key is set to; a key that has never been set reads as null. */
export type SystemDefaultValues = Record<SystemDefaultKey, string | null>;

export const EMPTY_SYSTEM_DEFAULTS: SystemDefaultValues = {
  company_name: null,
  company_phone: null,
  company_fax: null,
  company_email: null,
  company_website: null,
  company_address: null,
  company_city: null,
  company_province: null,
  company_postal_code: null,
  company_npwp: null,
  company_tax_name: null,
  company_nib: null,
  company_tax_address: null,
  company_trade_name: null,
  company_logo_file_id: null,
  company_nitku: null,
  company_pkp_status: null,
  company_pkp_date: null,
  company_doc_footer: null,
  sign_ar_advance_issuer_name: null,
  sign_permit_advance_issuer_name: null,
  sign_ar_invoice_issuer_name: null,
  sign_permit_invoice_issuer_name: null,
  fx_account: null,
  accumulated_pl_account: null,
  current_pl_account: null,
  sales_advance_account: null,
  output_vat_account: null,
  bank_charge_account: null,
  receivable_account: null,
  sales_revenue_account: null,
  sales_return_account: null,
  permit_advance_account: null,
  permit_revenue_account: null,
  permit_cost_account: null,
  goods_delivered_account: null,
  return_holding_account: null,
  sales_return_difference_account: null,
  cogs_account: null,
  inventory_account: null,
  stock_difference_account: null,
  purchase_return_difference_account: null,
  stock_revaluation_account: null,
  stock_disposal_account: null,
  stock_sample_account: null,
  stock_other_receipt_account: null,
  goods_received_account: null,
  payable_account: null,
  purchase_advance_account: null,
  input_vat_account: null,
  supplier_invoice_diff_account: null,
  supplier_invoice_tolerance: null,
  production_cost_payable_account: null,
  production_scrap_account: null,
  production_absorbed_account: null,
  production_variance_account: null,
  makloon_bop_applied_account: null,
  ppn_rate: null,
  ppn_dpp_other_numerator: null,
  ppn_dpp_other_denominator: null,
  transit_warehouse: null,
};

export function isSystemDefaultKey(key: string): key is SystemDefaultKey {
  return SYSTEM_DEFAULTS.some((d) => d.key === key);
}

export function systemDefaultDef(key: SystemDefaultKey): SystemDefaultDef {
  return SYSTEM_DEFAULTS.find((d) => d.key === key)!;
}

/** The settings belonging to one card, in catalogue order. */
export function systemDefaultsIn(
  group: SystemDefaultGroupKey
): readonly SystemDefaultDef[] {
  return SYSTEM_DEFAULTS.filter((d) => d.group === group);
}

/** The cards of one page. */
export function settingGroupsOn(page: SettingsPage): readonly SystemDefaultGroup[] {
  return SYSTEM_DEFAULT_GROUPS.filter((g) => g.page === page);
}

/** The page a key is edited on — and so which permission writes it. */
export function settingPageOf(key: SystemDefaultKey): SettingsPage {
  const group = systemDefaultDef(key).group;
  return SYSTEM_DEFAULT_GROUPS.find((g) => g.key === group)!.page;
}

/** A ref setting's value as a row id, or null when unset or unparseable. */
export function refValueOf(
  values: SystemDefaultValues,
  key: SystemDefaultKey
): number | null {
  const raw = values[key];
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Why a `number` setting's value cannot be stored, or null. The factor's two
 * halves are checked against each other: DPP Nilai Lain never exceeds the DPP.
 */
export function numberSettingProblem(
  def: Extract<SystemDefaultDef, { type: "number" }>,
  raw: string,
  values: Partial<SystemDefaultValues>
): string | null {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n)) return "Wajib diisi dengan angka.";
  if (def.decimals === 0 && !Number.isInteger(n)) return "Harus bilangan bulat.";
  if (!(n > def.above) || n > def.atMost) return `Harus lebih dari ${def.above} dan paling besar ${def.atMost}.`;
  if (def.key === "ppn_dpp_other_denominator") {
    const num = Number(values.ppn_dpp_other_numerator);
    if (Number.isFinite(num) && n < num) return "Penyebut tidak boleh lebih kecil dari pembilang.";
  }
  return null;
}

/**
 * The signature slots each printed document carries (P362), fixed by its
 * format: the page fills in who stands in a slot, never how many there are.
 * A printout reads its slots by key; one left empty prints as a blank line.
 * A slot someone outside the company signs by hand (a customer's *Diterima
 * oleh*) needs no setting and is drawn by the format alone.
 */
export const DOCUMENT_SIGNATURES = {
  ar_advance: [{ caption: "Hormat kami", name: "sign_ar_advance_issuer_name" }],
  permit_advance: [{ caption: "Hormat kami", name: "sign_permit_advance_issuer_name" }],
  ar_invoice: [{ caption: "Hormat kami", name: "sign_ar_invoice_issuer_name" }],
  permit_invoice: [{ caption: "Hormat kami", name: "sign_permit_invoice_issuer_name" }],
} as const satisfies Record<string, readonly { caption: string; name: SystemDefaultKey }[]>;

export type SignedDocument = keyof typeof DOCUMENT_SIGNATURES;

/** A document's slots as they print: the format's caption and the name, null when unset. */
export function documentSigners(values: SystemDefaultValues, doc: SignedDocument) {
  return DOCUMENT_SIGNATURES[doc].map((slot) => ({
    caption: slot.caption,
    name: values[slot.name] || null,
  }));
}

/**
 * What a printed document draws from Profil Perusahaan and Tanda Tangan Dokumen
 * (P411): the letterhead, the city before the date (the company's own) and
 * the signers. An empty setting prints empty, never refused (P362).
 */
export function documentPrintHeader(values: SystemDefaultValues, doc: SignedDocument) {
  const v = (key: SystemDefaultKey) => values[key]?.trim() || null;
  const phone = v("company_phone");
  const fax = v("company_fax");
  const contact =
    phone && fax
      ? phone === fax
        ? `Telepon & Fax : ${phone}`
        : `Telepon : ${phone} · Fax : ${fax}`
      : phone
        ? `Telepon : ${phone}`
        : fax
          ? `Fax : ${fax}`
          : null;
  const region = [v("company_city"), [v("company_province"), v("company_postal_code")].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  return {
    name: v("company_name"),
    addressLines: [v("company_address"), region || null].filter((l): l is string => !!l),
    contact,
    city: v("company_city"),
    signers: documentSigners(values, doc),
  };
}

/** A `text` setting's value as it is stored, or why it cannot be. */
export function textSettingValue(
  def: Extract<SystemDefaultDef, { type: "text" }>,
  raw: string
): { value: string | null } | { error: string } {
  const value = raw.trim();
  if (value && def.choices && !def.choices.includes(value)) return { error: "Pilihan tidak dikenali." };
  if (value && def.date && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { error: "Tanggal tidak valid." };
  if (!value || !def.digits) return { value: value || null };
  const digits = value.replace(/[\s.-]/g, "");
  return digits.length === def.digits && /^\d+$/.test(digits)
    ? { value: digits }
    : { error: `Harus ${def.digits} digit angka.` };
}
