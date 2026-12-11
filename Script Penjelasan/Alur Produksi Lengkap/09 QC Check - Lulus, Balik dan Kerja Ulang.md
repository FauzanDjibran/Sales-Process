# Alur Produksi 09 — QC Check: Lulus, Balik dan kerja ulang

QC **hanya memutuskan lanjut atau ulang**. Ia berlaku di Unit yang bertanda **Ada QC
Check** (`ref_unit.has_qc`), setelah **proses terakhir** Unit. Ia tidak mengubah qty,
tidak membebankan biaya, tidak membuat jurnal.

| Bagian | File / fungsi |
| --- | --- |
| Dokumen | `production-qc.ts` → `check`, `transitionQcCheck` |
| Buku | `production-ledger.ts` → `decideQcBucket`, `destinationAfter` |
| Izin | `PRODUCTION_QC_VIEW / _CREATE / _EDIT / _POST / _CANCEL` |
| Nomor | `QCK_<unit>_<ddmmyy>_<NNNNN>` |

---

## 1. Konsep

- **Pola Hasil**: Draft → Posting → Diposting; Batalkan hanya Draft, dengan alasan.
- Barang tiba di tahap **QC Check** otomatis bila hasil proses terakhir Unit ber-QC
  (`destinationAfter`). QC **hanya membaca** barang di tahap itu.
- **Keputusan per baris, utuh**:
  - **Lulus** → barang pindah ke **Stand By** (siap dikirim).
  - **Balik** → barang kembali ke **Persiapan Unit** sebagai **bucket tersendiri
    bertanda QC** (`qc_check_id` = dokumen ini), **membawa nilai yang sudah dimilikinya**.
    Alasan Balik boleh diisi.
- **Satu baris = satu bucket**; **satu No. Job diputuskan utuh**: semua baris Job itu
  yang menunggu di Unit harus ikut dan **diputuskan sama** (tidak boleh sebagian Lulus,
  sebagian Balik).
- **Satu dokumen satu partai**; kolom *pemeriksa* teks bebas.
- **Setelah Balik, barang kerja lagi dari awal Unit**: Mulai Proses (file 03) memasukkannya
  ke **proses pertama**, dan dokumen prosesnya **membebankan tarif lagi** dengan tanda
  *rework* (`is_rework`).

## 2. Aturan

| Aturan | Pesan |
| --- | --- |
| Unit punya QC | *… tidak punya QC.* |
| Baris masih menunggu QC di unit ini (qty > 0) | *Baris ini tidak lagi menunggu QC di unit ini.* |
| Satu partai | *Satu dokumen hanya untuk satu partai.* |
| Posting: setiap baris diputuskan | *Putuskan No. Stok …* |
| Job diperiksa utuh | *No. Job … diperiksa utuh: … belum ikut.* |
| Job satu keputusan | *No. Job … diputuskan sekali untuk seluruh isinya.* |
| Posting: baris tidak berubah sejak dokumen dibuat | *Baris ini sudah berubah sejak dokumen dibuat. Buat QC Check baru.* |

## 3. Yang terjadi saat Posting (satu transaksi)

`transitionQcCheck(id, "post")`:

1. Pegang periode, cek ulang, `Draft → Posted` bersyarat.
2. Tiap baris `decideQcBucket`:
   - bucket QC Check harus **persis** qty yang tercatat di dokumen;
   - ambil seluruh baris (ledger `Consumed −`, nilai dilepas utuh);
   - **Lulus** → bucket `StandBy`, Job dan partai sama, tanpa tanda QC;
   - **Balik** → bucket `Preparation` (tanpa proses), Job dan partai sama,
     **`qc_check_id` = dokumen ini** (bucket tersendiri; tidak bercampur dengan Persiapan
     biasa);
   - tulis `Produced +` dengan nilai yang sama.
3. `prd_qc_check_line.to_bucket_id` dan nilai dicatat.

Tidak ada `postToErp`, tidak ada jurnal.

