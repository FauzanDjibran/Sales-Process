/**
 * The permission catalogue — the single place every capability in the system is
 * declared.
 *
 * A permission is ONE atomic capability. Roles bundle permissions; users hold
 * roles. There is no other path to a permission, so authorization always has
 * exactly one source of truth (see CLAUDE.md §12, "RBAC is role-based only").
 *
 * Codes are stable identifiers used by business logic. Names are Indonesian UI
 * copy and may change freely — never branch on a name.
 *
 * This module is deliberately free of `server-only` and of any database import:
 * client components reference the same codes the server enforces, so the UI can
 * never drift onto a permission the server does not know about.
 *
 * Menu access and actions are separate permissions on purpose. Seeing a module
 * is not permission to create, edit, approve, reject or post inside it.
 */

export type PermissionModule =
  | "dashboard"
  | "master"
  | "sales"
  | "purchasing"
  | "costing"
  | "makloon"
  | "production"
  | "inventory"
  | "accounting"
  | "finance"
  | "tax"
  | "settings"
  | "database";

export type PermissionDef = {
  code: string;
  /** Indonesian label shown in the role matrix. */
  name: string;
  module: PermissionModule;
  description?: string;
};

/**
 * Entries are grouped by module and, within a module, menu access first. Adding
 * a module means adding its rows here — nothing else in the catalogue changes.
 */
