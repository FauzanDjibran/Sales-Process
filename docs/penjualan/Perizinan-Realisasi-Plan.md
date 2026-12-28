# Perizinan — Realisasi sebagai Dokumen Sendiri (Plan Update)

> Status: **disetujui 16/12/2026 (P397; di branch semula P396, nomor itu sudah dipakai Tagihan Lain-lain di main), semua rekomendasi; QRZ3: tanpa retest.** **Dibangun 17/12/2026** (langkah 0–6, §8).
> Mengubah alur `Perizinan-Concept.md` (Z1–Z23, P137–P144). Setiap aturan diberi
> nomor **RZ1…**, pertanyaan terbuka **QRZ…**. Setelah disetujui, keputusan
> masuk `Claude-ERP.md` §12 dan tiap langkah build dicatat saat selesai.

---

## 1. Ringkasan perubahan

| Bagian | Sekarang (P139–P144) | Baru |
| --- | --- | --- |
| Pengajuan Perizinan | Estimasi **dan** realisasi di satu dokumen; status Disetujui → Terealisasi → Selesai | **Hanya estimasi.** Draft → Ajukan → Setujui → **Open** → **Ditutup** |
| Realisasi | Mode di Pengajuan, satu `RLZ/…` per Pengajuan, semua uji sekaligus | **Dokumen sendiri** (`RLZ/…`), barisnya diambil dari baris Pengajuan; **banyak Realisasi per Pengajuan** |
| Uji baru di tengah jalan | Ditambahkan di mode realisasi | Baris **Tambahan** di sebuah Realisasi, **estimasi 0** |
| Uang Muka Perizinan | Mengacu estimasi | **Tidak berubah** |
| Biaya Perizinan (Pengeluaran) | Partner = customer, membayar DPP realisasi satu Pengajuan | **Tanpa partner**: membayar **dokumen Realisasi** sebagai tagihan biaya |
| Invoice Perizinan | Satu per Pengajuan, menagih seluruh realisasi | Menagih **satu atau lebih Realisasi** satu Pengajuan; **boleh beberapa Invoice per Pengajuan** |
| Sisa uang muka | Terbuka di AR item | **Tetap terbuka** — refund ditunda, dibahas sebagai proses tersendiri untuk semua uang muka (RZ12) |

Yang tidak berubah: Jenis Perizinan, Uang Muka Perizinan, Penerimaan dari
Customer, scope AR item (Z20), aturan internal rinci / eksternal satu baris
(Z1), aritmetika pajak (P113, P117–P119), akun Perizinan (Z22).

Analoginya (user): Pengajuan seperti **PO**, Realisasi seperti **Receipt Note
/ Delivery Note**, Invoice Perizinan seperti **Invoice** yang menagih dokumen
penerimaan dan memotong uang muka.

```text
Pengajuan Perizinan (PRZ/…) — customer, estimasi per uji, Open
  ├─► Uang Muka Perizinan (UMP/…) ── mengacu estimasi (tidak berubah)
  └─► Realisasi Perizinan (RLZ/…) ×n — uji yang sudah jadi + Tambahan (estimasi 0)
        posts nothing; customer dibaca dari Pengajuan, tanpa supplier
        ├─► Pengeluaran · Biaya Perizinan — tanpa partner
        │     Dr Biaya Perizinan / Cr Kas & Bank
        └─► Invoice Perizinan (INP/…) — satu/lebih Realisasi satu Pengajuan
              potong Uang Muka (sama seperti sekarang) → sisa tagihan atau sisa uang muka
Pengajuan → Ditutup (sendiri bila semua uji terealisasi & tertagih, atau Tutup manual)
```

## 2. Pengajuan Perizinan — hanya estimasi

**RZ1. Partner hanya customer** (user 16/12/2026). Pengajuan dan Realisasi
tidak pernah menyebut supplier atau pihak ketiga; customer ada untuk
keperluan Uang Muka dan Invoice. Header tetap Z3 (customer, alamat, Termin,
Kena PPN, Mode Harga, satu Jenis PPh, Produk yang Didaftarkan, …).

