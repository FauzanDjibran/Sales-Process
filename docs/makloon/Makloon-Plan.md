# Makloon — Rencana Pembangunan Modul

> Rencana bangun modul Makloon dari analisa `Makloon-Akhir-Bulan.md`
> (keputusan M1–M22; **M21–M22 (08/12/2026) mengubah langkah 0, 4 dan 5**: Cara
> Pembebanan di `mkl_cost_type`; langkah 4 membangun Pengeluaran Biaya
> `mkl_cost_payment(_line)` dengan tabel sendiri yang juga melunasi tagihan,
> menggantikan purpose tanpa Partner di Pengeluaran bersama; langkah 5
> menyimpan WIP awal · pemakaian · terpakai · WIP akhir dan catatan di
> `mkl_close_line` / `mkl_close`, dengan isian Bahan Terpakai per kelompok; penutupan direvisi oleh M16–M20). 07/12/2026. **Belum dimulai.** Setiap langkah ditandai
> di sini saat selesai, seperti rencana lain (P287, P300, P339), dan mendapat
> nomor P3xx di `Claude-ERP.md` §12 di commit yang sama.

---

## 1. Lingkup

**Dibangun:** modul **Makloon** di rail ERP, berisi:

- Master: Kelompok HPP Makloon, Jenis Biaya Makloon;
- Operasi: Pemakaian Bahan, Penerimaan Barang Jadi;
- Biaya: Tagihan Biaya Makloon (+ purpose Pengeluaran *Pembayaran Biaya
  Makloon*), Penutupan HPP Makloon;
- Laporan: HPP Makloon per Fiscal Period.

**Tidak dibangun (dicatat saja):** Pembebanan Biaya Makloon untuk biaya non-kas
(§8.1 analisa, M13) dan akrual.

**Tidak disentuh:** aplikasi Produksi, `prd_*`, `connect_*`, Costing Walet.
Perubahan di kode bersama hanya berlaku untuk Item Barang Jadi Makloon:
penjaga nilai di `inventory.ts`, penolakan di Stock Issue, Stock Adjustment
dan Sales Return, serta kunci period dan qty terjual di Delivery Note
(langkah 1).

**Pola yang ditiru, bukan diimpor:**

| Makloon | Contoh yang ditiru |
| --- | --- |
| Pemakaian Bahan | `stock-issue.ts` (pick lot · lokasi · status, `issueStock`) |
| Penerimaan Barang Jadi | `stock-receipt.ts` purpose `purchase_bonus` (nilai 0, tanpa journal) |
| Tagihan Biaya + pembayaran | `production-cost-bill(-workflow).ts`, purpose `production_cost_payment` |
| Penutupan + kunci period | `production-close.ts`, `period-lock.ts`, `uncostedPeriodRefusal` |
| Master | entitas registry di `entities.ts` |

---

## 2. Aturan yang berlaku di semua langkah

- Tabel berawalan **`mkl_`** (M3). Kode di `src/lib/erp/makloon-*.ts`, action
  di `src/app/actions/makloon-*.ts`, layar di `src/app/(erp)/makloon/…` dan
  `src/components/makloon/`.
- Modul Makloon hanya menamai tabel `mkl_` dan memanggil kernel (`inventory`,
  `journal`, `period`, `document-number`, `ledger`). Modul lain tidak membaca
  tabel `mkl_` (§3.1). Ditegakkan oleh `tests/module-boundaries.test.ts`.
- Setiap migrasi memperbarui `DBML/erp.dbml.md` **Bagian D Makloon** di
  perubahan yang sama, lalu `npm run db:map` dijalankan.
- Setiap dokumen memakai `DocumentRegister`, `DocumentHeader`, `FormTabs`,
  `SaveButtons`, dan dry-run journal di konfirmasi Posting (P103, P308,
  P309).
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
| `mkl_cost_type` | `cost_type_code` (`mct.NNNN`), label, nama, `expense_account_id`, status, catatan, authorship |
| `m_item.is_makloon_fg` | boolean, default false |
| `m_item.mkl_hpp_group_id` | FK opsional ke `mkl_hpp_group`; CHECK: terisi ⇔ `is_makloon_fg` |

**Kode:**

- `nav.ts`: modul `makloon` (*Makloon*, `/makloon`) di antara Produksi
  (Costing) dan Persediaan, dengan grup Operasi · Biaya · Laporan · Master.
- `permissions.ts`: `MENU_MAKLOON_ACCESS`, `MAKLOON_HPP_GROUP_*`,
  `MAKLOON_COST_TYPE_*` (`VIEW / CREATE / EDIT / ACTIVATE / DEACTIVATE`).
  Migrasi memberikannya ke role ADMIN saja (P313).