export const PERMISSIONS = [
  // ---------------------------------------------------------------- dashboard
  { code: "MENU_DASHBOARD_ACCESS", name: "Akses menu Dashboard", module: "dashboard" },

  // ---------------------------------------------------------------- master
  { code: "MENU_MASTER_ACCESS", name: "Akses menu Master", module: "master" },

  { code: "PARTNER_VIEW", name: "Lihat Partner", module: "master" },
  { code: "PARTNER_CREATE", name: "Tambah Partner", module: "master" },
  { code: "PARTNER_EDIT", name: "Ubah Partner", module: "master" },
  { code: "PARTNER_ACTIVATE", name: "Aktifkan Partner", module: "master" },
  { code: "PARTNER_DEACTIVATE", name: "Nonaktifkan Partner", module: "master" },

  { code: "CASH_BANK_VIEW", name: "Lihat Kas & Bank", module: "master" },
  { code: "CASH_BANK_CREATE", name: "Tambah Kas & Bank", module: "master" },
  { code: "CASH_BANK_EDIT", name: "Ubah Kas & Bank", module: "master" },
  { code: "CASH_BANK_ACTIVATE", name: "Aktifkan Kas & Bank", module: "master" },
  { code: "CASH_BANK_DEACTIVATE", name: "Nonaktifkan Kas & Bank", module: "master" },

  { code: "ITEM_VIEW", name: "Lihat Item", module: "master" },
  { code: "ITEM_CREATE", name: "Tambah Item", module: "master" },
  { code: "ITEM_EDIT", name: "Ubah Item", module: "master" },
  { code: "ITEM_ACTIVATE", name: "Aktifkan Item", module: "master" },
  { code: "ITEM_DEACTIVATE", name: "Nonaktifkan Item", module: "master" },

  { code: "CURRENCY_VIEW", name: "Lihat Currency", module: "master" },
  { code: "CURRENCY_CREATE", name: "Tambah Currency", module: "master" },
  { code: "CURRENCY_EDIT", name: "Ubah Currency", module: "master" },
  { code: "CURRENCY_ACTIVATE", name: "Aktifkan Currency", module: "master" },
  { code: "CURRENCY_DEACTIVATE", name: "Nonaktifkan Currency", module: "master" },
  { code: "EXCHANGE_RATE_VIEW", name: "Lihat Kurs", module: "master" },
  { code: "EXCHANGE_RATE_CREATE", name: "Tambah Kurs", module: "master" },
  { code: "EXCHANGE_RATE_EDIT", name: "Ubah Kurs", module: "master" },
  { code: "EXCHANGE_RATE_ACTIVATE", name: "Aktifkan Kurs", module: "master" },
  { code: "EXCHANGE_RATE_DEACTIVATE", name: "Nonaktifkan Kurs", module: "master" },

  { code: "UOM_VIEW", name: "Lihat Satuan", module: "master" },
  { code: "UOM_CREATE", name: "Tambah Satuan", module: "master" },
  { code: "UOM_EDIT", name: "Ubah Satuan", module: "master" },
  { code: "UOM_ACTIVATE", name: "Aktifkan Satuan", module: "master" },
  { code: "UOM_DEACTIVATE", name: "Nonaktifkan Satuan", module: "master" },

  { code: "PAYMENT_TERM_VIEW", name: "Lihat Termin Pembayaran", module: "master" },
  { code: "PAYMENT_TERM_CREATE", name: "Tambah Termin Pembayaran", module: "master" },
  { code: "PAYMENT_TERM_EDIT", name: "Ubah Termin Pembayaran", module: "master" },
  { code: "PAYMENT_TERM_ACTIVATE", name: "Aktifkan Termin Pembayaran", module: "master" },
  { code: "PAYMENT_TERM_DEACTIVATE", name: "Nonaktifkan Termin Pembayaran", module: "master" },

  { code: "WAREHOUSE_VIEW", name: "Lihat Gudang", module: "master" },
  { code: "WAREHOUSE_CREATE", name: "Tambah Gudang", module: "master" },
  { code: "WAREHOUSE_EDIT", name: "Ubah Gudang", module: "master" },
  { code: "WAREHOUSE_ACTIVATE", name: "Aktifkan Gudang", module: "master" },
  { code: "WAREHOUSE_DEACTIVATE", name: "Nonaktifkan Gudang", module: "master" },
  { code: "WAREHOUSE_LOCATION_VIEW", name: "Lihat Lokasi Gudang", module: "master" },
  { code: "WAREHOUSE_LOCATION_CREATE", name: "Tambah Lokasi Gudang", module: "master" },
  { code: "WAREHOUSE_LOCATION_EDIT", name: "Ubah Lokasi Gudang", module: "master" },
  { code: "WAREHOUSE_LOCATION_ACTIVATE", name: "Aktifkan Lokasi Gudang", module: "master" },
  { code: "WAREHOUSE_LOCATION_DEACTIVATE", name: "Nonaktifkan Lokasi Gudang", module: "master" },
  { code: "UNIT_VIEW", name: "Lihat Unit", module: "master" },
  { code: "UNIT_CREATE", name: "Tambah Unit", module: "master" },
  { code: "UNIT_EDIT", name: "Ubah Unit", module: "master" },
  { code: "UNIT_ACTIVATE", name: "Aktifkan Unit", module: "master" },
  { code: "UNIT_DEACTIVATE", name: "Nonaktifkan Unit", module: "master" },
  { code: "WORKSTATION_VIEW", name: "Lihat Workstation", module: "master" },
  { code: "WORKSTATION_CREATE", name: "Tambah Workstation", module: "master" },
  { code: "WORKSTATION_EDIT", name: "Ubah Workstation", module: "master" },
  { code: "WORKSTATION_ACTIVATE", name: "Aktifkan Workstation", module: "master" },
  { code: "WORKSTATION_DEACTIVATE", name: "Nonaktifkan Workstation", module: "master" },
  { code: "LINE_VIEW", name: "Lihat Line Produksi", module: "master" },
  { code: "LINE_CREATE", name: "Tambah Line Produksi", module: "master" },
  { code: "LINE_EDIT", name: "Ubah Line Produksi", module: "master" },
  { code: "LINE_ACTIVATE", name: "Aktifkan Line Produksi", module: "master" },
  { code: "LINE_DEACTIVATE", name: "Nonaktifkan Line Produksi", module: "master" },
  { code: "ROUTING_VIEW", name: "Lihat Routing", module: "master" },
  { code: "ROUTING_CREATE", name: "Tambah Routing", module: "master" },
  { code: "ROUTING_EDIT", name: "Ubah Routing", module: "master" },
  { code: "ROUTING_ACTIVATE", name: "Aktifkan Routing", module: "master" },
  { code: "ROUTING_DEACTIVATE", name: "Nonaktifkan Routing", module: "master" },

  { code: "WITHHOLDING_TAX_VIEW", name: "Lihat Jenis PPh", module: "master" },
  { code: "WITHHOLDING_TAX_CREATE", name: "Tambah Jenis PPh", module: "master" },
  { code: "WITHHOLDING_TAX_EDIT", name: "Ubah Jenis PPh", module: "master" },
  { code: "WITHHOLDING_TAX_ACTIVATE", name: "Aktifkan Jenis PPh", module: "master" },
  { code: "WITHHOLDING_TAX_DEACTIVATE", name: "Nonaktifkan Jenis PPh", module: "master" },
  { code: "CHARGE_TYPE_VIEW", name: "Lihat Jenis Tagihan Lain-lain", module: "master" },
  { code: "CHARGE_TYPE_CREATE", name: "Tambah Jenis Tagihan Lain-lain", module: "master" },
  { code: "CHARGE_TYPE_EDIT", name: "Ubah Jenis Tagihan Lain-lain", module: "master" },
  { code: "CHARGE_TYPE_ACTIVATE", name: "Aktifkan Jenis Tagihan Lain-lain", module: "master" },
  { code: "CHARGE_TYPE_DEACTIVATE", name: "Nonaktifkan Jenis Tagihan Lain-lain", module: "master" },
  { code: "PERMIT_TYPE_VIEW", name: "Lihat Jenis Perizinan", module: "master" },
  { code: "PERMIT_TYPE_CREATE", name: "Tambah Jenis Perizinan", module: "master" },
  { code: "PERMIT_TYPE_EDIT", name: "Ubah Jenis Perizinan", module: "master" },
  { code: "PERMIT_TYPE_ACTIVATE", name: "Aktifkan Jenis Perizinan", module: "master" },
  { code: "PERMIT_TYPE_DEACTIVATE", name: "Nonaktifkan Jenis Perizinan", module: "master" },

  { code: "PARTNER_CATEGORY_VIEW", name: "Lihat Partner Category", module: "settings" },
  { code: "PARTNER_CATEGORY_CREATE", name: "Tambah Partner Category", module: "settings" },
  { code: "PARTNER_CATEGORY_EDIT", name: "Ubah Partner Category", module: "settings" },
  { code: "PARTNER_CATEGORY_ACTIVATE", name: "Aktifkan Partner Category", module: "settings" },
  { code: "PARTNER_CATEGORY_DEACTIVATE", name: "Nonaktifkan Partner Category", module: "settings" },

  // ---------------------------------------------------------------- accounting
  // -------------------------------------------------------------------- sales
  { code: "MENU_SALES_ACCESS", name: "Akses menu Penjualan", module: "sales" },
  { code: "CUSTOMER_ORDER_VIEW", name: "Lihat PO Customer", module: "sales", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "CUSTOMER_ORDER_CREATE", name: "Buat PO Customer", module: "sales", description: "Membuat Draft baru, termasuk lewat Salin." },
  { code: "CUSTOMER_ORDER_EDIT", name: "Ubah PO Customer", module: "sales", description: "Hanya selama masih Draft." },
  { code: "CUSTOMER_ORDER_SUBMIT", name: "Ajukan PO Customer", module: "sales", description: "Mengunci Draft dan mengajukannya untuk disetujui." },
  { code: "CUSTOMER_ORDER_APPROVE", name: "Setujui / Tolak PO Customer", module: "sales", description: "Menjadikan pesanan yang diajukan Open, atau menolaknya dengan alasan." },
  { code: "CUSTOMER_ORDER_CANCEL", name: "Batalkan PO Customer", module: "sales", description: "Hanya Draft, dengan alasan." },
  { code: "CUSTOMER_ORDER_CLOSE", name: "Tutup PO Customer", module: "sales", description: "Menutup pesanan Open walaupun belum seluruhnya dikirim, dengan alasan, bila tidak ada Sales Order yang masih berjalan." },
  { code: "PERMIT_REQUEST_VIEW", name: "Lihat Pengajuan Perizinan", module: "sales", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PERMIT_REQUEST_CREATE", name: "Buat Pengajuan Perizinan", module: "sales" },
  { code: "PERMIT_REQUEST_EDIT", name: "Ubah Pengajuan Perizinan", module: "sales", description: "Hanya selama masih Draft." },
  { code: "PERMIT_REQUEST_SUBMIT", name: "Ajukan Pengajuan Perizinan", module: "sales", description: "Mengunci Draft dan mengajukannya untuk disetujui." },
  { code: "PERMIT_REQUEST_APPROVE", name: "Setujui / Tolak Pengajuan Perizinan", module: "sales" },
  { code: "PERMIT_REQUEST_CANCEL", name: "Batalkan Pengajuan Perizinan", module: "sales", description: "Draft, atau yang disetujui tanpa Uang Muka Perizinan yang berlaku, dengan alasan." },
  { code: "PERMIT_REQUEST_CLOSE", name: "Tutup Pengajuan Perizinan", module: "sales", description: "Menutup Pengajuan yang tidak akan direalisasi lagi, dengan alasan." },
  { code: "PERMIT_REALIZATION_VIEW", name: "Lihat Realisasi Perizinan", module: "sales", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PERMIT_REALIZATION_CREATE", name: "Buat Realisasi Perizinan", module: "sales" },
  { code: "PERMIT_REALIZATION_EDIT", name: "Ubah Realisasi Perizinan", module: "sales", description: "Hanya selama masih Draft." },
  { code: "PERMIT_REALIZATION_ISSUE", name: "Terbitkan Realisasi Perizinan", module: "sales" },
  { code: "PERMIT_REALIZATION_CANCEL", name: "Batalkan Realisasi Perizinan", module: "sales", description: "Draft, atau yang diterbitkan selama belum ditagih atau dibayar biayanya, dengan alasan." },
  { code: "SALES_ORDER_VIEW", name: "Lihat Sales Order", module: "sales", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "SALES_ORDER_CREATE", name: "Buat Sales Order", module: "sales", description: "Membuat Draft dari PO Customer berstatus Open." },
  { code: "SALES_ORDER_EDIT", name: "Ubah Sales Order", module: "sales", description: "Hanya selama masih Draft." },
  { code: "SALES_ORDER_SUBMIT", name: "Ajukan Sales Order", module: "sales", description: "Mengunci Draft dan mengajukannya untuk disetujui." },
  { code: "SALES_ORDER_APPROVE", name: "Setujui / Tolak Sales Order", module: "sales", description: "Menjadikan Sales Order yang diajukan Pra-SO, atau menolaknya dengan alasan." },
  { code: "SALES_ORDER_CONFIRM", name: "Konfirmasi Sales Order", module: "sales", description: "Menjadikan Pra-SO Open, sehingga dapat menjadi dasar produksi." },
  { code: "SALES_ORDER_CANCEL", name: "Batalkan Sales Order", module: "sales", description: "Hanya Draft, dengan alasan." },
  { code: "SALES_ORDER_CLOSE", name: "Tutup Sales Order", module: "sales", description: "Menutup Pra-SO atau Open dengan alasan, bila tidak ada Delivery Order yang masih berjalan." },
  { code: "SALES_RETURN_VIEW", name: "Lihat Sales Return", module: "sales", description: "Termasuk yang masih Draft, ditolak dan dibatalkan." },
  { code: "SALES_RETURN_CREATE", name: "Buat Sales Return", module: "sales", description: "Membuat Draft dari Delivery Note yang sudah diposting." },
  { code: "SALES_RETURN_EDIT", name: "Ubah Sales Return", module: "sales", description: "Hanya selama masih Draft." },
  { code: "SALES_RETURN_SUBMIT", name: "Ajukan Sales Return", module: "sales", description: "Mengunci Draft untuk disetujui." },
  { code: "SALES_RETURN_APPROVE", name: "Setujui / Tolak Sales Return", module: "sales", description: "Sales Return yang disetujui dapat diterima gudang." },
  { code: "SALES_RETURN_CANCEL", name: "Batalkan Sales Return", module: "sales", description: "Hanya Draft, dengan alasan." },
  { code: "SALES_RETURN_CLOSE", name: "Tutup Sales Return", module: "sales", description: "Menutup Sales Return Open, dengan alasan." },
  { code: "SALES_RETURN_DECISION_VIEW", name: "Lihat Keputusan Retur", module: "sales", description: "Termasuk yang masih Draft, ditolak dan dibatalkan." },
  { code: "SALES_RETURN_DECISION_CREATE", name: "Buat Keputusan Retur", module: "sales", description: "Menentukan hasil barang retur yang diterima setelah ditagih." },
  { code: "SALES_RETURN_DECISION_EDIT", name: "Ubah Keputusan Retur", module: "sales", description: "Hanya selama masih Draft." },
  { code: "SALES_RETURN_DECISION_SUBMIT", name: "Ajukan Keputusan Retur", module: "sales", description: "Mengunci Draft untuk disetujui." },
  { code: "SALES_RETURN_DECISION_APPROVE", name: "Setujui / Tolak Keputusan Retur", module: "sales", description: "Yang disetujui menjadi dasar Credit Note dan pengiriman ke customer." },
  { code: "SALES_RETURN_DECISION_CANCEL", name: "Batalkan Keputusan Retur", module: "sales", description: "Hanya Draft, dengan alasan." },
  { code: "SALES_RETURN_DECISION_CLOSE", name: "Tutup Keputusan Retur", module: "sales", description: "Menutup yang Open, dengan alasan." },
  { code: "DELIVERY_ORDER_VIEW", name: "Lihat Delivery Order", module: "sales", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "DELIVERY_ORDER_CREATE", name: "Buat Delivery Order", module: "sales", description: "Membuat Draft dari Sales Order berstatus Open." },
  { code: "DELIVERY_ORDER_EDIT", name: "Ubah Delivery Order", module: "sales", description: "Hanya selama masih Draft." },
  { code: "DELIVERY_ORDER_ISSUE", name: "Terbitkan Delivery Order", module: "sales", description: "Mengunci Draft dan mengirimnya ke gudang sebagai perintah kirim." },
  { code: "DELIVERY_ORDER_CANCEL", name: "Batalkan Delivery Order", module: "sales", description: "Hanya Draft, dengan alasan." },
  { code: "DELIVERY_ORDER_CLOSE", name: "Tutup Delivery Order", module: "sales", description: "Menutup Delivery Order yang sudah diterbitkan, dengan alasan, bila tidak ada Delivery Note Draft." },

  { code: "MENU_ACCOUNTING_ACCESS", name: "Akses menu Accounting", module: "accounting" },

  { code: "ACCOUNT_VIEW", name: "Lihat Account", module: "accounting" },
  { code: "ACCOUNT_CREATE", name: "Tambah Account", module: "accounting" },
  { code: "ACCOUNT_EDIT", name: "Ubah Account", module: "accounting" },
  { code: "ACCOUNT_ACTIVATE", name: "Aktifkan Account", module: "accounting" },
  { code: "ACCOUNT_DEACTIVATE", name: "Nonaktifkan Account", module: "accounting" },

  // Fiscal Period carries no permissions of its own: it has no menu and no
  // form. Periods are generated when a Fiscal Year is opened and are read from
  // inside it, so seeing and opening a year is the whole capability.
  { code: "FISCAL_YEAR_VIEW", name: "Lihat Fiscal Year", module: "accounting", description: "Termasuk Fiscal Period di dalamnya." },
  {
    code: "FISCAL_PERIOD_LOCK",
    name: "Kunci Fiscal Period",
    module: "accounting",
    description: "Menolak posting bertanggal di dalam periode itu sampai kuncinya dibuka.",
  },
  {
    code: "FISCAL_PERIOD_UNLOCK",
    name: "Buka Kunci Fiscal Period",
    module: "accounting",
    description: "Periode yang terkunci kembali menerima posting.",
  },
  { code: "FISCAL_YEAR_CREATE", name: "Tambah Fiscal Year", module: "accounting" },
  { code: "FISCAL_YEAR_EDIT", name: "Ubah Fiscal Year", module: "accounting", description: "Catatan tahun buku. Status bukan isian dan tidak berubah lewat Ubah." },
  {
    code: "FISCAL_YEAR_CLOSE",
    name: "Tutup Fiscal Year",
    module: "accounting",
    description:
      "Memindahkan hasil tahun berjalan ke ekuitas dan membuat Opening Balance " +
      "tahun berikutnya. Tidak dapat dibatalkan.",
  },

  // Viewing is the whole capability. An Opening Balance is written by a
  // fiscal year's close or injected by a developer before the application has
  // any history; nothing creates, edits or deletes one through the GUI, so
  // there is no permission for doing so.
  {
    code: "OPENING_BALANCE_VIEW",
    name: "Lihat Opening Balance",
    module: "accounting",
    description:
      "Saldo awal per tahun buku. Hanya dibaca — dokumennya bersifat final.",
  },

  {
    code: "FISCAL_YEAR_OPEN",
    name: "Aktifkan Fiscal Year",
    module: "accounting",
    description:
      "Mengubah tahun buku Draft menjadi Open dan membuat 12 Fiscal Period. Tidak dapat dikembalikan.",
  },

  // A journal produced by a posting is immutable, so none of the four write
  // permissions below can reach one: they govern the **manual** journal, which
  // is typed by a person, saved as a Draft, and posted through the same engine.
  // There is deliberately no JOURNAL_DELETE and no reversal — a posted journal
  // is final and a correction is a new one.
  { code: "JOURNAL_VIEW", name: "Lihat Journal", module: "accounting", description: "Journal otomatis maupun manual, termasuk yang masih Draft." },
  { code: "JOURNAL_CREATE", name: "Tambah Journal Manual", module: "accounting", description: "Journal yang diketik sendiri — penyusutan, akrual, reklasifikasi. Control account tidak dapat dipilih." },
  { code: "JOURNAL_EDIT", name: "Ubah Journal Manual", module: "accounting", description: "Hanya selama berstatus Draft." },
  { code: "JOURNAL_POST", name: "Posting Journal Manual", module: "accounting", description: "Memasukkan journal ke buku besar. Tidak dapat dibatalkan." },
  { code: "JOURNAL_CANCEL", name: "Batalkan Journal Manual", module: "accounting", description: "Hanya draft yang belum diposting." },
  { code: "REPORT_GENERAL_LEDGER_VIEW", name: "Lihat General Ledger", module: "accounting" },
  { code: "REPORT_TRIAL_BALANCE_VIEW", name: "Lihat Trial Balance", module: "accounting" },
  { code: "REPORT_PROFIT_LOSS_VIEW", name: "Lihat Laba Rugi", module: "accounting" },
  { code: "REPORT_BALANCE_SHEET_VIEW", name: "Lihat Neraca", module: "accounting" },
  // Account Mapping (P61): where each kind of posting lands. Separate from
  // System Default so configuring the application never edits the ledger's
  // routing, and the other way round.
  { code: "MENU_ACCOUNT_MAPPING_ACCESS", name: "Akses menu Account Mapping", module: "accounting" },
  { code: "ACCOUNT_MAPPING_VIEW", name: "Lihat Account Mapping", module: "accounting" },
  {
    code: "ACCOUNT_MAPPING_EDIT",
    name: "Ubah Account Mapping",
    module: "accounting",
    description: "Menentukan account tujuan posting, seperti selisih kurs dan laba/rugi ekuitas.",
  },

  // ------------------------------------------------------------- purchasing
  // Purchase Request → Purchase Order (P121); the documents that move goods
  // or money sit under Persediaan and Finance, as on the sales side.
  { code: "MENU_PURCHASING_ACCESS", name: "Akses menu Pembelian", module: "purchasing" },
  { code: "PURCHASE_REQUEST_VIEW", name: "Lihat Purchase Request", module: "purchasing", description: "Barang dan Jasa, termasuk Draft dan yang dibatalkan." },
  { code: "PURCHASE_REQUEST_CREATE", name: "Buat Purchase Request", module: "purchasing" },
  { code: "PURCHASE_REQUEST_EDIT", name: "Ubah Purchase Request", module: "purchasing", description: "Hanya selama masih Draft." },
  { code: "PURCHASE_REQUEST_SUBMIT", name: "Ajukan Purchase Request", module: "purchasing", description: "Mengunci dan membuka Purchase Request untuk Purchase Order; tanpa persetujuan." },
  { code: "PURCHASE_REQUEST_CANCEL", name: "Batalkan Purchase Request", module: "purchasing", description: "Hanya Draft, dengan alasan." },
  { code: "PURCHASE_REQUEST_CLOSE", name: "Tutup Purchase Request", module: "purchasing", description: "Menutup sisa yang belum dipesan, dengan alasan." },
  { code: "PURCHASE_ORDER_VIEW", name: "Lihat Purchase Order", module: "purchasing", description: "Barang dan Jasa, termasuk Draft dan yang dibatalkan." },
  { code: "PURCHASE_ORDER_CREATE", name: "Buat Purchase Order", module: "purchasing", description: "Dari Purchase Request yang Open." },
  { code: "PURCHASE_ORDER_EDIT", name: "Ubah Purchase Order", module: "purchasing", description: "Hanya selama masih Draft." },
  { code: "PURCHASE_ORDER_SUBMIT", name: "Ajukan Purchase Order", module: "purchasing", description: "Mengunci pesanan dan mencatat jumlahnya pada Purchase Request." },
  { code: "PURCHASE_ORDER_APPROVE", name: "Setujui / Tolak Purchase Order", module: "purchasing" },
  { code: "PURCHASE_ORDER_CANCEL", name: "Batalkan Purchase Order", module: "purchasing", description: "Hanya Draft, dengan alasan." },
  { code: "PURCHASE_ORDER_CLOSE", name: "Tutup Purchase Order", module: "purchasing", description: "Mengembalikan sisa yang belum diterima ke Purchase Request, dengan alasan." },
  { code: "PURCHASE_RETURN_VIEW", name: "Lihat Purchase Return", module: "purchasing", description: "Termasuk yang masih Draft, ditolak dan dibatalkan." },
  { code: "PURCHASE_RETURN_CREATE", name: "Buat Purchase Return", module: "purchasing", description: "Membuat Draft dari Receipt Note yang sudah diposting." },
  { code: "PURCHASE_RETURN_EDIT", name: "Ubah Purchase Return", module: "purchasing", description: "Hanya selama masih Draft." },
  { code: "PURCHASE_RETURN_SUBMIT", name: "Ajukan Purchase Return", module: "purchasing", description: "Mengunci Draft untuk disetujui." },
  { code: "PURCHASE_RETURN_APPROVE", name: "Setujui / Tolak Purchase Return", module: "purchasing", description: "Purchase Return yang disetujui dapat dikirim gudang." },
  { code: "PURCHASE_RETURN_CANCEL", name: "Batalkan Purchase Return", module: "purchasing", description: "Hanya Draft, dengan alasan." },
  { code: "PURCHASE_RETURN_CLOSE", name: "Tutup Purchase Return", module: "purchasing", description: "Menutup Purchase Return Open, dengan alasan." },
  { code: "PURCHASE_RETURN_DECISION_VIEW", name: "Lihat Keputusan Retur Pembelian", module: "purchasing", description: "Termasuk yang masih Draft, ditolak dan dibatalkan." },
  { code: "PURCHASE_RETURN_DECISION_CREATE", name: "Buat Keputusan Retur Pembelian", module: "purchasing", description: "Menentukan hasil barang yang diretur ke supplier setelah ditagih." },
  { code: "PURCHASE_RETURN_DECISION_EDIT", name: "Ubah Keputusan Retur Pembelian", module: "purchasing", description: "Hanya selama masih Draft." },
  { code: "PURCHASE_RETURN_DECISION_SUBMIT", name: "Ajukan Keputusan Retur Pembelian", module: "purchasing", description: "Mengunci Draft untuk disetujui." },
  { code: "PURCHASE_RETURN_DECISION_APPROVE", name: "Setujui / Tolak Keputusan Retur Pembelian", module: "purchasing", description: "Yang disetujui menjadi dasar Credit Note Pembelian dan penerimaan dari supplier." },
  { code: "PURCHASE_RETURN_DECISION_CANCEL", name: "Batalkan Keputusan Retur Pembelian", module: "purchasing", description: "Hanya Draft, dengan alasan." },
  { code: "PURCHASE_RETURN_DECISION_CLOSE", name: "Tutup Keputusan Retur Pembelian", module: "purchasing", description: "Menutup yang Open, dengan alasan." },

  // ------------------------------------------------------------- production
  { code: "MENU_PRODUCTION_ACCESS", name: "Akses aplikasi Produksi", module: "production" },
  { code: "EMPLOYEE_VIEW", name: "Lihat Karyawan", module: "production" },
  { code: "EMPLOYEE_CREATE", name: "Tambah Karyawan", module: "production" },
  { code: "EMPLOYEE_EDIT", name: "Ubah Karyawan", module: "production" },
  { code: "EMPLOYEE_ACTIVATE", name: "Aktifkan Karyawan", module: "production" },
  { code: "EMPLOYEE_DEACTIVATE", name: "Nonaktifkan Karyawan", module: "production" },
  { code: "PRD_ITEM_VIEW", name: "Lihat Item (Master ERP)", module: "production", description: "Salinan dari ERP, hanya lihat." },
  { code: "PRD_UOM_VIEW", name: "Lihat Satuan (Master ERP)", module: "production", description: "Salinan dari ERP, hanya lihat." },
  { code: "PRD_WAREHOUSE_VIEW", name: "Lihat Gudang (Master ERP)", module: "production", description: "Salinan dari ERP, hanya lihat." },
  { code: "PRD_WORKSTATION_VIEW", name: "Lihat Workstation (Master ERP)", module: "production", description: "Salinan dari ERP, hanya lihat." },
  { code: "PRD_UNIT_VIEW", name: "Lihat Unit (Master ERP)", module: "production", description: "Salinan dari ERP, hanya lihat." },
  { code: "PRD_LINE_VIEW", name: "Lihat Line Produksi (Master ERP)", module: "production", description: "Salinan dari ERP, hanya lihat." },
  { code: "PRD_ROUTING_VIEW", name: "Lihat Routing (Master ERP)", module: "production", description: "Salinan dari ERP, hanya lihat." },
  { code: "PRD_RATE_VERSION_VIEW", name: "Lihat Standard Cost (Master ERP)", module: "production", description: "Salinan dari ERP, hanya lihat." },
  { code: "PRODUCTION_UNIT_VIEW", name: "Buka Workspace Unit", module: "production", description: "Daftar Unit dan antreannya; dokumen dibuat dengan izin dokumennya sendiri." },
  { code: "PRODUCTION_UNIT_ALL", name: "Buka semua Unit", module: "production", description: "Tanpa ini, user hanya membuka Unit yang ditugaskan kepadanya di form User." },
  { code: "PRODUCTION_GRADING_VIEW", name: "Lihat No. Grading", module: "production", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PRODUCTION_GRADING_CREATE", name: "Buat No. Grading", module: "production" },
  { code: "PRODUCTION_GRADING_EDIT", name: "Ubah No. Grading", module: "production", description: "Hanya selama masih Draft." },
  { code: "PRODUCTION_GRADING_POST", name: "Posting No. Grading", module: "production", description: "Melahirkan No. Stok baru dan membebankan biaya unit." },
  { code: "PRODUCTION_GRADING_CANCEL", name: "Batalkan No. Grading", module: "production", description: "Hanya Draft, dengan alasan." },
  { code: "PRODUCTION_ASSIGN_VIEW", name: "Lihat Assign", module: "production", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PRODUCTION_ASSIGN_CREATE", name: "Buat Assign", module: "production" },
  { code: "PRODUCTION_ASSIGN_EDIT", name: "Ubah Assign", module: "production", description: "Hanya selama masih Draft." },
  { code: "PRODUCTION_ASSIGN_POST", name: "Posting Assign", module: "production", description: "Menyatakan Job selesai dikerjakan dan membebankan biaya unit." },
  { code: "PRODUCTION_ASSIGN_CANCEL", name: "Batalkan Assign", module: "production", description: "Hanya Draft, dengan alasan." },
  { code: "PRODUCTION_QC_VIEW", name: "Lihat QC Check", module: "production", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PRODUCTION_QC_CREATE", name: "Buat QC Check", module: "production" },
  { code: "PRODUCTION_QC_EDIT", name: "Ubah QC Check", module: "production", description: "Hanya selama masih Draft." },
  { code: "PRODUCTION_QC_POST", name: "Posting QC Check", module: "production", description: "Lulus ke Stand By, Balik ke Persiapan." },
  { code: "PRODUCTION_QC_CANCEL", name: "Batalkan QC Check", module: "production", description: "Hanya Draft, dengan alasan." },
  { code: "PRODUCTION_TRANSFER_VIEW", name: "Lihat Push, BSTB, dan Transfer Line", module: "production", description: "Dokumen perpindahan barang antar Unit dan antar Line." },
  { code: "PRODUCTION_TRANSFER_CREATE", name: "Kirim Push, BSTB, atau Transfer Line", module: "production", description: "Dalam satu Workstation langsung sampai; lintas Workstation menunggu Terima." },
  { code: "PRODUCTION_TRANSFER_RECEIVE", name: "Terima BSTB atau Transfer Line", module: "production", description: "Oleh Unit tujuan; barang masuk ke Persiapannya." },
  { code: "SPREAD_PLAN_VIEW", name: "Lihat Planning Penyebaran", module: "production", description: "Perintah PPIC per tanggal dan pemenuhannya." },
  { code: "SPREAD_PLAN_CREATE", name: "Buat Planning Penyebaran", module: "production" },
  { code: "SPREAD_PLAN_EDIT", name: "Ubah Planning Penyebaran", module: "production", description: "Hanya selama masih Draft, termasuk membatalkannya." },
  { code: "SPREAD_PLAN_RELEASE", name: "Rilis Planning Penyebaran", module: "production", description: "Mengunci perintahnya; juga menambah perintah ke planning yang sudah dirilis." },
  { code: "SPREAD_PLAN_CLOSE", name: "Tutup perintah Penyebaran", module: "production", description: "Hanya yang belum dikirim, dengan alasan." },
  { code: "PRODUCTION_RECEIPT_VIEW", name: "Lihat Production Receipt", module: "production", description: "Barang yang dikirim gudang ke Unit, menunggu dan sudah diterima." },
  { code: "PRODUCTION_RECEIPT_RECEIVE", name: "Terima Production Receipt", module: "production", description: "Oleh Unit tujuan; barang masuk ke Persiapannya." },
  { code: "PRODUCTION_ISSUE_VIEW", name: "Lihat Production Issue", module: "production", description: "BSTB ke Finish Goods dan BSTB Pengeluaran." },
  { code: "PRODUCTION_ISSUE_SEND", name: "Kirim Production Issue", module: "production", description: "BSTB ke Finish Goods dari Stand By Unit terakhir routing, dan BSTB Pengeluaran dari Persiapan atau Stand By Unit mana pun; barang Dalam Perjalanan sampai gudang menekan Terima." },
  { code: "PRODUCTION_WORK_VIEW", name: "Lihat Cabut", module: "production", description: "Dokumen Cabut, Single atau Team: Mulai, Sedang Dikerjakan, Selesai." },
  { code: "PRODUCTION_WORK_START", name: "Mulai Cabut", module: "production", description: "Mencatat karyawan yang mengerjakan Job yang sudah masuk proses Cabut lewat Mulai Proses." },
  { code: "PRODUCTION_PACKING_VIEW", name: "Lihat Packing", module: "production", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PRODUCTION_PACKING_CREATE", name: "Buat Packing", module: "production" },
  { code: "PRODUCTION_PACKING_EDIT", name: "Ubah Packing", module: "production", description: "Hanya selama masih Draft." },
  { code: "PRODUCTION_PACKING_POST", name: "Posting Packing", module: "production", description: "Tiap baris menjadi satu No. Stok barang jadi dari inputnya, dan biaya unit dibebankan." },
  { code: "PRODUCTION_PACKING_CANCEL", name: "Batalkan Packing", module: "production", description: "Hanya Draft, dengan alasan." },
  { code: "PRODUCTION_JOB_ORDER_VIEW", name: "Lihat Job Order", module: "production", description: "No. Stok yang dicampur menjadi No. Stok baru dengan No. Job sendiri." },
  { code: "PRODUCTION_JOB_ORDER_POST", name: "Posting Job Order", module: "production", description: "Mengambil input tiap baris menjadi No. Stok dan No. Job baru, yang lanjut ke proses berikutnya (Assign)." },
  { code: "PRODUCTION_MIXING_VIEW", name: "Lihat Mixing", module: "production", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PRODUCTION_MIXING_CREATE", name: "Buat Mixing", module: "production" },
  { code: "PRODUCTION_MIXING_EDIT", name: "Ubah Mixing", module: "production", description: "Hanya selama masih Draft." },
  { code: "PRODUCTION_MIXING_POST", name: "Posting Mixing", module: "production", description: "Barang satu partai dicampur menjadi No. Stok baru tanpa No. Job, dan biaya unit dibebankan." },
  { code: "PRODUCTION_MIXING_CANCEL", name: "Batalkan Mixing", module: "production", description: "Hanya Draft, dengan alasan." },
  { code: "PRODUCTION_WORK_FINISH", name: "Selesaikan Cabut", module: "production", description: "Selesai membebankan biaya Unit; Cabut Team selesai bersama." },
  { code: "MENU_COSTING_ACCESS", name: "Akses menu Produksi di ERP", module: "costing", description: "Sisi uang produksi: Tagihan Biaya, Standard Cost, Jenis Biaya." },
  { code: "RATE_VERSION_VIEW", name: "Lihat Standard Cost", module: "costing" },
  { code: "RATE_VERSION_CREATE", name: "Tambah Standard Cost", module: "costing" },
  { code: "COST_TYPE_VIEW", name: "Lihat Jenis Biaya", module: "costing" },
  { code: "COST_TYPE_CREATE", name: "Tambah Jenis Biaya", module: "costing" },
  { code: "COST_TYPE_EDIT", name: "Ubah Jenis Biaya", module: "costing" },
  { code: "COST_TYPE_ACTIVATE", name: "Aktifkan Jenis Biaya", module: "costing" },
  { code: "COST_TYPE_DEACTIVATE", name: "Nonaktifkan Jenis Biaya", module: "costing" },
  { code: "PRODUCTION_COST_BILL_VIEW", name: "Lihat Tagihan Biaya", module: "costing", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PRODUCTION_COST_BILL_CREATE", name: "Buat Tagihan Biaya", module: "costing" },
  { code: "PRODUCTION_COST_BILL_EDIT", name: "Ubah Tagihan Biaya", module: "costing", description: "Hanya selama masih Draft." },
  { code: "PRODUCTION_COST_BILL_POST", name: "Posting Tagihan Biaya", module: "costing", description: "Menjurnal biaya ke account Jenis Biaya dan Hutang Biaya Produksi." },
  { code: "PRODUCTION_COST_BILL_CANCEL", name: "Batalkan Tagihan Biaya", module: "costing", description: "Hanya Draft, dengan alasan." },
  { code: "MENU_MAKLOON_ACCESS", name: "Akses menu Makloon", module: "makloon", description: "Bahan, hasil, biaya dan HPP produksi makloon." },
  { code: "MAKLOON_HPP_GROUP_VIEW", name: "Lihat Kelompok HPP Makloon", module: "makloon" },
  { code: "MAKLOON_HPP_GROUP_CREATE", name: "Tambah Kelompok HPP Makloon", module: "makloon" },
  { code: "MAKLOON_HPP_GROUP_EDIT", name: "Ubah Kelompok HPP Makloon", module: "makloon" },
  { code: "MAKLOON_HPP_GROUP_ACTIVATE", name: "Aktifkan Kelompok HPP Makloon", module: "makloon" },
  { code: "MAKLOON_HPP_GROUP_DEACTIVATE", name: "Nonaktifkan Kelompok HPP Makloon", module: "makloon" },
  { code: "MAKLOON_COST_TYPE_VIEW", name: "Lihat Jenis Biaya Makloon", module: "makloon" },
  { code: "MAKLOON_COST_TYPE_CREATE", name: "Tambah Jenis Biaya Makloon", module: "makloon" },
  { code: "MAKLOON_COST_TYPE_EDIT", name: "Ubah Jenis Biaya Makloon", module: "makloon" },
  { code: "MAKLOON_COST_TYPE_ACTIVATE", name: "Aktifkan Jenis Biaya Makloon", module: "makloon" },
  { code: "MAKLOON_COST_TYPE_DEACTIVATE", name: "Nonaktifkan Jenis Biaya Makloon", module: "makloon" },
  { code: "MAKLOON_RECEIPT_VIEW", name: "Lihat Penerimaan Barang Jadi", module: "makloon", description: "Barang Jadi Makloon yang masuk gudang, termasuk Draft dan yang dibatalkan." },
  { code: "MAKLOON_RECEIPT_CREATE", name: "Buat Penerimaan Barang Jadi", module: "makloon", description: "Membuat Draft penerimaan barang jadi ke gudang user." },
  { code: "MAKLOON_RECEIPT_EDIT", name: "Ubah Penerimaan Barang Jadi", module: "makloon", description: "Hanya selama masih Draft." },
  { code: "MAKLOON_RECEIPT_RECEIVE", name: "Terima Penerimaan Barang Jadi", module: "makloon", description: "Memasukkan barang jadi ke stok dengan nilai 0, tanpa journal." },
  { code: "MAKLOON_RECEIPT_CANCEL", name: "Batalkan Penerimaan Barang Jadi", module: "makloon", description: "Hanya Draft, dengan alasan." },
  { code: "MAKLOON_ISSUE_VIEW", name: "Lihat Pemakaian Bahan", module: "makloon", description: "Bahan yang keluar gudang menjadi WIP Makloon, termasuk Draft dan yang dibatalkan." },
  { code: "MAKLOON_ISSUE_CREATE", name: "Buat Pemakaian Bahan", module: "makloon", description: "Membuat Draft pemakaian bahan dari gudang user." },
  { code: "MAKLOON_ISSUE_EDIT", name: "Ubah Pemakaian Bahan", module: "makloon", description: "Hanya selama masih Draft." },
  { code: "MAKLOON_ISSUE_POST", name: "Posting Pemakaian Bahan", module: "makloon", description: "Mengeluarkan bahan pada harga rata-rata dan menjurnal WIP Makloon." },
  { code: "MAKLOON_ISSUE_CANCEL", name: "Batalkan Pemakaian Bahan", module: "makloon", description: "Hanya Draft, dengan alasan." },
  { code: "MAKLOON_COST_PAYMENT_VIEW", name: "Lihat Pengeluaran Biaya Makloon", module: "makloon", description: "Biaya produksi makloon yang dibayar langsung dari Kas & Bank." },
  { code: "MAKLOON_COST_PAYMENT_CREATE", name: "Buat Pengeluaran Biaya Makloon", module: "makloon", description: "Membuat Draft pengeluaran biaya." },
  { code: "MAKLOON_COST_PAYMENT_EDIT", name: "Ubah Pengeluaran Biaya Makloon", module: "makloon", description: "Hanya selama masih Draft." },
  { code: "MAKLOON_COST_PAYMENT_POST", name: "Posting Pengeluaran Biaya Makloon", module: "makloon", description: "Mengeluarkan dana dari Kas & Bank dan menjurnal beban per Jenis Biaya." },
  { code: "MAKLOON_COST_PAYMENT_CANCEL", name: "Batalkan Pengeluaran Biaya Makloon", module: "makloon", description: "Hanya Draft, dengan alasan." },
  { code: "MAKLOON_CLOSE_VIEW", name: "Lihat Penutupan HPP Makloon", module: "makloon" },
  { code: "MAKLOON_CLOSE_RUN", name: "Jalankan Penutupan HPP Makloon", module: "makloon", description: "Menutup fiscal period untuk Makloon; tidak dapat dibatalkan." },
  { code: "REPORT_MAKLOON_HPP_VIEW", name: "Lihat Laporan HPP Makloon", module: "makloon" },
  { code: "REPORT_WIP_BALANCE_VIEW", name: "Lihat Saldo Produksi", module: "production", description: "Barang di produksi per unit dan lot pada satu tanggal." },
  { code: "REPORT_PRODUCTION_CARD_VIEW", name: "Lihat Kartu Produksi", module: "production", description: "Mutasi jumlah per barang per unit, atau per No. Stok." },
  { code: "REPORT_PARTAI_CARD_VIEW", name: "Lihat Kartu Partai", module: "production", description: "Riwayat biaya dan HPP setiap partai; menampilkan nilai." },
  { code: "REPORT_PRODUCTION_VALUE_VIEW", name: "Lihat Kartu Nilai Produksi", module: "production", description: "Mutasi nilai setiap No. Stok di produksi." },
  { code: "REPORT_WIP_VALUE_VIEW", name: "Lihat Saldo Nilai Produksi", module: "production", description: "Nilai WIP per unit atau per barang pada satu tanggal." },
  { code: "REPORT_PRODUCTION_TRACE_VIEW", name: "Lihat Telusur Produksi", module: "production", description: "Silsilah satu lot mundur sampai supplier dan maju sampai customer." },

  // -------------------------------------------------------------- inventory
  // One module for the goods (P131): the standalone documents that move stock,
  // chosen by purpose (P106), then the stock books and their reports (P120).
  { code: "MENU_INVENTORY_ACCESS", name: "Akses menu Persediaan", module: "inventory" },
  { code: "DELIVERY_NOTE_VIEW", name: "Lihat Delivery Note", module: "inventory", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "DELIVERY_NOTE_CREATE", name: "Buat Delivery Note", module: "inventory", description: "Membuat Draft dari dokumen sumber tujuannya — untuk penjualan, Delivery Order yang sudah diterbitkan." },
  { code: "DELIVERY_NOTE_EDIT", name: "Ubah Delivery Note", module: "inventory", description: "Hanya selama masih Draft." },
  { code: "DELIVERY_NOTE_POST", name: "Posting Delivery Note", module: "inventory", description: "Mencatat barang keluar dan menjurnal Persediaan." },
  { code: "DELIVERY_NOTE_CANCEL", name: "Batalkan Delivery Note", module: "inventory", description: "Hanya Draft, dengan alasan." },
  { code: "RECEIPT_NOTE_VIEW", name: "Lihat Receipt Note", module: "inventory", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "RECEIPT_NOTE_CREATE", name: "Buat Receipt Note", module: "inventory", description: "Membuat Draft dari Purchase Order yang Open." },
  { code: "RECEIPT_NOTE_EDIT", name: "Ubah Receipt Note", module: "inventory", description: "Hanya selama masih Draft." },
  { code: "RECEIPT_NOTE_POST", name: "Posting Receipt Note", module: "inventory", description: "Mencatat barang masuk per lot atau beban, dan menjurnal ke Barang Diterima Belum Ditagih." },
  { code: "RECEIPT_NOTE_CANCEL", name: "Batalkan Receipt Note", module: "inventory", description: "Hanya Draft, dengan alasan." },
  { code: "STOCK_ISSUE_VIEW", name: "Lihat Stock Issue", module: "inventory", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "STOCK_ISSUE_CREATE", name: "Buat Stock Issue", module: "inventory", description: "Membuat Draft pengeluaran barang dari gudang ke Unit, untuk dimusnahkan atau sebagai sampel." },
  { code: "STOCK_ISSUE_EDIT", name: "Ubah Stock Issue", module: "inventory", description: "Hanya selama masih Draft." },
  { code: "STOCK_ISSUE_SUBMIT", name: "Kirim / Posting Stock Issue", module: "inventory", description: "Barang keluar gudang per lot: ke Unit menjurnal WIP / Persediaan, pemusnahan dan sampel menjurnal Beban / Persediaan." },
  { code: "STOCK_ISSUE_CANCEL", name: "Batalkan Stock Issue", module: "inventory", description: "Hanya Draft, dengan alasan." },
  // Stock Receipt (P317, P339): the warehouse makes it from a source, or types it.
  { code: "STOCK_RECEIPT_VIEW", name: "Lihat Stock Receipt", module: "inventory", description: "Barang masuk gudang user tanpa partner, dan kiriman yang menunggu diterima." },
  { code: "STOCK_RECEIPT_CREATE", name: "Buat Stock Receipt", module: "inventory", description: "Dari kiriman produksi, bonus Receipt Note, atau Penerimaan Lain-lain." },
  { code: "STOCK_RECEIPT_EDIT", name: "Ubah Stock Receipt", module: "inventory", description: "Hanya Draft." },
  { code: "STOCK_RECEIPT_RECEIVE", name: "Terima Stock Receipt", module: "inventory", description: "Terima atau Posting: barang masuk stok senilai yang ditentukan tujuannya, dengan journal." },
  { code: "STOCK_RECEIPT_CANCEL", name: "Batalkan Stock Receipt", module: "inventory", description: "Hanya Draft, dengan alasan; sumbernya kembali menunggu." },
  // Stock transfer through the Gudang Transit (P300): Kirim and Terima are
  // separate, so a destination warehouse may only receive.
  { code: "STOCK_ADJUSTMENT_VIEW", name: "Lihat Stock Adjustment", module: "inventory", description: "Koreksi stok gudang user, termasuk Draft dan yang dibatalkan." },
  { code: "STOCK_ADJUSTMENT_CREATE", name: "Buat Stock Adjustment", module: "inventory", description: "Membuat Draft koreksi stok sebuah gudang user." },
  { code: "STOCK_ADJUSTMENT_EDIT", name: "Ubah Stock Adjustment", module: "inventory", description: "Hanya selama masih Draft." },
  { code: "STOCK_ADJUSTMENT_POST", name: "Posting Stock Adjustment", module: "inventory", description: "Memposting selisih qty ke stok dan journal, pada harga rata-rata." },
  { code: "STOCK_REVALUATION_VIEW", name: "Lihat Stock Revaluation", module: "inventory", description: "Penyesuaian nilai persediaan tanpa kuantitas, termasuk Draft dan yang dibatalkan." },
  { code: "STOCK_REVALUATION_CREATE", name: "Buat Stock Revaluation", module: "inventory", description: "Membuat Draft penyesuaian nilai." },
  { code: "STOCK_REVALUATION_EDIT", name: "Ubah Stock Revaluation", module: "inventory", description: "Hanya selama masih Draft." },
  { code: "STOCK_REVALUATION_POST", name: "Posting Stock Revaluation", module: "inventory", description: "Mengubah nilai dan rata-rata persediaan, dengan journal." },
  { code: "STOCK_REVALUATION_CANCEL", name: "Batalkan Stock Revaluation", module: "inventory", description: "Hanya Draft, dengan alasan." },
  // QC Inspection (P391): stock moved between statuses, quantity and value unchanged.
  { code: "QC_INSPECTION_VIEW", name: "Lihat QC Inspection", module: "inventory", description: "Perubahan status stok gudang user, termasuk Draft dan yang dibatalkan." },
  { code: "QC_INSPECTION_CREATE", name: "Buat QC Inspection", module: "inventory", description: "Membuat Draft perubahan status stok sebuah gudang user." },
  { code: "QC_INSPECTION_EDIT", name: "Ubah QC Inspection", module: "inventory", description: "Hanya selama masih Draft." },
  { code: "QC_INSPECTION_POST", name: "Posting QC Inspection", module: "inventory", description: "Memindah stok ke status barunya; qty dan nilai tidak berubah, tanpa journal." },
  { code: "QC_INSPECTION_CANCEL", name: "Batalkan QC Inspection", module: "inventory", description: "Hanya Draft, dengan alasan." },
  { code: "STOCK_ADJUSTMENT_CANCEL", name: "Batalkan Stock Adjustment", module: "inventory", description: "Hanya Draft, dengan alasan." },
  { code: "STOCK_TRANSFER_VIEW", name: "Lihat Transfer Kirim", module: "inventory", description: "Kiriman dari atau ke gudang user, termasuk Draft dan yang dibatalkan." },
  { code: "STOCK_TRANSFER_CREATE", name: "Buat Transfer Kirim", module: "inventory", description: "Membuat Draft pengiriman stok dari gudang user ke gudang lain." },
  { code: "STOCK_TRANSFER_EDIT", name: "Ubah Transfer Kirim", module: "inventory", description: "Hanya selama masih Draft." },
  { code: "STOCK_TRANSFER_SEND", name: "Kirim Transfer Stok", module: "inventory", description: "Stok keluar dari gudang asal ke Gudang Transit, tanpa journal." },
  { code: "STOCK_TRANSFER_CANCEL", name: "Batalkan Transfer Kirim", module: "inventory", description: "Hanya Draft, dengan alasan." },
  { code: "STOCK_TRANSFER_RECEIPT_VIEW", name: "Lihat Transfer Terima", module: "inventory", description: "Penerimaan ke gudang user, termasuk Draft dan yang dibatalkan." },
  { code: "STOCK_TRANSFER_RECEIPT_CREATE", name: "Buat Transfer Terima", module: "inventory", description: "Membuat Draft penerimaan dari Transfer Kirim yang menuju gudang user." },
  { code: "STOCK_TRANSFER_RECEIPT_EDIT", name: "Ubah Transfer Terima", module: "inventory", description: "Hanya selama masih Draft." },
  { code: "STOCK_TRANSFER_RECEIPT_POST", name: "Posting Transfer Terima", module: "inventory", description: "Stok keluar dari Gudang Transit dan masuk ke gudang tujuan, tanpa journal." },
  { code: "STOCK_TRANSFER_RECEIPT_CANCEL", name: "Batalkan Transfer Terima", module: "inventory", description: "Hanya Draft, dengan alasan." },
  { code: "INVENTORY_WAREHOUSE_ALL", name: "Buka semua Gudang", module: "inventory", description: "Tanpa ini, user hanya bekerja di Gudang yang ditugaskan kepadanya di form User." },
  { code: "REPORT_STOCK_LEDGER_VIEW", name: "Lihat Kartu Stok", module: "inventory", description: "Mutasi jumlah satu barang per gudang dan lot." },
  { code: "REPORT_STOCK_BALANCE_VIEW", name: "Lihat Saldo Stok", module: "inventory", description: "Jumlah per gudang, lot dan status pada satu tanggal." },
  { code: "REPORT_STOCK_VALUATION_LEDGER_VIEW", name: "Lihat Kartu Nilai Persediaan", module: "inventory", description: "Mutasi nilai rata-rata bergerak satu barang." },
  { code: "REPORT_STOCK_VALUATION_VIEW", name: "Lihat Nilai Persediaan", module: "inventory", description: "Jumlah, nilai dan harga rata-rata per barang, dicocokkan dengan account Persediaan." },

  // ---------------------------------------------------------------- finance
  { code: "MENU_FINANCE_ACCESS", name: "Akses menu Finance", module: "finance" },

  // Uang Muka Penjualan — the AR advance bill (P54–P58).
  { code: "SALES_ADVANCE_VIEW", name: "Lihat Uang Muka Penjualan", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "SALES_ADVANCE_CREATE", name: "Buat Uang Muka Penjualan", module: "finance", description: "Membuat Draft tagihan dari PO Customer berstatus Open." },
  { code: "SALES_ADVANCE_EDIT", name: "Ubah Uang Muka Penjualan", module: "finance", description: "Hanya selama masih Draft." },
  { code: "SALES_ADVANCE_ISSUE", name: "Terbitkan Uang Muka Penjualan", module: "finance", description: "Mengunci tagihan untuk dikirim ke customer. Tidak memposting journal." },
  { code: "SALES_ADVANCE_CANCEL", name: "Batalkan Uang Muka Penjualan", module: "finance", description: "Draft maupun yang sudah diterbitkan, dengan alasan." },
  { code: "SALES_ADVANCE_CLOSE", name: "Tutup Uang Muka Penjualan", module: "finance", description: "Menutup tagihan yang sudah diterbitkan, juga yang sudah dibayar sebagian, dengan alasan (P361)." },
  { code: "PERMIT_ADVANCE_VIEW", name: "Lihat Uang Muka Perizinan", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PERMIT_ADVANCE_CREATE", name: "Buat Uang Muka Perizinan", module: "finance" },
  { code: "PERMIT_ADVANCE_EDIT", name: "Ubah Uang Muka Perizinan", module: "finance", description: "Hanya selama masih Draft." },
  { code: "PERMIT_ADVANCE_ISSUE", name: "Terbitkan Uang Muka Perizinan", module: "finance" },
  { code: "PERMIT_ADVANCE_CANCEL", name: "Batalkan Uang Muka Perizinan", module: "finance", description: "Draft maupun yang sudah diterbitkan, dengan alasan." },
  { code: "PERMIT_INVOICE_VIEW", name: "Lihat Invoice Perizinan", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PERMIT_INVOICE_CREATE", name: "Buat Invoice Perizinan", module: "finance" },
  { code: "PERMIT_INVOICE_EDIT", name: "Ubah Invoice Perizinan", module: "finance", description: "Hanya selama masih Draft." },
  { code: "PERMIT_INVOICE_POST", name: "Posting Invoice Perizinan", module: "finance" },
  { code: "PERMIT_INVOICE_CANCEL", name: "Batalkan Invoice Perizinan", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "SALES_CHARGE_VIEW", name: "Lihat Tagihan Lain-lain Penjualan", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "SALES_CHARGE_CREATE", name: "Buat Tagihan Lain-lain Penjualan", module: "finance" },
  { code: "SALES_CHARGE_EDIT", name: "Ubah Tagihan Lain-lain Penjualan", module: "finance", description: "Hanya selama masih Draft." },
  { code: "SALES_CHARGE_POST", name: "Posting Tagihan Lain-lain Penjualan", module: "finance", description: "Mengakui piutang, pendapatan dan PPN Keluaran." },
  { code: "SALES_CHARGE_CANCEL", name: "Batalkan Tagihan Lain-lain Penjualan", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "PURCHASE_ADVANCE_VIEW", name: "Lihat Uang Muka Pembelian", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PURCHASE_ADVANCE_CREATE", name: "Buat Uang Muka Pembelian", module: "finance", description: "Membuat Draft tagihan dari Purchase Order berstatus Open." },
  { code: "PURCHASE_ADVANCE_EDIT", name: "Ubah Uang Muka Pembelian", module: "finance", description: "Hanya selama masih Draft." },
  { code: "PURCHASE_ADVANCE_ISSUE", name: "Catat Uang Muka Pembelian", module: "finance", description: "Mengunci tagihan supplier untuk dibayar. Tidak memposting journal." },
  { code: "PURCHASE_ADVANCE_CANCEL", name: "Batalkan Uang Muka Pembelian", module: "finance", description: "Draft maupun yang sudah dicatat, dengan alasan; ditolak bila sudah dibayar." },
  // Invoice Penjualan — in Finance since P107; codes unchanged (P99).
  { code: "SALES_INVOICE_VIEW", name: "Lihat Invoice Penjualan", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "SALES_INVOICE_CREATE", name: "Buat Invoice Penjualan", module: "finance", description: "Membuat Draft dari barang Delivery Note yang sudah diposting." },
  { code: "SALES_INVOICE_EDIT", name: "Ubah Invoice Penjualan", module: "finance", description: "Hanya Draft." },
  { code: "SALES_INVOICE_POST", name: "Posting Invoice Penjualan", module: "finance", description: "Mengakui piutang, penjualan dan PPN Keluaran, dan memakai uang muka." },
  { code: "SALES_INVOICE_CANCEL", name: "Batalkan Invoice Penjualan", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "SALES_CREDIT_NOTE_VIEW", name: "Lihat Credit Note Penjualan", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "SALES_CREDIT_NOTE_CREATE", name: "Buat Credit Note Penjualan", module: "finance", description: "Dari Invoice Penjualan yang barangnya sudah diterima kembali." },
  { code: "SALES_CREDIT_NOTE_EDIT", name: "Ubah Credit Note Penjualan", module: "finance", description: "Hanya selama masih Draft." },
  { code: "SALES_CREDIT_NOTE_POST", name: "Posting Credit Note Penjualan", module: "finance", description: "Mengurangi penjualan, PPN Keluaran dan piutang." },
  { code: "SALES_CREDIT_NOTE_CANCEL", name: "Batalkan Credit Note Penjualan", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "SALES_CREDIT_APPLICATION_VIEW", name: "Lihat Penerapan Kredit", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "SALES_CREDIT_APPLICATION_CREATE", name: "Buat Penerapan Kredit", module: "finance", description: "Dari kredit customer yang masih terbuka." },
  { code: "SALES_CREDIT_APPLICATION_EDIT", name: "Ubah Penerapan Kredit", module: "finance", description: "Hanya selama masih Draft." },
  { code: "SALES_CREDIT_APPLICATION_POST", name: "Posting Penerapan Kredit", module: "finance", description: "Memotongkan kredit customer ke Invoice Penjualan." },
  { code: "SALES_CREDIT_APPLICATION_CANCEL", name: "Batalkan Penerapan Kredit", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "PURCHASE_INVOICE_VIEW", name: "Lihat Invoice Pembelian", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PURCHASE_INVOICE_CREATE", name: "Buat Invoice Pembelian", module: "finance", description: "Dari baris Receipt Note yang diposting." },
  { code: "PURCHASE_INVOICE_EDIT", name: "Ubah Invoice Pembelian", module: "finance", description: "Hanya selama masih Draft." },
  { code: "PURCHASE_INVOICE_POST", name: "Posting Invoice Pembelian", module: "finance", description: "Mengakui hutang, PPN Masukan dan PPh yang dipotong. Ditolak bila selisih tagihan supplier melebihi toleransi." },
  { code: "PURCHASE_INVOICE_CANCEL", name: "Batalkan Invoice Pembelian", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "PURCHASE_CREDIT_NOTE_VIEW", name: "Lihat Credit Note Pembelian", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PURCHASE_CREDIT_NOTE_CREATE", name: "Buat Credit Note Pembelian", module: "finance", description: "Dari Invoice Pembelian yang barangnya sudah dikirim balik ke supplier." },
  { code: "PURCHASE_CREDIT_NOTE_EDIT", name: "Ubah Credit Note Pembelian", module: "finance", description: "Hanya selama masih Draft." },
  { code: "PURCHASE_CREDIT_NOTE_POST", name: "Posting Credit Note Pembelian", module: "finance", description: "Mengurangi hutang, PPN Masukan dan Barang Diterima Belum Ditagih." },
  { code: "PURCHASE_CREDIT_NOTE_CANCEL", name: "Batalkan Credit Note Pembelian", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "PURCHASE_CREDIT_APPLICATION_VIEW", name: "Lihat Penerapan Kredit Pembelian", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PURCHASE_CREDIT_APPLICATION_CREATE", name: "Buat Penerapan Kredit Pembelian", module: "finance", description: "Dari kredit supplier yang masih terbuka." },
  { code: "PURCHASE_CREDIT_APPLICATION_EDIT", name: "Ubah Penerapan Kredit Pembelian", module: "finance", description: "Hanya selama masih Draft." },
  { code: "PURCHASE_CREDIT_APPLICATION_POST", name: "Posting Penerapan Kredit Pembelian", module: "finance", description: "Memotongkan kredit supplier ke Invoice Pembelian." },
  { code: "PURCHASE_CREDIT_APPLICATION_CANCEL", name: "Batalkan Penerapan Kredit Pembelian", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "PURCHASE_CHARGE_VIEW", name: "Lihat Tagihan Lain-lain Pembelian", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "PURCHASE_CHARGE_CREATE", name: "Buat Tagihan Lain-lain Pembelian", module: "finance" },
  { code: "PURCHASE_CHARGE_EDIT", name: "Ubah Tagihan Lain-lain Pembelian", module: "finance", description: "Hanya selama masih Draft." },
  { code: "PURCHASE_CHARGE_POST", name: "Posting Tagihan Lain-lain Pembelian", module: "finance", description: "Mengakui biaya, PPN Masukan, hutang dan Hutang PPh." },
  { code: "PURCHASE_CHARGE_CANCEL", name: "Batalkan Tagihan Lain-lain Pembelian", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "CASH_RECEIPT_VIEW", name: "Lihat Penerimaan Kas & Bank", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "CASH_RECEIPT_CREATE", name: "Buat Penerimaan Kas & Bank", module: "finance", description: "Membuat Draft penerimaan." },
  { code: "CASH_RECEIPT_EDIT", name: "Ubah Penerimaan Kas & Bank", module: "finance", description: "Hanya selama masih Draft." },
  { code: "CASH_RECEIPT_POST", name: "Posting Penerimaan Kas & Bank", module: "finance", description: "Membentuk journal dan mencatat dana di Buku Kas & Bank. Tidak dapat dibalik." },
  { code: "CASH_RECEIPT_CANCEL", name: "Batalkan Penerimaan Kas & Bank", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "CASH_PAYMENT_VIEW", name: "Lihat Pengeluaran Kas & Bank", module: "finance", description: "Termasuk yang masih Draft dan yang dibatalkan." },
  { code: "CASH_PAYMENT_CREATE", name: "Buat Pengeluaran Kas & Bank", module: "finance", description: "Membuat Draft pengeluaran." },
  { code: "CASH_PAYMENT_EDIT", name: "Ubah Pengeluaran Kas & Bank", module: "finance", description: "Hanya selama masih Draft." },
  { code: "CASH_PAYMENT_POST", name: "Posting Pengeluaran Kas & Bank", module: "finance", description: "Membentuk journal dan mengeluarkan dana dari Buku Kas & Bank. Ditolak bila saldo tidak mencukupi." },
  { code: "CASH_PAYMENT_CANCEL", name: "Batalkan Pengeluaran Kas & Bank", module: "finance", description: "Hanya Draft, dengan alasan." },
  { code: "CASH_TRANSFER_VIEW", name: "Lihat Transfer Kas & Bank", module: "finance", description: "Transfer satu mata uang, pencairan valas dan pembelian valas antar Kas & Bank." },
  { code: "CASH_TRANSFER_CREATE", name: "Buat Transfer Kas & Bank", module: "finance", description: "Membuat Draft transfer." },
  { code: "CASH_TRANSFER_EDIT", name: "Ubah Transfer Kas & Bank", module: "finance", description: "Hanya selama masih Draft." },
  { code: "CASH_TRANSFER_POST", name: "Posting Transfer Kas & Bank", module: "finance", description: "Memindahkan dana di Buku Kas & Bank asal dan tujuan dan membentuk journal, termasuk selisih kurs pencairan." },
  { code: "CASH_TRANSFER_CANCEL", name: "Batalkan Transfer Kas & Bank", module: "finance", description: "Hanya Draft, dengan alasan." },

  // Report Views. `REPORT_` comes first for the same reason `MENU_` does: the
  // prefix says what kind of capability this is before it says which subject.
  // A report is read-only, so a single view permission is the whole capability.
  {
    code: "REPORT_CASH_BANK_LEDGER_VIEW",
    name: "Lihat laporan Buku Kas & Bank",
    module: "finance",
    description: "Seluruh mutasi satu resource kas/bank pada rentang tanggal.",
  },
  {
    code: "REPORT_CASH_BANK_BALANCE_VIEW",
    name: "Lihat laporan Saldo Kas & Bank",
    module: "finance",
    description: "Saldo awal, penerimaan, pengeluaran, dan saldo akhir per resource.",
  },
  { code: "REPORT_AR_LEDGER_VIEW", name: "Lihat Buku Piutang", module: "finance", description: "Riwayat AR item per customer." },
  { code: "REPORT_AR_AGING_VIEW", name: "Lihat Umur Piutang", module: "finance", description: "Invoice belum lunas menurut umur, per customer." },
  { code: "REPORT_CUSTOMER_ADVANCE_VIEW", name: "Lihat Uang Muka Customer", module: "finance", description: "Uang muka diterima yang belum dipakai invoice." },
  { code: "REPORT_AP_LEDGER_VIEW", name: "Lihat Buku Hutang", module: "finance", description: "Riwayat AP item per supplier." },
  { code: "REPORT_AP_AGING_VIEW", name: "Lihat Umur Hutang", module: "finance", description: "Invoice pembelian belum lunas menurut umur, per supplier." },
  { code: "REPORT_SUPPLIER_ADVANCE_VIEW", name: "Lihat Uang Muka Supplier", module: "finance", description: "Uang muka dibayar yang belum dipakai invoice." },

  // ---------------------------------------------------------------- settings
  // Pajak — the tax documents the sales process gives rise to, kept as internal records (P100, P101).
  { code: "MENU_TAX_ACCESS", name: "Akses menu Pajak", module: "tax" },
  { code: "TAX_FAKTUR_VIEW", name: "Lihat Faktur Pajak Keluaran", module: "tax", description: "Catatan faktur pajak yang terbentuk otomatis dari penerimaan uang muka dan invoice penjualan." },
  { code: "TAX_FAKTUR_EDIT", name: "Isi / Ubah NSFP Faktur Pajak", module: "tax", description: "Mengisi atau mengoreksi NSFP Coretax dan tanggal upload sebagai referensi. Angka faktur tidak berubah; tidak membentuk journal." },
  { code: "TAX_SLIP_VIEW", name: "Lihat Bukti Potong PPh", module: "tax", description: "PPh yang dipotong customer dari pembayarannya." },
  { code: "TAX_SLIP_RECEIVE", name: "Catat Bukti Potong Diterima", module: "tax", description: "Mencatat atau mengoreksi nomor dan tanggal bukti potong (BPPU) dari customer. Tidak membentuk journal." },

  { code: "MENU_DATABASE_ACCESS", name: "Akses aplikasi Database", module: "database", description: "Melihat struktur tabel, relasi, dan menu yang memakainya. Tanpa isi data." },

  { code: "MENU_SETTINGS_ACCESS", name: "Akses menu Pengaturan", module: "settings" },
  { code: "MENU_USER_ACCESS", name: "Akses menu User", module: "settings" },
  { code: "MENU_ROLE_ACCESS", name: "Akses menu Role", module: "settings" },
  { code: "MENU_SYSTEM_DEFAULT_ACCESS", name: "Akses menu System Default", module: "settings" },

  {
    code: "SYSTEM_DEFAULT_VIEW",
    name: "Lihat System Default",
    module: "settings",
    description: "Konfigurasi seluruh aplikasi, seperti tarif PPN.",
  },
  {
    code: "SYSTEM_DEFAULT_EDIT",
    name: "Ubah System Default",
    module: "settings",
    description: "Termasuk tarif PPN yang disalin setiap dokumen kena pajak.",
  },

  { code: "MENU_COMPANY_PROFILE_ACCESS", name: "Akses menu Profil Perusahaan", module: "settings" },
  { code: "COMPANY_PROFILE_VIEW", name: "Lihat Profil Perusahaan", module: "settings" },
  { code: "COMPANY_PROFILE_EDIT", name: "Ubah Profil Perusahaan", module: "settings" },
  { code: "MENU_DOCUMENT_SIGNATURE_ACCESS", name: "Akses menu Tanda Tangan Dokumen", module: "settings" },
  { code: "DOCUMENT_SIGNATURE_VIEW", name: "Lihat Tanda Tangan Dokumen", module: "settings" },
  { code: "DOCUMENT_SIGNATURE_EDIT", name: "Ubah Tanda Tangan Dokumen", module: "settings" },

  { code: "USER_VIEW", name: "Lihat User", module: "settings" },
  { code: "USER_CREATE", name: "Tambah User", module: "settings" },
  { code: "USER_EDIT", name: "Ubah User", module: "settings" },
  { code: "USER_ACTIVATE", name: "Aktifkan User", module: "settings" },
  { code: "USER_DEACTIVATE", name: "Nonaktifkan User", module: "settings" },
  { code: "USER_PASSWORD_RESET", name: "Reset password User", module: "settings" },
  {
    code: "USER_ROLE_ASSIGN",
    name: "Atur Role User",
    module: "settings",
    description:
      "Permission yang menentukan akses user lain. Hanya diberikan kepada administrator.",
  },

  { code: "ROLE_VIEW", name: "Lihat Role", module: "settings" },
  { code: "ROLE_CREATE", name: "Tambah Role", module: "settings" },
  { code: "ROLE_EDIT", name: "Ubah Role", module: "settings" },
  { code: "ROLE_ACTIVATE", name: "Aktifkan Role", module: "settings" },
  { code: "ROLE_DEACTIVATE", name: "Nonaktifkan Role", module: "settings" },
  {
    code: "ROLE_PERMISSION_MANAGE",
    name: "Atur Permission Role",
    module: "settings",
    description:
      "Permission yang menentukan isi sebuah Role. Hanya diberikan kepada administrator.",
  },
] as const satisfies readonly PermissionDef[];

export type PermissionCode = (typeof PERMISSIONS)[number]["code"];

export const PERMISSION_CODES: PermissionCode[] = PERMISSIONS.map((p) => p.code);

const BY_CODE = new Map<string, PermissionDef>(PERMISSIONS.map((p) => [p.code, p]));

export function permissionByCode(code: string): PermissionDef | undefined {
  return BY_CODE.get(code);
}

export function isPermissionCode(code: string): code is PermissionCode {
  return BY_CODE.has(code);
}

export const MODULE_LABELS: Record<PermissionModule, string> = {
  dashboard: "Dashboard",
  master: "Master",
  sales: "Penjualan",
  purchasing: "Pembelian",
  costing: "Produksi",
  makloon: "Makloon",
  production: "Produksi",
  inventory: "Persediaan",
  accounting: "Accounting",
  finance: "Finance",
  tax: "Pajak",
  settings: "Pengaturan",
  database: "Database",
};

/** Catalogue order, grouped by module — drives the role permission matrix. */
export const MODULE_ORDER: PermissionModule[] = [
  "dashboard",
  "sales",
  "purchasing",
  "costing",
  "makloon",
  "inventory",
  "finance",
  "tax",
  "accounting",
  "master",
  "settings",
  // The Produksi application's module comes last: the matrix lists the ERP's, then Produksi's (P254).
  "production",
  "database",
];

export function permissionsByModule(): Record<PermissionModule, PermissionDef[]> {
  const out = {} as Record<PermissionModule, PermissionDef[]>;
  for (const m of MODULE_ORDER) out[m] = [];
  for (const p of PERMISSIONS) out[p.module].push(p);
  return out;
}

/**
 * Permissions that let a user change who can do what. Granting any of these is
 * granting administration, so the guards in `user-admin.ts` treat them as the
 * privilege boundary: a user can never hand one to themselves.
 */
export const PRIVILEGE_PERMISSIONS: PermissionCode[] = [
  "USER_ROLE_ASSIGN",
  "ROLE_PERMISSION_MANAGE",
];

/**
 * What it takes to administer the application: reach the settings menu, reach
 * user management, read the register, create an account, and grant it a role.
 *
 * This is an ALL-OF set. `user-admin.ts` refuses any change that would leave no
 * active user holding every entry, so a user holding one or two of these — a
 * staff member who can see the settings menu to reach their own profile, say —
 * is not an administrator and is not counted as one.
 */
export const ADMIN_CRITICAL_PERMISSIONS: PermissionCode[] = [
  "MENU_SETTINGS_ACCESS",
  "MENU_USER_ACCESS",
  "USER_VIEW",
  "USER_CREATE",
  "USER_ROLE_ASSIGN",
];
