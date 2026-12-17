# Makloon — Rencana Pembangunan Modul

> Rencana bangun modul Makloon dari analisa `Makloon-Akhir-Bulan.md`
> (keputusan M1–M23) dan artifact *Modul Makloon* (spesifikasi perilaku dan
> layar, dibangun 1:1). Direvisi 15/12/2026: **Tagihan Biaya Makloon ditunda
> (M23)** — BOP hanya dari **Pengeluaran Biaya** yang dibayar langsung; WIP
> Akhir diisi di Penutupan (M22). **Langkah 0–1 dibangun 16/12/2026 (P390),
> langkah 2–4 dibangun 17/12/2026 (P400), langkah 5 dibangun 17/12/2026 (P403),
> langkah 6 dibangun 18/12/2026 (P408), langkah 7 dibangun 18/12/2026
> (P409); Script Penjelasan belum.** Setiap langkah ditandai
> di sini saat selesai, seperti rencana lain (P287, P300, P339), dan mendapat
> nomor P3xx di `Claude-ERP.md` §12 di commit yang sama.

---

## 1. Lingkup

**Dibangun:** modul **Makloon** di rail ERP, berisi:

- Master: Kelompok HPP Makloon, Jenis Biaya Makloon;
- Operasi: Pemakaian Bahan, Penerimaan Barang Jadi;
- Biaya: **Pengeluaran Biaya** (biaya produksi dibayar langsung dari Kas &
  Bank), Penutupan HPP Makloon;
- Laporan: HPP Makloon per Fiscal Period.

**Ditunda (M23):** Tagihan Biaya Makloon, Hutang Biaya Makloon, dan pelunasan
tagihan lewat Pengeluaran Biaya. Rencananya tetap ada di §6 supaya bisa
dipasang belakangan tanpa membongkar apa pun.

**Tidak dibangun (dicatat saja):** Pembebanan Biaya Makloon untuk biaya
non-kas (§8.1 analisa, M13) dan akrual.

**Tidak disentuh:** aplikasi Produksi, `prd_*`, `connect_*`, Costing Walet.
Perubahan di kode bersama hanya berlaku untuk Item Barang Jadi Makloon:
penjaga nilai di `inventory.ts`, penolakan di Stock Issue dan Stock
Adjustment (retur penjualan dibuka bernilai 0, P398), serta kunci period dan qty terjual di Delivery Note
(langkah 1).

**Pola yang ditiru, bukan diimpor:**

| Makloon | Contoh yang ditiru |
| --- | --- |
| Pemakaian Bahan | `stock-issue.ts` (pick lot · lokasi · status, `issueStock`) |
| Penerimaan Barang Jadi | `stock-receipt.ts` purpose `purchase_bonus` (nilai 0, tanpa journal) |
| Pengeluaran Biaya | `cash-transfer.ts` (P299): dokumen dengan tabel sendiri yang menulis Buku Kas & Bank lewat `recordCashBankEntry`; kartu *Dampak Transaksi* dari Pengeluaran (P243) |
| Penutupan + kunci period | `period-lock.ts`, `acc_fiscal_period_lock` (P210), `uncostedPeriodRefusal` |
| Master | entitas registry di `entities.ts` |

---

## 2. Aturan yang berlaku di semua langkah

- Tabel berawalan **`mkl_`** (M3). Kode di `src/lib/erp/makloon-*.ts`, action
  di `src/app/actions/makloon-*.ts`, layar di `src/app/(erp)/makloon/…` dan
  `src/components/makloon/`.
- Modul Makloon hanya menamai tabel `mkl_` dan memanggil kernel (`inventory`,
  `journal`, `cash-bank`, `period`, `document-number`, `ledger`) serta
  `deliveredQtyByItems` dari modul Delivery Note. Modul lain tidak membaca
  tabel `mkl_` (§3.1). Ditegakkan oleh `tests/module-boundaries.test.ts`.
- Setiap migrasi memperbarui `DBML/erp.dbml.md` **Bagian D Makloon** di
  perubahan yang sama, lalu `npm run db:map` dijalankan.
- Setiap dokumen memakai `DocumentRegister`, `DocumentHeader`, `FormTabs`,
  `SaveButtons`, dan dry-run journal di konfirmasi Posting (P103, P308,
  P309).
