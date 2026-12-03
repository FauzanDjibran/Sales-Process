# 13. Alur Proses — Persiapan, Mulai Proses dan Gram Masuk

> P367, 03/12/2026. Rencana lengkap: `docs/produksi/Workspace-Alur-Proses-Plan.md`.
> Bagian lama skrip ini (05, 06, 12) masih menyebut *Persiapan Grading* dan
> *Batal Mulai*; yang berlaku sekarang adalah bagian ini.

## 1. Tahap di dalam satu Unit

```
Penerimaan → Persiapan → Proses (proses 1 › proses 2 › …) → QC Check → Stand By
```

| Tahap | Di buku (`prd_balance`) | Arti |
| --- | --- | --- |
| Penerimaan | belum ada saldo | BSTB / Stock Issue yang menunggu Terima |
| Persiapan | `stage = Preparation`, `unit_step_id` kosong | barang sudah di Unit, belum dikerjakan |
| Proses | `stage = Working`, `unit_step_id` = proses | barang sedang di proses itu |
| QC Check | `stage = QcCheck` | hasil proses terakhir menunggu QC |
| Stand By | `stage = StandBy` | siap dikirim |

Aturannya satu: **`unit_step_id` terisi tepat saat barang di Proses.**
Terima, Push, BSTB dan QC Balik selalu menaruh barang di Persiapan.

## 2. Mulai Proses

Dokumen `prd_transfer` jenis `Start`, nomor `MPS_<unit>_<ddmmyy>_<NNNNN>`,
langsung diposting, tanpa journal.

- Job diambil utuh; No. Stok tanpa Job boleh sebagian, tiap ambilan No. Job baru.
- Barang masuk ke **proses pertama** Unit.
- Unit yang proses pertamanya **Pengerjaan** tidak memakai Mulai Proses:
  Mulai Pengerjaan mengambil langsung dari Persiapan.

Aturan master Unit: Pengerjaan hanya boleh proses pertama; Job Order tidak boleh
proses terakhir.

## 3. Gram masuk dan biaya Unit

Saat Mulai Proses, gram barang dicatat sebagai **gram masuk**
(`entry_grams_balance` di bucket, `entry_grams_change` di ledger).

- Dibawa seperti nilai: diambil sebagian ikut sebagian, dibagi ke output
  **non-BJL** menurut gram.
- Proses terakhir membebankan **gram masuk × rate Unit**, bukan gram hasil.

Contoh Moulding (Grading › Job Order › Assign), rate Rp 10/g:

| Langkah | Gram barang | Gram masuk | Biaya |
| --- | --- | --- | --- |
| Mulai Proses | 1.000 | 1.000 | — |
| Grading: 950 g non-BJL + 50 g BJL | 950 | 1.000 (ke non-BJL) | — |
| Job Order | 950 | 1.000 | — |
| Assign (terakhir) | 950 | 1.000 | **Rp 10.000** |

## 4. Kembali ke Persiapan

Barang yang sudah di Proses hanya kembali ke Persiapan lewat **QC Balik**.
Batal Mulai Pengerjaan sudah dihapus.

## 5. Cek

`npm run db:reconcile`:

- gram masuk bucket = jumlah `entry_grams_change` barisnya;
- gram masuk tidak pernah negatif, dan hanya ada di Proses;
- `unit_step_id` terisi tepat saat `stage = Working`.