**RZ2. Baris = estimasi saja.** Jenis Perizinan (sekali per Pengajuan),
Uraian, Harga Estimasi > 0. Kolom `realized_price` dan `is_added` dihapus
dari baris; kolom `realization_*` / `realized_*` dan `cost_paid_amount`
dihapus dari header (pindah ke Realisasi).

**RZ3. Lifecycle** — Draft → *Ajukan* → Diajukan → *Setujui* → **Open** →
**Ditutup**; *Batalkan* (Draft; Open hanya bila tidak ada Uang Muka Perizinan
dan Realisasi hidup) dan *Tolak* final dengan alasan. Status `Realized` dan
`Done` dihapus dari `PermitRequestStatus`, `Closed` ditambahkan.


**RZ4. Ditutup** — **sendiri** begitu setiap baris estimasinya sudah
direalisasi oleh Realisasi Diterbitkan **dan** setiap Realisasi Diterbitkan
pada Pengajuan itu sudah ditagih oleh Invoice yang diposting (event
*Ditutup — seluruhnya terealisasi dan tertagih*); atau **Tutup** manual
(`PERMIT_REQUEST_CLOSE`, alasan) untuk uji yang batal dijalankan. Tutup
manual ditolak selama ada Realisasi atau Invoice Perizinan Draft. Pengajuan
Ditutup tidak menerima Uang Muka atau Realisasi baru. 

**RZ5.** Halaman Pengajuan menampilkan per baris **Estimasi · Realisasi
(nomor RLZ) · Selisih**, ditambah baris Tambahan dari Realisasinya (estimasi
0), dan tab *Dokumen Terkait*: Uang Muka, Realisasi, Invoice. Semua angka
realisasi disusun halaman dari modul Realisasi (§3.1).

## 3. Realisasi Perizinan — dokumen sendiri

**RZ6. Tabel** `sal_permit_realization(_line)` (modul Penjualan, satu modul
dengan Pengajuan sehingga foreign key ke Pengajuan boleh), menu **Penjualan ›
Perizinan › Realisasi Perizinan** (`/sales/permit-realization`), nomor
`RLZ/YYYY/MM/NNNN` / `RLZ-NP/…` mengikuti Kena PPN Pengajuan (P109).
Izin `PERMIT_REALIZATION_VIEW / _CREATE / _EDIT / _ISSUE / _CANCEL`, diberikan
migrasi ke pemegang `PERMIT_REQUEST_REALIZE` (yang lalu dihapus).

**RZ7. Header** — satu **Pengajuan Open** (dipilih sekali, terkunci; form
memuat ulang di `?pz=`), customer dan pengaturan pajak dibaca dari
Pengajuan (tidak disalin selain yang dibutuhkan untuk angka), Tanggal
Realisasi (tidak sebelum Pengajuan), Catatan. **Tanpa partner pihak ketiga**
(RZ1). Siapa yang dibayar ditulis di Catatan bila perlu.

**RZ8. Baris** — dua jenis:
- **Dari estimasi**: dipilih di dialog *Pilih dari Pengajuan* (Jenis,
  Uraian, Estimasi, sudah/belum direalisasi). **Satu baris Pengajuan hanya
  direalisasi oleh satu Realisasi hidup, utuh**. Harga Realisasi > 0, boleh lebih tinggi atau lebih rendah dari
  estimasi.
- **Tambahan** (user 16/12/2026): Jenis Perizinan yang **tidak ada** di baris
  Pengajuan, **estimasi 0**, Harga Realisasi > 0. Satu Jenis Perizinan hanya
  sekali per Pengajuan, baik sebagai baris estimasi maupun Tambahan: **tidak ada retest**, dan Tambahan hanya untuk uji baru (QRZ3, user 16/12/2026).