- Rupiah saja: Pengeluaran Biaya hanya dari Kas & Bank IDR, seperti Tagihan
  Biaya Produksi.
- Sebelum melapor selesai: `npm run build`, `npm run lint`, `npm test`, dicoba
  di browser, dan baris di Postgres diperiksa. Setelah push yang membawa
  migrasi: `db:neon-migrate`.

---

## 3. Langkah

### Langkah 0 — Kerangka modul dan master

**Skema** (migrasi `makloon_masters`):

| Tabel / kolom | Isi |
| --- | --- |
| `mkl_hpp_group` | `hpp_group_code` (`mhg.NNNN`), label, nama, `uom_id`, `wip_account_id`, `hpp_account_id`, status, catatan, authorship |
| `mkl_cost_type` | `cost_type_code` (`mct.NNNN`), label, nama, `expense_account_id`, status, catatan, authorship. **Tanpa Cara Pembebanan** selama Tagihan ditunda: setiap Jenis Biaya dibayar langsung. Kolom `charge_mode` ditambahkan bersama Tagihan (§6), default *Dibayar Langsung* untuk yang sudah ada |
| `m_item.is_makloon_fg` | boolean, default false |
| `m_item.mkl_hpp_group_id` | FK opsional ke `mkl_hpp_group`; CHECK: terisi ⇔ `is_makloon_fg` |

**Kode:**

- `nav.ts`: modul `makloon` (*Makloon*, `/makloon`) di antara Produksi
  (Costing) dan Persediaan, grup **Operasi** (Pemakaian Bahan, Penerimaan
  Barang Jadi) · **Biaya** (Pengeluaran Biaya, Penutupan HPP Makloon) ·
  **Laporan** · **Master**.
- `permissions.ts`: `MENU_MAKLOON_ACCESS`, `MAKLOON_HPP_GROUP_*`,
  `MAKLOON_COST_TYPE_*` (`VIEW / CREATE / EDIT / ACTIVATE / DEACTIVATE`).
  Migrasi memberikannya ke role ADMIN saja (P313).
- `entities.ts`: dua entitas registry, dilayani `/makloon/[entity]`.
  - Akun di master harus postable, aktif dan daun (leaf); akun beban Jenis
    Biaya tidak boleh mewajibkan Partner (Pengeluaran Biaya tanpa Partner).
  - Akun yang dipakai tidak bisa dinonaktifkan.
  - Satuan kelompok terkunci setelah ada Penerimaan Barang Jadi.
- Form Item: **tab *Makloon*** (M15), pola tab Timbangan (P321), hanya untuk
  Barang dengan Kelola Stok.
  - Centang **Barang Jadi Makloon** (*nilai stok dibentuk oleh Penutupan HPP
    Makloon*); bila dicentang, **Kelompok HPP Makloon** wajib.
  - Satuan Dasar Item harus sama dengan satuan kelompoknya.
  - Centang dan kelompok terkunci setelah Item punya Penerimaan Barang Jadi.
  - Validasi di action Item; dua kolom di `m_item` supaya `inventory.ts`
    membacanya tanpa melanggar batas modul.
- Account Mapping (`system-settings.ts`): kartu **Makloon** berisi satu akun,
  *Account BOP Makloon Dibebankan* (kontra beban). *Account Hutang Biaya
  Makloon* menyusul bersama Tagihan (§6).
- `db:seed-accounts`: akun WIP Makloon dan HPP Makloon untuk kelompok
  *Makloon* dan *Non Makloon*, BOP Makloon Dibebankan dan mapping-nya, tanpa
  menimpa pilihan user (P130).
- Aplikasi Database: `DbApp` + `"makloon"`, filter *Semua / ERP / Produksi /
  Makloon*, `db-schema.ts` membaca Bagian D DBML.
- `tests/module-boundaries.test.ts`: `MAKLOON_TABLES`.

**Selesai bila:** kedua master bisa dibuat, diubah dan dinonaktifkan; Item
bisa diberi kelompok; modul tampil hanya bagi ADMIN; tabel `mkl_` tampil di
filter Makloon; test batas modul lulus.