- `entities.ts`: dua entitas registry, dilayani `/makloon/[entity]`.
  - Akun di master harus postable, aktif dan daun (leaf).
  - Akun yang dipakai tidak bisa dinonaktifkan.
  - Satuan kelompok terkunci setelah ada Penerimaan Barang Jadi.
- Form Item: **tab *Makloon*** (M15), dibuat dengan pola tab Timbangan
  (P321). Tab hanya tampil untuk Barang dengan Kelola Stok.
  - Centang **Barang Jadi Makloon**, dengan keterangan *"nilai stok dibentuk
    oleh Penutupan HPP Makloon"*.
  - Bila dicentang, muncul **Kelompok HPP Makloon** (wajib).
  - Satuan Dasar Item harus sama dengan satuan kelompoknya.
  - Centang dan kelompok terkunci setelah Item punya Penerimaan Barang Jadi.
  - Validasi ada di action Item. Data disimpan di dua kolom `m_item`, bukan
    tabel `mkl_`, supaya `inventory.ts` bisa membacanya tanpa melanggar batas
    modul.
- Account Mapping (`system-settings.ts`): kartu **Makloon** berisi
  *Account Hutang Biaya Makloon* dan *Account BOP Makloon Dibebankan*.
- `db:seed-accounts` (`starter-accounts.ts`), ditambahkan tanpa menimpa
  pilihan user (P130):
  - akun WIP Makloon dan HPP Makloon untuk kelompok *Makloon* dan *Non
    Makloon*;
  - Hutang Biaya Makloon dan BOP Makloon Dibebankan (kontra);
  - kedua mapping di atas.
- `prisma/seed.ts`: tidak ada perubahan. Kelompok dan Jenis Biaya adalah data
  perusahaan, jadi masuk ke `db:seed-makloon` (langkah 6).
- Aplikasi Database:
  - `DbApp` + `"makloon"`, `APP_TEXT` *Makloon*;
  - `AppFilter` *Semua / ERP / Produksi / Makloon*;
  - `db-schema.ts` membaca Bagian D DBML.
- `tests/module-boundaries.test.ts`: `MAKLOON_TABLES`, dan modul `makloon-*`
  hanya boleh menamai tabel `mkl_` + master.

**Selesai bila:**

- kedua master bisa dibuat, diubah dan dinonaktifkan;
- Item bisa diberi kelompok;
- modul tampil hanya bagi ADMIN;
- tabel `mkl_` tampil di filter Makloon aplikasi Database;
- test batas modul lulus.

### Langkah 1 — Penjaga barang jadi Makloon

Untuk Item yang `is_makloon_fg`-nya dicentang (§3.3 analisa):

- `inventory.ts`:
  - `issueStock` melepas **nilai 0** (M18, pengecualian lokal atas
    `inventory/stock-books` §2 butir 3). Delivery Note yang melepas 0 sudah
    tidak menulis journal (P120), jadi Delivery Note sendiri tidak berubah;
  - `receiveStock` hanya menerima nilai 0, kecuali Transfer Terima yang
    membawa kembali nilai yang dilepas Transfer Kirim;
  - `revaluePool` hanya boleh dipanggil oleh Penutupan HPP Makloon.
  Satu tempat ini menutup Receipt Note, Penerimaan Lain-lain, Stock
  Revaluation dan `db:stock-inject` bernilai.
- **Ditolak (M19):** Stock Issue (semua purpose), Stock Adjustment dan Receipt
  Note `sales_return` menolak Item itu, masing-masing dengan pemeriksaan di
  dokumennya sendiri, membaca centang di Item.
- **Delivery Note:** fungsi `deliveredQtyByItems(itemIds, from, to)` di modul
  Delivery Note untuk Penutupan (qty `sales_delivery` yang diposting, per
  item), supaya modul Makloon tidak menamai tabel `log_`.
- Test: tiap jalur di atas untuk Item Makloon; Item lain tidak berubah;
  Delivery Note berisi barang jadi makloon dan barang lain hanya menulis HPP
  barang lain.

**Selesai bila:** test lulus, dan `db:reconcile` mendapat cek *nilai pool Item
Makloon hanya bergerak oleh Penutupan*.

### Langkah 2 — Penerimaan Barang Jadi

**Skema** (`makloon_receipt`):

- `mkl_receipt`: `receipt_no` `MKR/YYYY/MM/NNNN`, `receipt_date`,
  `warehouse_id`, status (`Draft / Received / Cancelled`), `status_reason`,
  catatan, `received_at` / `received_by`, authorship.
