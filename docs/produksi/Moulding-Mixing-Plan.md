# Rencana Moulding: Mixing dan Job Order

> **Status:** disepakati user 08/12/2026 (P374, W163). **Belum dibangun.**
> Tandai setiap langkah di §6 saat selesai.

## 1. Konsep

Moulding (UML) terdiri dari **dua kejadian, dua proses di satu Unit**:

```
Persiapan ─Mulai Proses─► Mixing ─► (menunggu) ─► Job Order ─Selesai─► QC Check / Stand By
```

1. **Mixing** (proses baru, bukan Grading). Barang satu partai dicampur. Hasilnya beberapa jenis barang baru.
   - Dokumennya punya tab **Input** (barang yang dikerjakan) dan tab **Output** (hasilnya).
   - **Input dan output tidak dihubungkan baris per baris**, karena di lapangan barangnya memang tercampur.
2. **Job Order**: beberapa hasil Mixing dibentuk menjadi **satu** barang target.
   - **Satu dokumen boleh banyak output**, seperti No. Grading. **1 baris = 1 output = 1 orang**, dan input baris itu dipilih di modal.
   - *Posting* mengambil input setiap baris. Tiap baris lalu berstatus **Sedang Dikerjakan**.
   - **Tiap baris selesai sendiri-sendiri.** *Selesai* menandai pekerjaan baris itu beres dan meneruskan barangnya.
   - Dokumennya hanya pengendali (controlling).

Hasil Mixing **menunggu di tempatnya** sampai dibuat Job Order. Bisa besok, bisa minggu depan. Karena ada waktu tunggu itu, Mixing dan Job Order tetap dua proses:

- Tempat barang menunggu adalah langkah proses di Unit (P367).
- Barang yang belum dimixing dan hasil Mixing yang menunggu Job Order harus ada di dua tempat yang berbeda.
- Kalau digabung jadi satu proses, Job Order bisa mengambil barang yang belum dimixing.

## 2. Keputusan user (08/12/2026)

| # | Keputusan |
|---|---|
| MX1 | **UML hanya Mixing dan Job Order. Tidak ada Assign.** Job Order mengambil peran Assign: di Job Order ada orang yang mengerjakan |
| MX2 | **Satu dokumen Job Order boleh banyak output**, seperti No. Grading. **1 baris = 1 output**, inputnya dipilih di modal. Setiap output dikerjakan dan **diselesaikan sendiri-sendiri**; dokumen hanya pengendali. 1 Job Order = 1 orang, jadi karyawan diisi per baris |
| MX3 | **Selesai Job Order tidak mengubah apa pun**: gram, nilai dan No. Stok tetap. Konsepnya sama dengan Assign |
| MX4 | **Job Order belum bisa dibatalkan**, baik sebelum maupun sesudah Selesai |
| MX5 | **Hasil Mixing boleh diambil sebagian** oleh Job Order, sama seperti mengirim sebagian barang antar Unit |
| MX6 | **Partai ada di header Mixing dan Job Order.** Satu dokumen satu partai. Job Order boleh mengambil hasil beberapa Mixing selama partainya sama |
| MX7 | **Mixing adalah proses baru, berbeda dari Grading.** Proses UML menjadi Mixing → Job Order |
| MX8 | **Perlakuan BJL sama di semua tempat** (W32, P370): nilainya 0 tapi gramnya ikut dihitung. Bila semua output BJL, nilainya masuk Beban Pemusnahan Produksi |

## 3. Mixing

**Dokumen.**
- Tabel: `prd_mixing`, `prd_mixing_input`, `prd_mixing_output`.
- Nomor: `MIX_<unit>_<ddmmyy>_<NNNNN>`.
- Menu: Produksi › Dokumen › **Mixing**.
- Izin: `PRODUCTION_MIXING_VIEW / _CREATE / _EDIT / _POST / _CANCEL`.
- Bentuk form mengikuti template produksi (P368):
  - Header: Tanggal · Unit · Partai · Catatan.
  - Tab: **Input**, **Output**, **Bahan Penolong**, **Karyawan** (opsional, seperti Grading).
  - Di bawah tab: kartu Ringkasan Gram.
- Siklus: Draft → *Posting* → Diposting. *Batalkan* hanya untuk Draft. Ada *Simpan* dan *Posting* dari form (P286), seperti No. Grading.

**Input.**
- Barang di proses Mixing Unit itu, yaitu barang yang sudah masuk lewat Mulai Proses.
- Diambil lewat baris input (P285):
  - Job diambil utuh.
  - No. Stok tanpa Job boleh sebagian (W96).
- Semua input harus satu partai.