**Dibangun 16/12/2026 (P390), dengan penyimpangan ini:**

- Tabel `mkl_` ada di **Bagian B ERP**, seksi *Makloon* DBML, bukan Bagian D,
  dan aplikasi Database belum punya filter *Makloon*: tabelnya tampil di
  bawah ERP. Bagian D dan filternya dibuat bila Makloon menjadi aplikasi
  sendiri.
- Slug Jenis Biaya Makloon adalah `expense-type`, karena `cost-type` sudah
  dipakai Jenis Biaya Produksi dan halaman registry mencari entitas dari
  slug saja.
- Centang dan kelompok Item terkunci begitu **Item punya pergerakan stok apa
  pun**, bukan baru setelah Penerimaan Barang Jadi (yang belum ada).
- Satuan kelompok belum dikunci: kuncinya dipasang bersama Penerimaan Barang
  Jadi (langkah 2).
- Kelompok tidak bisa dinonaktifkan selama ada Item aktif yang memakainya.

### Langkah 1 — Penjaga barang jadi Makloon

Untuk Item yang `is_makloon_fg`-nya dicentang (§3.3 analisa):

- `inventory.ts`:
  - `issueStock` melepas **nilai 0** (M18, pengecualian lokal atas
    `inventory/stock-books` §2 butir 3). Delivery Note yang melepas 0 sudah
    tidak menulis journal (P120), jadi Delivery Note sendiri tidak berubah;
  - `receiveStock` hanya menerima nilai 0, kecuali Transfer Terima yang
    membawa kembali nilai yang dilepas Transfer Kirim;
  - `revaluePool` hanya boleh dipanggil oleh Penutupan HPP Makloon untuk Item
    itu (Stock Revaluation menolaknya).
  Satu tempat ini menutup Receipt Note, Penerimaan Lain-lain, Stock
  Revaluation dan `db:stock-inject` bernilai.
- **Ditolak (M19):** Stock Issue (semua purpose), Stock Adjustment dan Receipt
  Note `sales_return` menolak Item itu, masing-masing di dokumennya sendiri.
- **Delivery Note:** `deliveredQtyByItems(itemIds, from, to)` (qty
  `sales_delivery` yang diposting, per item) untuk Penutupan.
- Test: tiap jalur di atas untuk Item Makloon; Item lain tidak berubah;
  Delivery Note berisi barang jadi makloon dan barang lain hanya menulis HPP
  barang lain.

**Selesai bila:** test lulus, dan `db:reconcile` mendapat cek *nilai pool Item
Makloon hanya bergerak oleh Penutupan*.

**Dibangun 16/12/2026 (P390).** `receiveStock` menolak nilai bukan 0 tanpa
pengecualian: Transfer Kirim melepas 0, jadi Transfer Terima juga membawa 0.
`revaluePool` menerima `makloonClose` dan menolak bila tidak cocok dengan
Item. Retur ditolak di **Sales Return** (sebelum barang sempat diterima),
bukan di Receipt Note. Pemilih barang Stock Issue, Stock Adjustment dan Stock
Revaluation tidak menawarkan Item Makloon. Cek `db:reconcile` menerima semua
baris nilai Item Makloon bernilai 0; baris Penutupan diizinkan di langkah 5.

**Diubah 17/12/2026 (P398).** Sales Return tidak lagi menolak barang jadi
makloon: Receipt Note `sales_return` memasukkannya dengan nilai 0 (nilai
keluarnya 0), tanpa journal persediaan. `revaluePool` dengan `makloonClose`
menerima pool berqty 0, dan `assertMakloonPoolsEmptied` (dipanggil di akhir
Penutupan, langkah 5) menolak pool kosong yang masih bernilai. Langkah 5
membaca qty terjual bersih: `deliveredQtyByItems` dikurangi qty Receipt Note
`sales_return` posted di period itu. Barang jadi makloon tetap satu stock
ledger dengan barang lain; yang berbeda hanya cara menilai pool per item.
`tests/makloon-guard.test.ts`.

### Langkah 2 — Penerimaan Barang Jadi

**Skema** (`makloon_receipt`):

