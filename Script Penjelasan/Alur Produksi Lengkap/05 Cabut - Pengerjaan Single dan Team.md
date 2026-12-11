# Alur Produksi 05 — Cabut: pengerjaan Single dan Team

Proses *Pengerjaan* (kode `Work`) yang memakan waktu: barang **dikerjakan orang** selama
sekian jam, lalu diselesaikan. Layar menyebutnya **Cabut** (UCL Cleaning). Nomor `CBT_`.
Tabelnya `prd_cleaning` (nama sistem sejak P372; layar, rute `/production/work` dan
izin `PRODUCTION_WORK_*` tidak berubah).

| Bagian | File / fungsi |
| --- | --- |
| Dokumen | `production-work.ts` → `check`, `startWork` (Mulai), `closeWork` (Selesai) |
| Pembagian nilai | `production-execution.ts` → `sharePassThrough` |
| Buku | `production-ledger.ts` → `chargeUnit`, `moveWork` |
| Izin | `PRODUCTION_WORK_VIEW`, `_START`, `_FINISH` |
| Nomor | `CBT_<unit>_<ddmmyy>_<NNNNN>` |

---

## 1. Konsep

- **Pola Kerja**: tidak ada Draft dan tidak ada Batal. *Mulai* → **Sedang Dikerjakan** →
  *Selesai* per baris. Status dokumen mengikuti baris-barisnya (berjalan sampai semua baris
  selesai).
- **Cabut harus proses pertama Unit** (aturan form Unit); jadi ia yang membebankan tarif.
- **Barang masuk lewat Mulai Proses** (file 03). **Mulai Cabut tidak memindah barang**: ia
  hanya mencatat **siapa mengerjakan Job apa**; barang sudah ada di proses Cabut.
- **Dua tipe**, dipilih di header, tetap sejak Mulai:

| Tipe | Karyawan | Selesai |
| --- | --- | --- |
| **Single** | **satu karyawan per Job** (satu Job hanya satu karyawan), biasanya satu Job per dokumen tetapi tidak dibatasi | per baris, sendiri-sendiri |
| **Team** | **beberapa karyawan** di header, mengerjakan beberapa Job | **bersama**: semua Job terbuka dokumen itu harus dipilih sekaligus |

- **Qty tidak berubah.** No. Stok, Job, dan partai tetap sama; hanya nilainya naik oleh
  tarif Unit.
- Satu dokumen satu partai; Job selalu utuh.

---

## 2. Aturan

**Mulai** (`startWork`):

| Aturan | Pesan |
| --- | --- |
| Unit punya proses Cabut dan itu proses **pertamanya** | *…Cabut harus proses pertama Unit.* |
| Barang ada di proses Cabut unit ini | *Barang ini tidak di proses Cabut unit ini. Mulai Proses dulu.* |
| Belum dipegang Cabut lain | *…sudah Sedang Dikerjakan.* |
| Satu Job satu karyawan | *No. Job … dikerjakan satu karyawan.* |
| Single: karyawan aktif per baris; Team: karyawan tim dipilih dan aktif | *Pilih karyawan.* / *Pilih karyawan tim.* |
| **Job utuh** | *No. Job … dikerjakan utuh: … belum ikut.* |
| Satu partai | *Satu dokumen hanya untuk satu partai.* |

**Selesai** (`closeWork`):

| Aturan | Pesan |
| --- | --- |
| Baris masih Sedang Dikerjakan | *Sebagian Job tidak lagi Sedang Dikerjakan.* |
| Tanggal tidak sebelum Mulai | *Tanggal tidak boleh sebelum Mulai …* |
| **Team selesai bersama** | *… adalah Cabut Team: semua Job-nya selesai bersama. Pilih semuanya.* |
| **Bucket tidak bertambah sejak Mulai** | *… berubah sejak … dimulai. Muat ulang.* |
| Unit milik pengguna | *Unit ini bukan Unit Anda.* |

---

## 3. Yang terjadi

### Mulai (tanpa nilai bergerak)

Buat `prd_cleaning` (status berjalan, tipe) dan `prd_cleaning_line` per baris dengan
bucket, Job, No. Stok, qty, karyawan, `started_at`. Tidak ada ledger, tidak ada jurnal.
Bucket Proses tetap sama, tetapi kini diketahui "Sedang Dikerjakan" (kolom Workspace).

### Selesai (satu transaksi per dokumen)

`closeWork(bucketIds, "finish", tanggal)`:

1. Pegang periode; baca baris terbuka yang dipilih; cek Team dan bucket tidak berubah.
2. Per bucket: `chargeUnit` memberi **tarif** = `round(qty bucket × tarif Unit)`, karena
   Cabut proses pertama (rework bila baris `is_rework`).
3. `sharePassThrough` menentukan nilai akhir tiap bucket (§4).
4. `moveWork` memindahkan **seluruh bucket** ke **tahap sesudah Cabut**: proses
   berikutnya bila ada, **QC Check** bila Unit ber-QC, selain itu **Stand By**; No. Stok,
   partai, Job tetap; ledger `Consumed −` lalu `Produced +` dengan nilai akhir.
5. `finished_at`, tarif, bucket tujuan ditulis ke baris; status dokumen diperbarui.
6. `postToErp`: `moves` = selisih nilai (akhir − awal), `costs` = tarif, `scrap`.

---

## 4. Rumus

```
tarif bucket   = round( qty bucket × tarif Unit versi berlaku pada tanggal Selesai )
modal bucket   = nilai bucket + tarif

sharePassThrough:
  bucket non-BJL  → nilai akhir = modal sendiri
  bucket BJL      → nilai akhir = 0; modalnya satu pool untuk Job-nya, dibagi ke bucket
                    NON-BJL milik JOB YANG SAMA menurut qty (shareModal);
                    bila Job itu hanya berisi BJL → scrap
```

Tarif memakai **tanggal Selesai** (bukan Mulai); versi Standard Cost yang berlaku pada
hari itu. Bila hari itu tidak punya versi: ditolak.

## 5. Jurnal

Per dokumen yang diselesaikan: `moves` + tarif, `costs` tarif, scrap bila ada.
Satu akun WIP: **Dr WIP = tarif / Cr Biaya Produksi Dibebankan = tarif**
(deskripsi `CBT_… · Cabut <Unit>`).

## 6. Contoh (cerita)

`CBT_UCL_081226_00001`, **Single**, dua baris; Selesai 08/12/2026. Tarif UCL 200/qty.

| Job | No. Stok | Qty | Nilai awal | Tarif | Nilai akhir | Karyawan |
| --- | --- | --- | --- | --- | --- | --- |
| UPY_081226_00001 | STK-0001-1-1 (MK) | 400 | 5.901.576 | 400 × 200 = 80.000 | **5.981.576** | Citra |
| UPY_081226_00002 | STK-0001-1-2 (SG) | 150 | 2.213.091 | 150 × 200 = 30.000 | **2.243.091** | Dewi |

Keduanya pindah ke **QC Check** UCL. Jurnal: `Dr WIP 110.000 / Cr Biaya Produksi
Dibebankan 110.000`.

---

## 7. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `prd_cleaning` | header, `cleaning_type` (Single/Team), status, tanggal |
| `prd_cleaning_line` | bucket, Job, No. Stok, qty, `employee_id`, `started_at`, `finished_at`, `base_process_amount`, `to_bucket_id`, `is_rework` |
| `prd_cleaning_employee` | karyawan tim (Team) |
| `prd_balance`, `prd_ledger` | saat Selesai |
| `connect_prd_posting*`, `acc_journal*` | saat Selesai |

---

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Team: hanya sebagian Job dipilih** | Selesai ditolak; Team selesai bersama agar satu regu tak mengganggu regu lain |
| **Single: satu Job selesai, lainnya belum** | boleh; dokumen tetap berjalan sampai semua selesai |
| **Barang bertambah ke bucket sesudah Mulai** | Selesai ditolak (bucket dipindah utuh); Mulai Cabut baru untuk tambahannya |
| **Job BJL di Cabut** | nilainya 0; modalnya dialihkan ke bucket non-BJL Job yang sama |
| **Salah Mulai** | tidak ada Batal; dokumen berjalan harus diselesaikan |
| **Selesai lintas tanggal** | tarif memakai tanggal Selesai; versi Standard Cost bisa berbeda dari saat Mulai |
| **Barang hasil Balik QC** | tarif dikenakan lagi dan ditandai *rework* |
| **Cabut bukan proses pertama** | tidak bisa dipasang di Unit (aturan form Unit) |
| **Karyawan nonaktif** | ditolak |

## 9. Cek cepat

```sql
SELECT c.cleaning_no, c.cleaning_type, l.job_id, l.base_qty, l.base_process_amount, l.finished_at
  FROM prd_cleaning c JOIN prd_cleaning_line l ON l.cleaning_id = c.id
 WHERE c.cleaning_no = 'CBT_UCL_081226_00001';
-- yang masih berjalan
SELECT cleaning_no FROM prd_cleaning WHERE status = 'Running';
```