- `mkl_receipt_line`: `item_id`, `hpp_group_id` (disalin dari Item), `uom_id`,
  `base_qty` `Decimal(18,6)`, `tracking_no`, `tracking_id` (diisi saat
  Terima), `expiry_date`, `location_id`, `stock_status_id`.

**Kode:**

- `makloon-receipt.ts`, `-workflow.ts`, action, form, register, view.
- Izin `MAKLOON_RECEIPT_VIEW / _CREATE / _EDIT / _RECEIVE / _CANCEL`.
- Draft → **Terima** → Diterima; Batalkan Draft dengan alasan.
- Terima, dengan period ditahan (`holdPostingPeriod`):
  - `receiveStock` per baris dengan nilai 0, **tanpa journal**;
  - No. Stok baru unik (W10), atau otomatis `<no>-<baris>`;
  - lokasi mengikuti aturan gudang (P267); Gudang Transit ditolak.
- Gudang dibatasi ke gudang user (P301).

**Selesai bila:**

- barang jadi tampil di Kartu Stok / Saldo Stok, dan nilainya tidak berubah;
- Delivery Note yang menjual barang itu diposting tanpa journal, walaupun
  pool-nya bernilai.

### Langkah 3 — Pemakaian Bahan

**Skema** (`makloon_issue`):

- `mkl_issue`: `issue_no` `MKI/…`, `issue_date`, `warehouse_id`,
  `hpp_group_id`, status (`Draft / Posted / Cancelled`), `status_reason`,
  catatan, `base_cost_amount`, `journal_id`.
- `mkl_issue_line`: `item_id`, `uom_id`, `base_qty`, `base_cost_amount`.
- `mkl_issue_tracking`: `pick_no`, `tracking_id`, `location_id`,
  `stock_status_id`, `base_qty`, `base_cost_amount`. Kunci pick: lot · lokasi
  · status (P268).

**Kode:**

- Pemilih lot memakai ulang `lotOptions` dan komponen pemilih yang sudah ada.
- Izin `MAKLOON_ISSUE_VIEW / _CREATE / _EDIT / _POST / _CANCEL`.
- Posting, dengan period ditahan:
  - `issueStock` per pick (stok kurang ditolak);
  - journal **Dr WIP Makloon** (akun kelompok) **/ Cr Persediaan** (Kategori
    Item, fallback Account Mapping);
  - dry-run preview.
- Barang jadi Makloon tidak boleh menjadi bahan (Item ber-kelompok ditolak).

**Selesai bila:** stok turun pada rata-rata, journal = Σ pick, dan WIP Makloon
per kelompok terbaca di General Ledger.

### Langkah 4 — Tagihan Biaya Makloon dan pembayarannya

**Skema** (`makloon_cost_bill`):

- `mkl_cost_bill`: `bill_no` `MKB/…`, `bill_date`, **tanpa `partner_id`**
  (M14), `payee_name` (teks bebas, opsional), `reference_no` (opsional),
  status (`Draft / Posted / Cancelled`),
  `status_reason`, catatan, `total_amount`, `payable_account_id`,
  `paid_amount` (CHECK 0 ≤ paid ≤ total), `journal_id`.
- `mkl_cost_bill_line`: `cost_type_id`, `expense_account_id` (disalin),
  deskripsi, `amount`.

**Kode:**

- Disalin dari bentuk `production-cost-bill` dengan nama Makloon.
- Izin `MAKLOON_COST_BILL_VIEW / _CREATE / _EDIT / _POST / _CANCEL`.
- Posting: **Dr Beban** per baris **/ Cr Hutang Biaya Makloon**, dry-run.
  Tidak ada AP item (M8).
- `cash-bank-purposes.ts`: purpose **`makloon_cost_payment`** (*Pembayaran
  Biaya Makloon*, Out, `BKK/…`):
  - **tanpa Partner** (M14): *Pilih Tagihan* langsung mendaftar Tagihan Biaya
    Makloon yang belum lunas, dengan kolom Dibayar Kepada dan No. Referensi;
  - boleh sebagian, tidak melebihi sisa;
  - tanpa pajak;
  - Dr payable tagihan / Cr Kas & Bank;
  - menambah `paid_amount` dengan tagihan dikunci.
  - Dokumen yang dibayar dibaca lewat fungsi modul Makloon, mengikuti pola
    `production_cost_payment`.