- `mkl_receipt`: `receipt_no` `MKR/YYYY/MM/NNNN`, `receipt_date`,
  `warehouse_id`, status (`Draft / Received / Cancelled`), `status_reason`,
  catatan, `received_at` / `received_by`, authorship.
- `mkl_receipt_line`: `item_id`, `hpp_group_id` (disalin dari Item), `uom_id`,
  `base_qty` `Decimal(18,6)` (diketik 4 desimal, P359), `tracking_no`,
  `tracking_id` (diisi saat Terima), `expiry_date`, `location_id`,
  `stock_status_id`.

**Kode:** `makloon-receipt.ts`, `-workflow.ts`, action, form, register, view;
izin `MAKLOON_RECEIPT_VIEW / _CREATE / _EDIT / _RECEIVE / _CANCEL`.

- Draft → **Terima** → Diterima; Batalkan Draft dengan alasan.
- Terima, period ditahan (`holdPostingPeriod`): `receiveStock` per baris
  bernilai 0, **tanpa journal**; No. Stok baru unik (W10) atau otomatis
  `<no>-<baris>`; lokasi mengikuti gudang (P267); Gudang Transit ditolak.
- Hanya Item Barang Jadi Makloon; gudang dibatasi ke gudang user (P301).

**Selesai bila:** barang jadi tampil di Kartu Stok / Saldo Stok tanpa nilai
berubah; Delivery Note yang menjualnya diposting tanpa journal.

**Dibangun 17/12/2026 (P400), dengan penyimpangan ini:** satu file workflow
dan satu komponen aksi untuk ketiga dokumen (`makloon-doc-workflow.ts`,
`makloon-doc-actions.tsx`), bukan `-workflow.ts` per dokumen; status
dokumen boleh status stok apa pun (default Tersedia); satuan baris harus sama
dengan satuan Kelompok HPP-nya, dan Kelompok yang sudah punya penerimaan
Diterima tidak bisa mengganti satuan.

### Langkah 3 — Pemakaian Bahan

**Skema** (`makloon_issue`):

- `mkl_issue`: `issue_no` `MKI/…`, `issue_date`, `warehouse_id`,
  `hpp_group_id`, status (`Draft / Posted / Cancelled`), `status_reason`,
  catatan, `base_cost_amount`, `journal_id`.
- `mkl_issue_line`: `item_id`, `uom_id`, `base_qty`, `base_cost_amount`.
- `mkl_issue_tracking`: `pick_no`, `tracking_id`, `location_id`,
  `stock_status_id`, `base_qty`, `base_cost_amount`; kunci pick lot · lokasi ·
  status (P268).

**Kode:** pemilih lot memakai `lotOptions` dan komponen pemilih yang ada; izin
`MAKLOON_ISSUE_VIEW / _CREATE / _EDIT / _POST / _CANCEL`.

- Posting, period ditahan: `issueStock` per pick (stok kurang ditolak);
  journal **Dr WIP Makloon** (akun kelompok) **/ Cr Persediaan** (Kategori
  Item, fallback Account Mapping); dry-run preview.
- Barang Jadi Makloon tidak boleh menjadi bahan.

**Selesai bila:** stok turun pada rata-rata, journal = Σ pick, WIP per
kelompok terbaca di General Ledger.

**Dibangun 17/12/2026 (P400).** Pemilih stok memakai *Pilih Stok* dari Stock
Adjustment (`StockAdjustmentPicker`), bukan `lotOptions`; bahan hanya dari
stok **Tersedia**; qty 4 desimal kecuali mengambil seluruh isi bucket (P359).

### Langkah 4 — Pengeluaran Biaya (biaya dibayar langsung)

**Skema** (`makloon_cost_payment`):

- `mkl_cost_payment`: `payment_no` `MKP/YYYY/MM/NNNN`, `payment_date`,
  `cash_bank_id` (IDR), **tanpa `partner_id`** (M14), `payee_name` (teks
  bebas, opsional), `reference_no` (opsional), status (`Draft / Posted /
  Cancelled`), `status_reason`, catatan, `total_amount`, `fee_amount` (biaya
  bank, ditanggung perusahaan), `journal_id`, authorship.