## 4. Rumus

Hanya pelepasan bucket biasa: `nilai = V` utuh (bucket diambil seluruhnya). **Tidak ada
perubahan nilai**: nilai Lulus = nilai Balik = nilai bucket saat QC.

## 5. Jurnal

**Tidak ada.**

## 6. Contoh

**Cerita utama** — `QCK_UGH_081226_00001`, UGH ber-QC; tiga baris, semuanya Lulus:

| Baris | No. Stok | Qty | Nilai | Keputusan | Tujuan |
| --- | --- | --- | --- | --- | --- |
| 1 | STK-0001-1 (SH-A) | 600 | 8.066.667 | Lulus | Stand By UGH |
| 2 | STK-0001-2 (SH-B) | 300 | 4.033.333 | Lulus | Stand By UGH |
| 3 | STK-0001-3 (SH-BJL) | 50 | 0 | Lulus | Stand By UGH |

Sama untuk `QCK_UPC_…` (SH-A, Job `UGH_081226_00002`), `QCK_UCL_…` (dua Job) dan
`QCK_UML_…` (hasil Job Order).

**Variasi Balik** (bukan di cerita utama): SH-B (300 g, 4.033.333) **Balik** dengan alasan
"bulu halus".

| Langkah | Bucket | Qty / nilai |
| --- | --- | --- |
| QC Check | STK-0001-2 · UGH · QcCheck | 300 / 4.033.333 → 0 / 0 |
| **Balik** | STK-0001-2 · UGH · **Persiapan · qc_check = QCK_UGH_…00002** | **300 / 4.033.333** |
| Mulai Proses (file 03) | → bucket Proses Grading (tanda QC terbawa; No. Stok tanpa Job: ambilan baru, Job baru) | 300 / 4.033.333 |
| No. Grading ulang | tarif **300 × 100 = 30.000, ditandai *rework***; modal 4.063.333 dibagi ke hasil baru | |

Jurnal rework: `Dr WIP 30.000 / Cr Biaya Produksi Dibebankan 30.000`; `connect_prd_posting_cost.is_rework = true`.

## 7. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `prd_qc_check` | header, status, `inspector`, catatan |
| `prd_qc_check_line` | bucket, qty, nilai, `decision` (Pass / Return), `reason`, bucket tujuan |
| `prd_balance`, `prd_ledger` | pindah tahap |

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Sebagian Job Lulus, sebagian Balik** | ditolak; satu Job satu keputusan |
| **Barang bertambah ke bucket QC sesudah dokumen dibuat** | Posting ditolak; buat QC Check baru |
| **Balik berulang** | tiap Balik menambah tarif lagi di proses pertama; nilai terus naik |
| **Barang Balik tidak dikerjakan lagi** | tetap di Persiapan bertanda QC; tidak bisa Push (hanya Stand By yang bisa dikirim); bisa dikeluarkan dengan BSTB Pengeluaran (file 12) dari Persiapan |
| **Unit tanpa QC** | hasil proses terakhir langsung Stand By; tidak ada menu QC |
| **QC bukan pembuat nilai** | tidak ada jurnal dan tidak ada scrap; kerusakan dicatat lewat BSTB Pengeluaran *Tanpa nilai* |
| **Unit milik pengguna** | hak Unit berlaku |
| **Dua dokumen Balik pada No. Stok sama** | dua bucket terpisah (beda `qc_check_id`), diproses terpisah |

## 9. Cek cepat

```sql
SELECT l.line_no, l.decision, l.base_qty, l.base_cost_amount, l.reason
  FROM prd_qc_check q JOIN prd_qc_check_line l ON l.qc_check_id = q.id
 WHERE q.qc_no = 'QCK_UGH_081226_00001';
-- barang kerja ulang yang menunggu
SELECT unit_id, tracking_id, qty_balance FROM prd_balance
 WHERE stage = 'Preparation' AND qc_check_id IS NOT NULL AND qty_balance > 0;
```