- Batalkan Draft hanya bila belum dibayar (sudah pasti untuk Draft).
- **Purpose tanpa Partner di Pengeluaran — sentuhan ke kode bersama.** Saat
  ini setiap purpose mewajibkan `partnerCategory` (`Customer | Supplier`),
  dan `fin_cash_bank_tx.partner_id` wajib (NOT NULL). Yang diubah:
  - migrasi: `fin_cash_bank_tx.partner_id` menjadi nullable, dengan CHECK
    bahwa hanya purpose `makloon_cost_payment` yang boleh kosong;
  - `partnerCategory` boleh `null`;
  - form Pengeluaran menyembunyikan pemilih Partner untuk purpose seperti itu,
    dan *Pilih Tagihan* tidak menunggu Partner;
  - validasi dan posting `cash-payment.ts` tidak menuntut Partner bila
    purpose tidak memintanya;
  - register menampilkan "—" di kolom Partner.
  Purpose lain tidak berubah. Akun Hutang Biaya Makloon di Account Mapping
  harus akun yang tidak mewajibkan Partner (divalidasi di kartu Makloon).

**Selesai bila:**

- tagihan gaji (tanpa Partner) bisa diposting, lalu dibayar dalam dua kali
  Pengeluaran;
- `paid_amount` sama dengan jumlah Pengeluaran;
- overdraw Kas & Bank ditolak.

### Langkah 5 — Penutupan HPP Makloon

**Skema** (`makloon_close`):

- `mkl_close`: `fiscal_period_id` **unik**, `close_date`, `bop_amount`,
  `total_qty`, `journal_id`, `closed_at` / `closed_by`.
- `mkl_close_line`: `hpp_group_id`, `uom_id`, `material_amount`,
  `bop_amount`, `cost_amount`, `produced_qty`, `sold_qty`, `hpp_amount`,
  `end_qty`, `base_end_amount`.
- `mkl_close_item`: `item_id`, `hpp_group_id`, `opening_qty`,
  `base_opening_amount`, `produced_qty`, `cost_amount`, `sold_qty`,
  `hpp_amount`, `end_qty`, `base_end_amount`.
- `acc_fiscal_period.makloon_closed_at` / `_by`, ditambah akun Jenis Biaya
  Makloon dalam kunci period (pola `acc_fiscal_period_lock`, P210).

**Kode** (`makloon-close.ts`, `makloon-close-shape.ts` pure dan client-safe):

- Satu fungsi `makloonFigures(periodId)` dipakai oleh penutupan dan oleh
  laporan period berjalan (§4.5 analisa):
  - Bahan(g) = Σ Pemakaian diposting; BOP = Σ Tagihan diposting (kelak +
    Pembebanan, M13); Qty(g) = Σ Penerimaan diterima;
  - BOP(g) dibagi menurut qty kelompok, Biaya(g) dibagi ke item menurut qty
    hasil; yang terbesar menyerap sisa rupiah;
  - per item: awal (pool pada akhir period sebelumnya), tersedia = awal +
    hasil, terjual = `deliveredQtyByItems`, HPP = round(V tersedia × terjual ÷
    Q tersedia), akhir = tersedia − terjual (M16, M17).
- Checklist (§4.5 analisa):
  - period sudah berakhir dan masih Open;
  - period sebelumnya yang beraktivitas sudah ditutup;
  - tidak ada Draft Makloon, atau Draft Delivery Note berisi barang jadi
    makloon, bertanggal dalam period;
  - **ada barang jadi** (M11);
  - akun lengkap, termasuk Persediaan Kategori Item barang jadinya (M20);
  - per item, awal + hasil − terjual = qty pool.
- **Tutup HPP Makloon** (`MAKLOON_CLOSE_VIEW / _RUN`), irreversibel, dengan
  dry-run:
  - di buku stok, per item, dua baris nilai saja lewat `revaluePool`:
    + Biaya(i), lalu − HPP(i);
  - satu journal bertanggal hari terakhir period: Dr Persediaan (Kategori
    Item) / Cr WIP(g) · Cr BOP Makloon Dibebankan, lalu Dr HPP(g) / Cr
    Persediaan.
- **Kunci:** posting dokumen Makloon, Delivery Note berisi barang jadi makloon
  dan journal ke akun Jenis Biaya Makloon bertanggal di period yang sudah
  ditutup ditolak (`period-lock.ts`).
- **Tutup Buku tahun:** `closing.ts` menyusun `unclosedMakloonPeriodRefusal`,
  seperti `uncostedPeriodRefusal` disusun di action closing.

**Selesai bila:**

- hitungan satu period sama dengan perhitungan tangan (contoh §4.5 analisa);
- WIP Makloon = 0 setelah penutupan, dan Nilai Persediaan barang jadi = nilai
  akhir penutupan = Persediaan di General Ledger;