- `mkl_cost_payment_line`: `cost_type_id`, `expense_account_id` (disalin saat
  Posting), deskripsi, `amount` (> 0, rupiah utuh).

**Kode:** `makloon-cost-payment.ts`, `-workflow.ts`, action, form, register,
view; izin `MAKLOON_COST_PAYMENT_VIEW / _CREATE / _EDIT / _POST / _CANCEL`.

- Form seperti artifact: header Tanggal · Kas & Bank · Dibayar Kepada · No.
  Referensi · Catatan; tab **Biaya** (baris Jenis Biaya · Deskripsi · Jumlah);
  kotak total (Biaya, Biaya bank, Dana keluar dari bank); kartu *Dampak
  Transaksi* Kas & Bank selama Draft (P243). Register dengan ubin Saldo Kas &
  Bank.
- Draft → **Posting** → Diposting; Batalkan Draft dengan alasan.
- **Posting**, satu transaksi, period ditahan: `recordCashBankEntry` Out
  sebesar total + biaya bank (overdraw per hari ditolak, P221); journal **Dr
  Beban per baris · Dr Beban Bank / Cr Kas & Bank**; dry-run preview. Tidak
  ada hutang dan tidak ada AP item.
- Dokumen tidak muncul di menu Pengeluaran bersama; Buku Kas & Bank
  menampilkannya lewat `document-numbers.ts` (P219), seperti Transfer.
- Ditolak bila tanggalnya di period yang sudah ditutup Makloon (langkah 5).

**Selesai bila:** biaya gaji dan listrik tanpa Partner bisa diposting; Buku
Kas & Bank turun tepat total + biaya bank; overdraw ditolak; beban terbaca
per Jenis Biaya di General Ledger.

**Dibangun 17/12/2026 (P400).** Penolakan untuk period yang ditutup Makloon
menyusul bersama kuncinya di langkah 5. Kas & Bank hanya yang rupiah.

### Langkah 5 — Penutupan HPP Makloon

**Skema** (`makloon_close`):

- `mkl_close`: `fiscal_period_id` **unik**, `close_date`, `bop_amount`,
  `note` (wajib), `journal_id`, `closed_at` / `closed_by`.
- `mkl_close_line` (per kelompok): `hpp_group_id`, `uom_id`,
  `base_wip_open_amount`, `base_issued_amount`, `base_wip_end_amount`
  (isian), `base_material_amount` (terpakai), `base_bop_amount`,
  `base_cost_amount` (modal produksi), `produced_qty`, `opening_qty`,
  `base_opening_amount`, `sold_qty`, `base_hpp_amount`.
- `mkl_close_cost` (BOP per Jenis Biaya): `cost_type_id`, `base_amount`.
- `mkl_close_item` (per item, untuk laporan): `item_id`, `hpp_group_id`,
  `opening_qty`, `base_opening_amount`, `produced_qty`, `base_cost_amount`,
  `sold_qty`, `base_hpp_amount`, `end_qty`, `base_end_amount`.
- `acc_fiscal_period.makloon_closed_at` / `_by`, dan akun Jenis Biaya Makloon
  dalam kunci period (pola `acc_fiscal_period_lock`, P210).

**Kode** (`makloon-close.ts`, `makloon-close-shape.ts` pure dan
client-safe — hitungan yang sama dipakai form, posting dan laporan):

- `makloonFigures(period, wipEnd)`, sama dengan `figures` di artifact:
  - WIP awal(g) = saldo GL akun WIP kelompok di awal period; Pemakaian(g) =
    Σ Pemakaian Bahan diposting; Tersedia = awal + pemakaian;
  - **Bahan terpakai(g) = Tersedia − WIP Akhir(g)**; period berjalan
    (*Sementara*) menganggap seluruhnya terpakai;
  - **BOP = Σ baris Pengeluaran Biaya diposting** dalam period, per Jenis
    Biaya; dibagi ke kelompok menurut qty hasil (yang terbesar menyerap sisa
    rupiah);
  - Modal produksi(g) = terpakai + BOP(g); Biaya per satuan hasil = modal ÷
    qty hasil;
  - per item: modal dibagi menurut qty hasil; awal = pool pada akhir period
    sebelumnya; terjual = `deliveredQtyByItems`; HPP = round(V tersedia ×
    terjual ÷ Q tersedia), V utuh bila habis (M16, M17).
