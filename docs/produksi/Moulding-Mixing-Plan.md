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
   - **1 Job Order = 1 orang = 1 output.**
   - *Posting* mengambil input. Job Order lalu berstatus **Sedang Dikerjakan**.
   - *Selesai* menandai pekerjaan beres dan meneruskan barangnya.

Hasil Mixing **menunggu di tempatnya** sampai dibuat Job Order. Bisa besok, bisa minggu depan. Karena ada waktu tunggu itu, Mixing dan Job Order tetap dua proses:

- Tempat barang menunggu adalah langkah proses di Unit (P367).
- Barang yang belum dimixing dan hasil Mixing yang menunggu Job Order harus ada di dua tempat yang berbeda.
- Kalau digabung jadi satu proses, Job Order bisa mengambil barang yang belum dimixing.

## 2. Keputusan user (08/12/2026)

| # | Keputusan |
|---|---|
| MX1 | **UML hanya Mixing dan Job Order. Tidak ada Assign.** Job Order mengambil peran Assign: di Job Order ada orang yang mengerjakan |
| MX2 | **1 Job Order = 1 orang**, dan satu dokumen menghasilkan satu barang target |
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

**Dokumen tetap `prd_job_order`, dengan isi baru: satu dokumen satu target.**
- Header membawa:
  - `target_item_id`
  - `employee_id` (wajib, satu orang, MX2)
  - `status`: `Running` · `Finished`
  - `finished_at`, `finished_by`
  - No. Stok baru, `job_id`, `job_order_no` (`JO_<no job>`) dan `to_bucket_id`
- `prd_job_order_line` tidak dipakai lagi. Inputnya `prd_job_order_input` yang langsung menunjuk header.
- Nomor dokumen tetap `JOD_<unit>_<ddmmyy>_<NNNNN>`.

**Form.**
- Header: Tanggal · Unit · Partai · **Karyawan** · **Target** · Catatan.
- Tab **Input**: hasil Mixing di proses Job Order, diambil lewat baris input. Boleh sebagian (MX5) dan boleh dari beberapa Mixing di partai yang sama (MX6).
- Tidak ada Draft, sama seperti Cabut Mulai: *Posting* langsung.
- Setelah Posting muncul dialog *Buat Lagi* / *Selesai*.

**Posting** (satu transaksi, periode ditahan):
1. Mengambil setiap input (`consumeBucket`).
2. Melahirkan No. Stok baru `<input bergram terbesar>-<n>` dan No. Job baru.
3. Nilai dan gram output = jumlah inputnya.
4. **Barang tetap di proses Job Order, tahap Sedang Dikerjakan**, dengan status `Running`.
   - `produceIntoBucket` perlu bisa menaruh barang **di** langkahnya sendiri, bukan di langkah sesudahnya.
5. Biaya Unit tidak ada, karena Job Order bukan proses pertama (P370).
6. Journal hanya bila akun WIP input dan target berbeda (P283).

**Selesai** (`PRODUCTION_JOB_ORDER_FINISH`, baru; diberikan ke pemegang `PRODUCTION_JOB_ORDER_POST`):
- Memindahkan bucket output dari Sedang Dikerjakan ke QC Check (UML ber-QC) atau Stand By.
- Gram dan nilai tidak berubah (MX3), jadi tidak ada journal dan tidak ada biaya.
- Memakai perpindahan yang sama dengan Selesai Cabut (`moveWork` tanpa biaya).
- Beberapa Job Order boleh diselesaikan sekaligus dari Workspace (*Selesaikan (n)*).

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
| Proses Job Order | Yang sedang dikerjakan: No. Job, karyawan, sejak | Dicentang, lalu *Selesaikan (n)* |
| QC Check / Stand By | — | Seperti sekarang |

- Barang Running dibedakan dari barang yang menunggu karena ada Job Order `Running` yang menunjuk bucket-nya. Pola ini sama dengan baris Cabut yang terbuka (`runningByBuckets`).

**Laporan.**
- Saldo Produksi dan Kartu Produksi membaca lokasi *Proses Mixing* / *Proses Job Order* dari langkahnya.
- Telusur memakai `prd_tracking_link`. Tidak ada perubahan.

## 6. Langkah pembangunan

| # | Langkah | Selesai |
|---|---|---|
| 1 | Migrasi `moulding_mixing`: nilai enum `Mixing`; tabel Mixing; Job Order satu target (header membawa target, karyawan, status, No. Stok, Job, bucket; input menunjuk header; `prd_job_order_line` dihapus). Migrasi menolak database yang masih punya Job Order; data produksi direset dulu. Izin, jenis dokumen, DBML (Bagian C) | — |
| 2 | Buku produksi: `produceIntoBucket` bisa menaruh barang di langkahnya sendiri; perpindahan Selesai tanpa biaya | — |
| 3 | `production-mixing.ts`: simpan, posting, batalkan, baca. Kolam satu dokumen, tautan semua-ke-semua, `ProductionPosted`. Test: nilai, BJL semua, gram melebihi input, sebagian, beda partai ditolak | — |
| 4 | Job Order: posting ke Running, Selesai, karyawan wajib, satu target. Test: sebagian, lintas Mixing satu partai, beda partai ditolak, Selesai tanpa journal | — |
| 5 | Layar: form dan register Mixing, form Job Order baru, Workspace UML (tab, *Selesaikan*), master Unit menampilkan Mixing | — |
| 6 | Seed UML, `db:reconcile` (Mixing: masuk = keluar + scrap; Job Order Running = bucket di Sedang Dikerjakan; cek nilai produksi memasukkan scrap Mixing), skrip penjelasan, `Produksi Walet (Real).md` | — |

## 7. Masih terbuka

- **QM1 Nama.** "Mixing" adalah nama sementara dari user. Nama tetap dipakai saat dibangun bila tidak ada nama lain.
- **QM2 Batal Job Order.** Ditunda (MX4). Bila nanti dibutuhkan, batal mengembalikan inputnya, seperti P367 sebelum Batal Mulai dihapus.
- **QM3 Karyawan di Mixing.** Direncanakan opsional, boleh lebih dari satu, seperti Grading. Bila tidak dibutuhkan, tabnya dihapus.

## 8. Yang diubah

- **W138 / P283:** Job Order tidak lagi langsung selesai dan tidak lagi banyak baris per dokumen.
- **W69:** Job Order lahir di dokumen Job Order sendiri, bukan di Push.
- **Bentuk UML di §5 `Produksi Walet (Real).md`:** UML menjadi Mixing → Job Order + QC, tanpa Grading dan Assign.