- dokumen bertanggal di period yang ditutup ditolak;
- Tutup Buku menolak period Makloon yang belum ditutup.

### Langkah 6 — Laporan dan data demo

**Laporan HPP Makloon per Fiscal Period** (`/makloon/report/hpp`,
`REPORT_MAKLOON_HPP_VIEW`):

- satu blok per fiscal period dalam rentang yang dipilih, berisi baris per
  kelompok dengan kolom Persediaan Awal · Biaya Produksi (bahan · BOP) ·
  Hasil · Tersedia · Terjual · HPP · Persediaan Akhir; item di bawah
  kelompoknya bila dibuka;
- period yang sudah ditutup dibaca dari `mkl_close_line` / `mkl_close_item`;
- period berjalan dihitung dengan `makloonFigures` dan ditandai *Sementara*;
- Unduh XLSX bila murah (P219).

**`db:seed-makloon`** — ditambahkan tanpa menimpa data yang ada:

- dua Kelompok HPP (*Makloon*, *Non Makloon*, PCS);
- Jenis Biaya Makloon (Gaji Produksi, Listrik, Air, Sewa, Maintenance);
- Kelompok HPP untuk barang jadi demo yang sudah ada.

**Selesai bila:** laporan menampilkan HPP dan persediaan akhir per kelompok
untuk period yang ditutup dan untuk period yang sedang berjalan.

### Langkah 7 — Pemeriksaan dan test satu fiscal period penuh

**`db:reconcile`**, cek §10 analisa:

1. Pemakaian = pick = stok = journal.
2. Penerimaan qty = stok masuk, nilai 0, tanpa journal; Delivery Note barang
   jadi makloon bernilai 0, tanpa journal.
3. Nilai pool Item Makloon hanya bergerak oleh Penutupan.
4. Penutupan: Σ Biaya = Bahan + BOP = debit Persediaan; Σ HPP item = debit
   HPP; per item awal + hasil − terjual = akhir.
5. `paid_amount` = Pengeluaran yang diposting.
6. Tidak ada dokumen Makloon di period yang sudah ditutup.

Setiap cek dibuktikan bisa menangkap data yang sengaja dirusak, di dalam
transaksi yang di-rollback.

**`tests/makloon-flow.test.ts`** menjalankan satu fiscal period penuh:

1. Beli bahan.
2. Pakai bahan untuk dua kelompok.
3. Tagihan listrik dan tagihan gaji, keduanya tanpa Partner.
4. Bayar tagihan sebagian dan lunas.
5. Terima barang jadi untuk dua kelompok.
6. Jual sebagian barang jadi: Delivery Note tanpa journal.
7. Tutup period: biaya masuk persediaan, HPP dari yang terjual, persediaan
   akhir — semuanya sama dengan hitungan tangan; WIP = 0.
8. Period berikutnya: produksi dan penjualan lagi; rata-rata memuat saldo
   awal dari period pertama.
9. Dokumen yang ditanggali di period yang sudah ditutup ditolak; Stock Issue
   barang jadi makloon ditolak.

**Script Penjelasan:** `Script Penjelasan/Makloon/` berisi satu skrip per
menu.

**Selesai bila:** `npm test` dan `db:reconcile` lulus, lokal dan di Neon.

---

## 4. Urutan dan ketergantungan

```
0 Master ─┬─ 1 Penjaga barang jadi ── 2 Penerimaan Barang Jadi ─┐
          ├─ 3 Pemakaian Bahan ───────────────────────────────────┼─ 5 Penutupan ─ 6 Laporan ─ 7 Cek & test
          └─ 4 Tagihan Biaya + pembayaran ────────────────────────┘
```

Langkah 2, 3 dan 4 tidak saling bergantung setelah langkah 0 (dan 1 untuk
langkah 2). Ketiganya menyentuh berkas berbeda, kecuali `nav.ts`,
`permissions.ts` dan DBML.

---

## 5. Yang sengaja tidak dibangun

- **Pembebanan Biaya Makloon** (biaya non-kas, §8.1 analisa) — dicatat (M13).
- **Akrual** — biaya dicatat di bulan tagihannya datang.
- **Tagihan valas** — Tagihan Biaya Makloon hanya rupiah, seperti Tagihan
  Biaya Produksi.
- **WIP akhir** — seluruh biaya produksi period masuk ke barang jadinya (M1).
- **Barang jadi makloon keluar selain penjualan, dan retur penjualan** —
  ditolak dulu (M19).
- **Nilai awal go-live** untuk stok barang jadi yang sudah ada (Q5).
- **Membatalkan penutupan** — irreversibel, seperti P210.