- **Halaman Penutupan** (M22, 1:1 dari artifact): daftar fiscal period dengan
  statusnya; halaman period berisi checklist, lalu satu tabel alur per
  kelompok — **1 Bahan** (WIP awal · Pemakaian bahan · Bahan tersedia · WIP
  akhir *diisi* · BAHAN TERPAKAI), **2 BOP** (satu baris per Jenis Biaya ·
  Total BOP · BOP PER KELOMPOK), **MODAL PRODUKSI** dan Biaya per satuan
  hasil, **3 Barang jadi** (Persediaan awal · Hasil produksi · TERSEDIA
  DIJUAL, nilai lalu qty), **4 Penjualan** (Terjual · NILAI HPP · HPP PER
  SATUAN). Qty dan per satuan Total hanya bila semua kelompok satu satuan.
  Lalu Catatan Penutupan (wajib) dan tombol **Tutup HPP Makloon**.
- **Checklist:** period sudah berakhir dan Open; period sebelumnya yang
  beraktivitas sudah ditutup; tidak ada Draft Makloon (Pemakaian, Penerimaan,
  Pengeluaran Biaya) atau Draft Delivery Note berisi barang jadi makloon
  bertanggal dalam period; **ada barang jadi** (M11); akun lengkap (WIP, HPP,
  BOP Dibebankan, Persediaan Kategori Item barang jadi, M20); per item awal +
  hasil − terjual = qty pool.
- **Isian:** WIP Akhir wajib untuk tiap kelompok yang punya barang jadi dan
  bahan, 0 ≤ WIP Akhir ≤ Tersedia; kelompok tanpa barang jadi terkunci di
  Tersedia (seluruh bahan terbawa).
- **Tutup HPP Makloon** (`MAKLOON_CLOSE_VIEW / _RUN`), irreversibel, dry-run:
  - buku stok, per item, dua baris nilai saja lewat `revaluePool`: + Biaya(i),
    lalu − HPP(i);
  - satu journal bertanggal hari terakhir period: **Dr Persediaan** (Kategori
    Item) **/ Cr WIP(g)** sebesar terpakai **· Cr BOP Makloon Dibebankan**;
    lalu **Dr HPP(g) / Cr Persediaan**. Sisa WIP tetap di akun WIP dan
    menjadi WIP awal bulan berikutnya.
- **Kunci:** posting dokumen Makloon, Delivery Note berisi barang jadi
  makloon, dan journal ke akun Jenis Biaya Makloon bertanggal di period yang
  sudah ditutup ditolak (`period-lock.ts`).
- **Tutup Buku tahun:** `closing.ts` menyusun `unclosedMakloonPeriodRefusal`.

**Selesai bila:** hitungan satu period sama dengan artifact (Oktober seed:
Total BOP 61.220.000, Modal 99.926.800, Biaya per satuan MKL 8.281,19, Nilai
HPP 68.790.870); WIP setelah penutupan = WIP Akhir yang diisi; Nilai
Persediaan barang jadi = Persediaan di General Ledger; dokumen di period
tertutup ditolak; Tutup Buku menolak period Makloon yang belum ditutup.

**Dibangun 17/12/2026 (P403), dengan penyimpangan ini:**

- **WIP awal dibaca dari dokumen, bukan saldo GL:** Σ Pemakaian Bahan
  diposting sebelum period − Σ bahan terpakai penutupan sebelumnya, per
  kelompok. Sama dengan saldo akun WIP selama tidak ada journal lain ke akun
  itu, dan tetap benar bila dua kelompok berbagi satu akun WIP.
- **Persediaan awal per item** = akhir penutupan terakhir sebelum period
  (bukan pool di akhir bulan sebelumnya). Period di antaranya yang belum
  ditutup tidak dihitung ulang; checklist menolak menutup melewatinya.
- **Terjual = Delivery Note dikurangi Receipt Note `sales_return`** dalam
  period (P398), boleh negatif.
- Checklist menambah **"Fiscal period masih Open"** (journal penutupan tidak
  bisa diposting ke period Terkunci) dan menghitung Draft Receipt Note retur
  barang jadi.