**Output.**
- Diisi seperti timbangan: Jenis tetap terpilih, isi gram, Enter.
- Tiap output menjadi No. Stok baru `<No. Stok input bergram terbesar>-<n>` (aturan penomoran Job Order, T7).
- Output **tanpa No. Job**: No. Job input lepas di Mixing (P240).
- Partai tetap.

**Nilai.** Seluruh dokumen adalah **satu kolam** (`shareModal`, P370):
- Isi kolam: nilai input + rate Unit + bahan penolong.
- Kolam dibagi ke output non-BJL menurut gram.
- BJL bernilai 0.
- Bila semua output BJL, nilainya masuk Beban Pemusnahan Produksi.

**Gram.** Gram output (BJL ikut dihitung) tidak boleh melebihi gram input. Aturan ini dicek saat Posting (P307).

**Biaya Unit.** Mixing adalah proses pertama UML, jadi rate UML dibebankan di sini atas gram input (P370).
- Barang Balik QC yang masuk Mixing lagi membayar lagi (rework).

**Silsilah.** Setiap output ditautkan ke **setiap** input dokumen (`linkTracking`). Jumlah yang ditautkan dibagi menurut gram output, supaya Telusur maju dan mundur tetap jalan.

**Ke mana hasilnya.** Output masuk ke proses berikutnya, Job Order (`produceIntoBucket`, `afterStepId` = Mixing). Di sana barang menunggu.

**Ke ERP.** Saat Posting dikirim `ProductionPosted`: perpindahan nilai per item, biaya Unit, scrap (P318). Journal dibuat oleh ERP.

## 4. Job Order (diubah)

**Dokumen tetap `prd_job_order` dengan barisnya, seperti sekarang (P283): banyak baris, 1 baris = 1 output.** Bentuk ini sama dengan No. Grading. Yang baru:
- **Baris** `prd_job_order_line` mendapat:
  - `employee_id` (wajib, 1 orang per baris, MX2)
  - `status`: `Running` · `Finished`
  - `finished_at`, `finished_by`

  Baris tetap membawa target, No. Stok baru, `job_id`, `job_order_no` (`JO_<no job>`) dan `to_bucket_id`. Inputnya tetap `prd_job_order_input` per baris.
- **Header** mendapat `status` yang hanya **diturunkan dari barisnya**: `Running` selama masih ada baris yang terbuka, `Finished` bila semua baris selesai. Pola ini sama dengan `settleStatus` di Cabut. Dokumen tidak punya langkah sendiri: ia hanya pengendali.
- Nomor dokumen tetap `JOD_<unit>_<ddmmyy>_<NNNNN>`.

**Form** (template P368, sama dengan No. Grading):
- Header: Tanggal · Unit · Partai · Catatan.
- Tab **Job Order** berisi daftar output. Satu baris = Target · Karyawan · gram · No. Stok input.
  - *Tambah Output* atau klik baris membuka **modal** untuk memilih input baris itu dari hasil Mixing di proses Job Order.
  - Input diambil lewat baris input (P285). Boleh sebagian (MX5) dan boleh dari beberapa Mixing di partai yang sama (MX6).
  - Di modal juga dipilih Target dan Karyawan.
- Satu input bucket boleh dipakai beberapa baris selama jumlahnya tidak melebihi saldo.
- Tidak ada Draft, sama seperti Cabut Mulai: *Posting* langsung.
- Setelah Posting muncul dialog *Buat Lagi* / *Selesai*.

**Posting** (satu transaksi, periode ditahan). Untuk setiap baris:
1. Mengambil inputnya (`consumeBucket`).
2. Melahirkan No. Stok baru `<input bergram terbesar>-<n>` dan No. Job baru.
3. Nilai dan gram output = jumlah input baris itu.
4. **Barang tetap di proses Job Order, tahap Sedang Dikerjakan**, dan baris berstatus `Running`.
   - `produceIntoBucket` perlu bisa menaruh barang **di** langkahnya sendiri, bukan di langkah sesudahnya.
5. Biaya Unit tidak ada, karena Job Order bukan proses pertama (P370).
6. Journal hanya bila akun WIP input dan target berbeda (P283).

**Selesai per baris** (`PRODUCTION_JOB_ORDER_FINISH`, baru; diberikan ke pemegang `PRODUCTION_JOB_ORDER_POST`):
- Memindahkan bucket output satu baris dari Sedang Dikerjakan ke QC Check (UML ber-QC) atau Stand By.
- Baris lain di dokumen yang sama tidak terpengaruh. Tidak ada aturan "selesai bersama" seperti Cabut Team.
- Gram dan nilai tidak berubah (MX3), jadi tidak ada journal dan tidak ada biaya.
- Memakai perpindahan yang sama dengan Selesai Cabut (`moveWork` tanpa biaya).
- Dari Workspace, beberapa baris (dari satu atau beberapa dokumen) boleh dicentang dan diselesaikan sekaligus (*Selesaikan (n)*). Dari halaman dokumen, setiap baris yang masih terbuka punya *Selesai*.
- Setelah tiap Selesai, status header dihitung ulang.