Baris menyimpan `request_line_id` (null untuk Tambahan), `permit_type_id`,
`description`, `estimate_price` (disalin; 0 untuk Tambahan),
`realized_price`.

**RZ9. Angka** — dalam Mode Harga Pengajuan, PPN sekali atas total Realisasi
(Z5): `amount`, `dpp_amount`, `dpp_other_amount`, `ppn_amount`,
`total_amount`. **DPP Realisasi adalah biaya yang dibayar** (Z9, ditagih at
cost). 

**RZ10. Lifecycle** — Draft → *Terbitkan* → **Diterbitkan**; *Batalkan*
dengan alasan dari Draft, atau dari Diterbitkan selama belum ada Invoice
Perizinan hidup atau pembayaran Biaya Perizinan diposting yang menyebutnya
(menggantikan *Ubah Realisasi*, Z8). **Tidak memposting apa pun** (user
16/12/2026): tidak ada jurnal, piutang atau hutang. Terbitkan memeriksa
ulang di bawah kunci Pengajuan (baris belum direalisasi Realisasi lain,
Pengajuan masih Open).

**RZ11. Yang dibayar** — Realisasi menyimpan **`cost_paid_amount`** (yang
dibayar pembayaran Biaya Perizinan diposting, ≤ DPP), seperti P132 yang
sekarang ada di Pengajuan. Ini tetap dalam pengecualian P214 (biaya
perizinan tidak memakai AP item karena tidak ada hutang).

## 4. Biaya Perizinan — tagihan biaya tanpa partner

**RZ13. Purpose `permit_cost` tanpa partner** (user 16/12/2026). Pengeluaran
*Biaya Perizinan* tidak memilih supplier atau customer: *Pilih Tagihan*
menampilkan semua **Realisasi Diterbitkan yang belum lunas biayanya**
(nomor, Pengajuan, customer sebagai info, DPP, sudah dibayar, sisa). Satu
pengeluaran boleh membayar beberapa Realisasi, sebagian boleh, tidak melebihi
sisa. Jurnal tetap **Dr Biaya Perizinan / Cr Kas & Bank**, tanpa pajak, tanpa
partner di baris jurnal, Kas & Bank Book Out, overdraw ditolak.

**RZ14. Skema** — `fin_cash_bank_tx.partner_id` menjadi **nullable**, dengan
CHECK: null hanya untuk purpose yang tidak punya partner. Katalog purpose:
`partnerCategory: "Customer" | "Supplier" | null`; form dan register
menampilkan *Tanpa partner*. Ini purpose pertama tanpa partner (P86 sudah
merencanakan purpose Lain-lain dengan partner opsional). Kind dokumen
`sal_permit_request` di `PaidDocKind` diganti `sal_permit_realization`.

## 5. Invoice Perizinan — menagih Realisasi