- **Kunci akun** memakai tabel `acc_fiscal_period_lock` yang sama dengan
  Penutupan Biaya Produksi: akun beban semua Jenis Biaya Makloon, akun WIP
  kelompok, dan BOP Makloon Dibebankan. Akun yang dipakai bersama modul lain
  ikut terkunci untuk period itu.
- Tab dokumen tanpa *Tagihan Biaya* (ditunda, M23); *Reset Simulasi* dan
  *Kosongkan Bulan* artifact tidak dibangun (alat simulasi). Journal
  penutupan ditampilkan sebagai tautan, bukan tabel barisnya.
- Halaman per fiscal period di `/makloon/close/<id period>`; journal
  menautkan penutupan lewat `/makloon/close/doc/<id>`.
- Belum dicocokkan dengan angka Oktober artifact: butuh data demo langkah 6.

### Langkah 6 — Laporan dan data demo

**Laporan HPP Makloon per Fiscal Period** (`/makloon/report/hpp`,
`REPORT_MAKLOON_HPP_VIEW`): satu blok per period dalam rentang, baris per
kelompok dengan item di bawahnya bila dibuka — Persediaan Awal · WIP awal ·
Bahan terpakai · BOP · WIP akhir · Hasil · Tersedia · Terjual · HPP ·
Persediaan Akhir. Period tertutup dibaca dari `mkl_close_*`; period berjalan
dari `makloonFigures`, ditandai *Sementara*. Unduh XLSX bila murah (P219).

**`db:seed-makloon`**, tanpa menimpa data yang ada: dua Kelompok HPP
(*Makloon*, *Non Makloon*, PCS); Jenis Biaya Makloon (Gaji Produksi, Listrik,
Air, Sewa Mesin, Maintenance Mesin, Transport Produksi); kelompok untuk
barang jadi demo.

**Selesai bila:** laporan menampilkan HPP, WIP akhir dan persediaan akhir per
kelompok untuk period tertutup dan berjalan.

**Dibangun 18/12/2026 (P408), dengan penyimpangan ini:**

- Kolom laporan mengikuti artifact (`HppReport`): per period dua tabel —
  bahan per kelompok (WIP Awal · Pemakaian · WIP Tersedia · Terpakai · WIP
  Akhir) lalu barang jadi per kelompok dan item (Persediaan Awal · Biaya
  Produksi · Tersedia · Terjual · HPP · Persediaan Akhir); BOP tampil di dalam
  Biaya Produksi, tidak sebagai kolom sendiri.
- Hitungan memakai fungsi penutupan yang sama (`closeFigures`); period tanpa
  aktivitas dan period yang belum dimulai tidak ditampilkan.
- **Unduh XLSX belum dibuat.**
- Seed: kelompok **MKL** / **NMK** di akun WIP dan HPP Makloon / Non Makloon,
  enam Jenis Biaya Makloon di akun biaya produksi starter, dan tiga barang
  jadi artifact (BJ-SRM30, BJ-LTN100 di MKL; BJ-SBN80 di NMK) tanpa stok awal.
  Barang jadi demo lama (FG-001…) tidak ditandai makloon: sudah punya stok
  bernilai. Dokumen demo tidak dibuat.

### Langkah 7 — Pemeriksaan dan test satu fiscal period penuh

**`db:reconcile`:**

1. Pemakaian = pick = stok = journal Dr WIP.
2. Penerimaan qty = stok masuk, nilai 0, tanpa journal; Delivery Note barang
   jadi makloon bernilai 0, tanpa journal.
3. Nilai pool Item Makloon hanya bergerak oleh Penutupan.
4. Pengeluaran Biaya diposting: total = Σ baris = journal beban; total +
   biaya bank = Buku Kas & Bank Out.
5. Penutupan: terpakai = tersedia − WIP akhir per kelompok; Σ modal = Σ
   terpakai + BOP = debit Persediaan; BOP = Σ `mkl_close_cost` = Σ Pengeluaran
   Biaya period itu; Σ HPP item = debit HPP; WIP akhir = saldo GL akun WIP di
   akhir period; per item awal + hasil − terjual = akhir.