**Tidak ada Batal** (MX4). Barang yang salah dikembalikan lewat QC Balik.

## 5. Workspace dan master

**Proses Unit.** `PrdStepProcess` mendapat nilai **`Mixing`** (label *Mixing*). Aturan Unit (`unitStepRuleErrors`) tidak bertambah: Mixing bebas diletakkan seperti Grading.

**Seed.**
- `db:seed-production` menulis **UML = Mixing → Job Order, + QC**.
- Langkah Grading dan Assign UML dihapus.
- Langkah yang sudah pernah dilewati barang tidak bisa dihapus (`unitStepHasHistory`). Karena itu data produksi pengembangan direset dulu (`db:reset-production`, lokal dan Neon), lalu seed dijalankan lagi.

**Workspace UML.**
| Langkah | Isi | Aksi |
|---|---|---|
| Persiapan | — | *Mulai Proses* ke Mixing |
| Proses Mixing | Barang yang belum dimixing | *Buat Mixing*. Klik baris membuka Mixing dengan baris itu |
| Proses Job Order | Hasil Mixing yang menunggu (No. Stok tanpa Job) | *Buat Job Order* |
| Proses Job Order | Yang sedang dikerjakan, satu baris per output: No. Job, `JO_…`, karyawan, sejak | Dicentang per baris, lalu *Selesaikan (n)* |
| QC Check / Stand By | — | Seperti sekarang |

- Barang Running dibedakan dari barang yang menunggu karena ada baris Job Order `Running` yang menunjuk bucket-nya. Pola ini sama dengan baris Cabut yang terbuka (`runningByBuckets`).

**Laporan.**
- Saldo Produksi dan Kartu Produksi membaca lokasi *Proses Mixing* / *Proses Job Order* dari langkahnya.
- Telusur memakai `prd_tracking_link`. Tidak ada perubahan.

## 6. Langkah pembangunan

| # | Langkah | Selesai |
|---|---|---|
| 1 | Migrasi `moulding_mixing`: nilai enum `Mixing`; tabel Mixing; status Job Order di header (diturunkan) dan di baris, beserta `employee_id`, `finished_at` dan `finished_by` di baris. Migrasi menolak database yang masih punya Job Order; data produksi direset dulu. Izin, jenis dokumen, DBML (Bagian C) | — |
| 2 | Buku produksi: `produceIntoBucket` bisa menaruh barang di langkahnya sendiri; perpindahan Selesai tanpa biaya | — |
| 3 | `production-mixing.ts`: simpan, posting, batalkan, baca. Kolam satu dokumen, tautan semua-ke-semua, `ProductionPosted`. Test: nilai, BJL semua, gram melebihi input, sebagian, beda partai ditolak | — |
| 4 | Job Order: posting setiap baris ke Running, Selesai per baris, karyawan wajib per baris, status header diturunkan. Test: sebagian, satu input dipakai dua baris, lintas Mixing satu partai, beda partai ditolak, Selesai satu baris tidak menyentuh baris lain, Selesai tanpa journal | — |
| 5 | Layar: form dan register Mixing; form Job Order dengan modal input per baris; halaman Job Order dengan *Selesai* per baris; Workspace UML (tab, *Selesaikan*); master Unit menampilkan Mixing | — |
| 6 | Seed UML, `db:reconcile` (Mixing: masuk = keluar + scrap; Job Order Running = bucket di Sedang Dikerjakan; cek nilai produksi memasukkan scrap Mixing), skrip penjelasan, `Produksi Walet (Real).md` | — |

## 7. Masih terbuka

- **QM1 Nama.** "Mixing" adalah nama sementara dari user. Nama tetap dipakai saat dibangun bila tidak ada nama lain.
- **QM2 Batal Job Order.** Ditunda (MX4). Bila nanti dibutuhkan, batal mengembalikan inputnya, seperti P367 sebelum Batal Mulai dihapus.
- **QM3 Karyawan di Mixing.** Direncanakan opsional, boleh lebih dari satu, seperti Grading. Bila tidak dibutuhkan, tabnya dihapus.

## 8. Yang diubah

- **W138 / P283:** Job Order tidak lagi langsung selesai. Tiap barisnya berjalan lalu diselesaikan sendiri, dan tiap baris punya satu karyawan. Dokumen tetap boleh banyak baris.
- **W69:** Job Order lahir di dokumen Job Order sendiri, bukan di Push.
- **Bentuk UML di §5 `Produksi Walet (Real).md`:** UML menjadi Mixing → Job Order + QC, tanpa Grading dan Assign.