**RZ15. Satu atau lebih Realisasi Diterbitkan dari satu Pengajuan** per
Invoice; **setiap Realisasi ditagih paling banyak oleh satu Invoice hidup**;
**satu Pengajuan boleh punya beberapa Invoice** (aturan "satu Invoice per
Pengajuan" Z15 dihapus). Dipilih di dialog *Pilih Realisasi*. Tabel baru
`fin_ar_permit_invoice_realization` (invoice, `realization_id` lemah — modul
lain — nomor, DPP dan amount yang ditagih). 

**RZ16. Angka** — Invoice tetap header-only dengan satu baris Uraian (Z1),
pre-fill *Jasa pengurusan perizinan — `<Produk>` · realisasi RLZ/…, RLZ/…*.
DPP Invoice = **Σ DPP Realisasi yang ditagih** (supaya at cost tepat, RZ9),
lalu `computeInvoice` atas satu baris seperti sekarang: potong Uang Muka
Pengajuan (pre-fill terlama dulu, Draft mencadangkan), PPN penuh dikurangi
PPN uang muka (P113, P118), PPh atas DPP bersih (P119), posting dan AR item
seperti Z18. Uang Muka satu Pengajuan dapat dipakai bertahap oleh beberapa
Invoice. Catatan: pada Mode Include, total Invoice bisa berbeda Rp1 dari Σ
total Realisasi karena PPN dihitung sekali atas DPP gabungan (QRZ4).

**RZ17. Hasil** — sama seperti konsep sekarang:
- realisasi = uang muka → potong habis, tagihan langsung nol (AR item lahir
  dan langsung 0, P117);
- realisasi > uang muka → sisa tagihan menjadi piutang, ditagih lewat
  Penerimaan dari Customer;
- realisasi < uang muka → sisa ada di AR item Uang Muka, terbuka sampai
  proses refund dibangun (RZ12).

Posting Invoice tidak lagi membuat Pengajuan *Selesai*; ia memanggil
pemeriksaan RZ4 (tutup sendiri).

## 6. Refund — ditunda

> **Dibangun 29/12/2026** (P431): sisa Uang Muka Perizinan dikembalikan lewat
> Pengeluaran › *Pengembalian Dana Customer*.

**RZ12.** Refund sisa uang muka **tidak dibangun di plan ini** (user
16/12/2026): akan dianalisis sebagai satu proses refund untuk semua uang
muka (penjualan, perizinan, pembelian), termasuk koreksi faktur pajak uang
muka dan PPh yang sudah dipotong. Sampai saat itu sisa tetap terbuka di AR
item Uang Muka, terlihat di laporan Uang Muka Customer, dan Pengajuan tetap
bisa Ditutup dengan sisa itu.

## 7. Perubahan skema (satu migrasi, `permit_realization`)

| Tabel | Perubahan |
| --- | --- |
| `sal_permit_request` | drop `realization_no/_date/_note`, `realized_*`, `cost_paid_amount`; status tanpa `Realized` / `Done`, dengan `Closed`; `status_reason` dipakai untuk Tutup |
| `sal_permit_request_line` | drop `realized_price`, `is_added` |
| `sal_permit_realization` *(baru)* | `realization_no`, `realization_date`, `status` (Draft · Issued · Cancelled), `permit_request_id` FK, `note`, angka RZ9, `cost_paid_amount` (CHECK 0 ≤ ≤ `dpp_amount`), `status_reason`, authorship |
| `sal_permit_realization_line` *(baru)* | `realization_id`, `line_no`, `request_line_id` (FK, null = Tambahan), `permit_type_id`, `description`, `estimate_price`, `realized_price`; unik parsial satu baris Pengajuan per Realisasi hidup dicek di kode (status di header) |
| `fin_ar_permit_invoice` | `amount`/`dpp_amount` tetap; tidak ada lagi unik satu Invoice per Pengajuan |
| `fin_ar_permit_invoice_realization` *(baru)* | `invoice_id`, `realization_id` (lemah), `realization_no`, `dpp_amount`, `amount` |
| `fin_cash_bank_tx` | `partner_id` nullable + CHECK per purpose |
| `sys_doc_type`, izin | *Realisasi Perizinan*; `PERMIT_REALIZATION_*`, `PERMIT_REQUEST_CLOSE`; `PERMIT_REQUEST_REALIZE` dihapus |

`DBML/erp.dbml.md` diperbarui di commit yang sama; `npm run db:map` dijalankan.

**Data yang ada** (QRZ6, disetujui): dokumen Perizinan development di-reset
(Pengajuan, Realisasi, Uang Muka, Invoice, Biaya Perizinan beserta jurnal,
AR item dan faktur); migrasi menolak database yang masih memegangnya.
Reset Neon dijalankan dari mesin user (cloud session tidak menjangkau Neon, C33).

## 8. Langkah build (masing-masing di-commit dan diverifikasi)

0. **Persiapan data** — sesuai jawaban QRZ6 (reset dengan script, atau
   konversi dalam migrasi).
1. **Skema** — migrasi §7, DBML, seed (tipe dokumen di akhir daftar), izin.

   *Langkah 0–1 dibangun 17/12/2026.* Lokal dan Neon tidak memuat dokumen
   Perizinan, jadi tidak perlu script reset; migrasi
   `20261225090000_permit_realization` **menolak** database yang masih
   memuatnya. Migrasi itu **hanya menambah**: tabel Realisasi dan
   `fin_ar_permit_invoice_realization`, status `Closed`, `partner_id`
   nullable dengan CHECK `partner_id IS NOT NULL OR purpose = permit_cost`,
   izin `PERMIT_REQUEST_CLOSE` dan `PERMIT_REALIZATION_*` (diberikan ke
   pemegang `PERMIT_REQUEST_CANCEL` / `_VIEW` / `_REALIZE`). **Menyimpang dari
   "satu migrasi" §7**, supaya build tetap hijau: kolom `realization_*` /
   `realized_*`, status Realized / Done dan izin `PERMIT_REQUEST_REALIZE`
   dibuang di langkah 2; `cost_paid_amount` Pengajuan di langkah 4.
2. **Pengajuan** — buang mode realisasi dan halaman `/realization`, status
   Open → Ditutup, Tutup manual, tutup sendiri (RZ4), halaman RZ5.

   *Langkah 2 dibangun 17/12/2026* (migrasi `permit_request_estimate_only`):
   kolom `realization_*` / `realized_*`, `realized_price`, `is_added`, status
   Realized / Done dan izin `PERMIT_REQUEST_REALIZE` dibuang; Pengajuan Open →
   **Tutup** manual dengan alasan, ditolak selama ada Invoice Perizinan Draft
   (Realisasi Draft ikut di langkah 3). **Ditunda ke langkahnya:** tutup sendiri
   (RZ4) ke langkah 5, karena butuh Realisasi dan Invoice-nya; halaman RZ5
   (Estimasi · Realisasi · Selisih) ke langkah 3, karena butuh modul Realisasi.
   **Selama langkah 2–5 belum lengkap**, Biaya Perizinan dan Invoice Perizinan
   tidak punya yang dibayar atau ditagih (ditandai `shortcut:` di kode), dan tes
   Biaya / Invoice di `permit-flow.test.ts` dihapus untuk ditulis ulang di
   langkah 6. Cek `db:reconcile` "satu Invoice per Pengajuan, Selesai saat
   diposting" dibuang (P397 membolehkan beberapa Invoice).
3. **Realisasi Perizinan** — modul `permit-realization.ts` + workflow,
   actions, form (header, *Pilih dari Pengajuan*, *Tambah Tambahan*),
   register (`DocumentRegister`, ubin *Pengajuan Open Belum Direalisasi*),
   Terbitkan / Batalkan.

   *Langkah 3 dibangun 17/12/2026.* `permit-realization.ts` (pemilik
   `sal_permit_realization(_line)`, membaca Pengajuan lewat
   `permitRealizationSources`) dan workflow-nya; menu **Penjualan › Perizinan ›
   Realisasi Perizinan** (`/sales/permit-realization`). Pengajuan dipilih sekali
   (`?pz=`); baris dari *Pilih dari Pengajuan* atau *Tambahan*; satu baris
   Pengajuan hanya dipegang satu Realisasi hidup (Draft ikut memegang), satu
   Jenis sekali per Pengajuan; nomor `RLZ/` / `RLZ-NP/`; Terbitkan memeriksa ulang
   di bawah kunci Pengajuan. Halaman Pengajuan menampilkan Realisasi · No.
   Realisasi · Selisih per baris dan baris Tambahan, dari Realisasi yang
   **diterbitkan** saja (RZ5); *Dokumen Terkait* memuat Realisasi. Pengajuan
   menolak Batalkan selama ada Realisasi hidup dan Tutup selama ada Realisasi
   Draft. Ubin register menghitung Pengajuan Open yang barisnya belum
   direalisasi Realisasi Diterbitkan. **Belum:** penjaga Batalkan Realisasi
   Diterbitkan terhadap Invoice / Biaya Perizinan (langkah 4–5, modul itu belum
   mengenal Realisasi).
4. **Biaya Perizinan tanpa partner** — `partner_id` nullable di modul kas &
   bank, katalog purpose, form dan register Pengeluaran, *Pilih Tagihan*
   membaca Realisasi, `cost_paid_amount` di Realisasi.

   *Langkah 4 dibangun 17/12/2026* (migrasi `permit_cost_on_realization`):
   purpose `permit_cost` tanpa partner (`partnerCategory: null`, partner yang
   dikirim form diabaikan), membayar `sal_permit_realization` Diterbitkan
   sebesar DPP-nya, boleh bertahap; `cost_paid_amount` di Realisasi dengan
   CHECK 0 ≤ dibayar ≤ DPP, kolom Pengajuan dibuang. Jurnal Dr Biaya Perizinan /
   Cr Kas & Bank tanpa partner. Form Pengeluaran menampilkan *Tanpa partner*,
   kartu tagihan terbuka menulis *Tanpa partner*. Batalkan Realisasi Diterbitkan
   ditolak setelah Biaya Perizinan diposting membayarnya. `db:reconcile`: dibayar
   = baris Biaya diposting, dan hanya Biaya Perizinan yang tanpa partner.
5. **Invoice Perizinan** — *Pilih Realisasi*, beberapa Invoice per
   Pengajuan, Uang Muka bertahap, pemicu tutup Pengajuan, ubin *Realisasi
   Belum Ditagih*.

   *Langkah 5 dibangun 17/12/2026* (tanpa migrasi; tabel
   `fin_ar_permit_invoice_realization` dari langkah 1): Invoice Perizinan
   menagih satu atau lebih Realisasi **Diterbitkan** dari satu Pengajuan
   **Open**, dipilih di dialog *Pilih Realisasi* (Pengajuan baru mengambil
   semua yang belum ditagih); satu Realisasi hanya di satu invoice hidup,
   tanggal invoice tidak sebelum realisasi terakhir. DPP = Σ DPP Realisasi,
   dihitung `computeInvoice` mode Exclude atas satu baris (RZ16), mode harga
   tetap dicatat dari Pengajuan. Uraian terisi *… · realisasi RLZ/…, RLZ/…*.
   Beberapa invoice per Pengajuan, Uang Muka dipakai bertahap. Saat Posting,
   bila semua baris estimasi sudah direalisasi Realisasi Diterbitkan dan
   setiap Realisasi Diterbitkan ditagih invoice Diposting, Pengajuan **Ditutup
   sendiri** (event *fulfil*, RZ4). Batalkan Realisasi ditolak selama invoice
   hidup menagihnya. Halaman Pengajuan mendaftar semua invoicenya; register
   Invoice Perizinan punya ubin *Realisasi Belum Ditagih*. `db:reconcile`:
   satu Realisasi paling banyak satu invoice hidup, dari Pengajuannya, hanya
   selama Diterbitkan; DPP invoice diposting = Σ DPP Realisasi yang ditagih.
6. **Laporan, cek, tes, dokumen** — `db:reconcile` (lihat §9),
   `tests/permit-flow.test.ts` ditulis ulang untuk empat skenario (sama,
   lebih tinggi + Tambahan, lebih rendah dengan sisa uang muka, dua
   Realisasi dua Invoice), `Perizinan-Concept.md` diberi catatan "diubah
   oleh plan ini", `Claude-ERP.md` §1.5 / §3.2 / §10.2 aturan 11.

   *Langkah 6 dibangun 17/12/2026*: `db:reconcile` 141 cek — baris
   Pengajuan direalisasi paling banyak satu Realisasi hidup dengan Jenis yang
   sama, Jenis Perizinan sekali per Pengajuan (estimasi + Tambahan hidup),
   jumlah Realisasi = Σ barisnya dan total = DPP + PPN, Pengajuan Ditutup tanpa
   alasan tepat ketika semua baris terealisasi dan semua Realisasi tertagih
   (dan tidak ada yang Open padahal sudah memenuhi); tiap cek dibuktikan
   menangkap data yang dirusak dalam transaksi yang di-rollback.
   `tests/permit-flow.test.ts` menjalankan empat skenario. `Perizinan-Concept.md`
   §5, §6, §8, §9 diberi catatan. **Plan selesai dibangun.**

### 8a. Catatan penyesuaian ke `main` (16/12/2026)

Plan ditulis di branch `claude/jolly-brahmagupta-p723dc` sebelum P393–P396
masuk `main`. Diperiksa ulang terhadap `main`:

- **Nomor keputusan P397**, bukan P396 (P396 = Tagihan Lain-lain).
- **Tagihan Lain-lain (P396) memakai `computePermitTotals`** (`charge-shape.ts`):
  fungsi itu **tidak diubah**; Realisasi memakainya apa adanya (RZ9).
- **Langkah 4** juga menyentuh `cash-bank-overview.ts` (urutan `PaidDocKind`
  di kartu *Tagihan Menunggu Dibayar*, P389): `sal_permit_request` diganti
  `sal_permit_realization`, partner ditampilkan *Tanpa partner*.
- **Langkah 4**: CHECK `partner_id` null hanya untuk `permit_cost` tidak
  boleh mengganggu `fin_ap_charge` / `fin_ar_charge`, yang tetap ber-partner.
- **Langkah 3 dan 5**: ubin kerja (P394, P395) hanya menghitung dokumen
  pasti — *Pengajuan Open Belum Direalisasi* dan *Realisasi Belum Ditagih*
  membaca Pengajuan Open dan Realisasi Diterbitkan, bukan Draft.
- Pengeluaran *Biaya Perizinan* sudah satu kolom *Dibayar* (P302), tidak
  berubah.

## 9. Cek `db:reconcile`

- Baris Pengajuan direalisasi paling banyak oleh satu Realisasi hidup; Jenis
  Perizinan sekali per Pengajuan (estimasi + Tambahan).
- Angka header Realisasi = Σ barisnya (PPN sekali atas total).
- `cost_paid_amount` Realisasi = Σ baris pembayaran Biaya Perizinan
  diposting, ≤ DPP; pembayaran tanpa partner hanya untuk `permit_cost`.
- Setiap Realisasi ditagih paling banyak oleh satu Invoice hidup; DPP
  Invoice = Σ DPP Realisasi yang ditagihnya.
- Pengajuan Ditutup sendiri ⇔ semua baris terealisasi dan semua Realisasi
  tertagih (kecuali Tutup manual dengan alasan); tidak ada Pengajuan Open
  yang sudah memenuhi syarat itu.
- Cek yang sudah ada (Uang Muka Perizinan, Invoice Perizinan vs AR item)
  tetap.

## 10. Pertanyaan terbuka

| # | Pertanyaan | Usulan |
| --- | --- | --- |
| QRZ1 | Persetujuan Ajukan → Setujui tetap; tutup sendiri + Tutup manual (RZ3, RZ4) | **disetujui** |
| QRZ2 | Satu baris estimasi direalisasi sekali, utuh (RZ8) | **disetujui** |
| QRZ3 | Uji yang diulang (retest) — boleh Jenis Perizinan yang sama dua kali? | **dijawab: tidak ada retest; Tambahan hanya untuk uji baru** |
| QRZ4 | Realisasi diisi dalam Mode Harga Pengajuan dan DPP-nya = biaya; Invoice DPP = Σ DPP Realisasi (RZ9, RZ16) | **disetujui** |
| QRZ5 | Invoice boleh mengambil beberapa Realisasi, beberapa Invoice per Pengajuan (RZ15) | **disetujui** |
| QRZ6 | Data Perizinan yang ada: reset atau konversi | **disetujui: reset** |