6. Tidak ada dokumen Makloon di period yang sudah ditutup.

Setiap cek dibuktikan menangkap data yang dirusak, dalam transaksi yang
di-rollback.

**`tests/makloon-flow.test.ts`**, satu period penuh lalu satu lagi: beli
bahan; pakai untuk dua kelompok; Pengeluaran Biaya gaji dan listrik; terima
barang jadi; jual sebagian (Delivery Note tanpa journal); tutup dengan WIP
Akhir sebagian — angka sama dengan hitungan tangan; period berikutnya WIP awal
= WIP akhir sebelumnya dan rata-rata memuat saldo awal; dokumen di period
tertutup ditolak; Stock Issue barang jadi makloon ditolak.

**Script Penjelasan:** `Script Penjelasan/Makloon/`, satu skrip per menu.

**Selesai bila:** `npm test` dan `db:reconcile` lulus, lokal dan di Neon.

**Dibangun 18/12/2026 (P409), dengan penyimpangan ini:**

- Sembilan cek area `makloon`; cek 2 dipecah (Penerimaan, Delivery Note), cek
  5 dipecah (baris dan item; BOP, nilai dan journal; WIP Akhir = GL).
- Journal Penutupan dicek per akun: Persediaan +modal tidak dicek terpisah,
  karena akunnya ikut Kategori Item; WIP −terpakai, BOP Dibebankan −BOP dan
  HPP +HPP dicek, ditambah baris nilai persediaan = modal − HPP.
- "Tidak ada dokumen di period tertutup" berarti tidak ada yang **diposting
  sesudah** penutupannya (waktu baris stok, `received_at`, waktu journal).
- Penjualan di test memakai Pengajuan Pengiriman Kembali + Delivery Note
  `return_redelivery` (dihitung terjual, SR30), bukan rantai PO Customer.
- Ditemukan: Stock Issue menolak barang jadi makloon dengan pesan "Hanya Barang
  dengan Kelola Stok"; ceknya kini sebelum cek barang, pesannya benar.
- **Script Penjelasan belum dibuat.**

---

## 4. Urutan dan ketergantungan

```
0 Master ─┬─ 1 Penjaga barang jadi ── 2 Penerimaan Barang Jadi ─┐
          ├─ 3 Pemakaian Bahan ───────────────────────────────────┼─ 5 Penutupan ─ 6 Laporan ─ 7 Cek & test
          └─ 4 Pengeluaran Biaya ─────────────────────────────────┘
```

Langkah 2, 3 dan 4 tidak saling bergantung setelah langkah 0 (dan 1 untuk
langkah 2). Usul satu review per fase: **fase A** = langkah 0–1, **fase B** =
2–4, **fase C** = 5–7.

---

## 5. Yang sengaja tidak dibangun

- **Tagihan Biaya Makloon dan Hutang Biaya Makloon** — ditunda (M23, §6).
- **Pembebanan Biaya Makloon** (biaya non-kas) — dicatat (M13).
- **Akrual** — biaya dicatat di bulan dibayar.
- **Valas** — rupiah saja.
- **WIP BOP** — hanya bahan yang terbawa; BOP habis tiap period (M22).
- **Barang jadi makloon keluar selain penjualan** — ditolak dulu (M19).
  Retur penjualan dibuka bernilai 0 (P398).
- **Nilai awal go-live** stok barang jadi yang sudah ada (Q5).
- **Membatalkan penutupan** — irreversibel, seperti P210.

## 6. Bila Tagihan Biaya dihidupkan kembali

Tanpa membongkar yang dibangun: `mkl_cost_type.charge_mode` (*Lewat Tagihan* /
*Dibayar Langsung*, default langsung); `mkl_cost_bill(_line)` (`MKB/…`, tanpa
Partner, `paid_amount`) dengan journal Dr Beban / Cr Hutang Biaya Makloon;
mapping *Account Hutang Biaya Makloon*; `mkl_cost_payment_settle` sebagai tab
kedua Pengeluaran Biaya untuk melunasinya (Dr Hutang / Cr Kas & Bank); BOP =
Σ tagihan + Σ biaya langsung; cek `paid_amount` di `db:reconcile`. Artifact
sudah memperagakan semuanya.
