# Makloon — baca dulu: peta, tabel dan cerita contoh

Pintu masuk folder ini. **Makloon adalah modul di dalam ERP** untuk produksi sederhana (kosmetik dan
sejenisnya), terpisah dari aplikasi Produksi Walet. Logikanya jauh lebih sederhana: tidak ada Unit,
No. Job atau standard cost. Bahan dipakai menjadi WIP, biaya dibayar, barang jadi masuk gudang tanpa
nilai, dan **sekali sebulan Penutupan HPP Makloon** membentuk nilai persediaan dan HPP.

Aturan bisnisnya ada di `docs/makloon/Makloon-Akhir-Bulan.md` (M1–M23) dan `docs/makloon/Makloon-Plan.md`
(langkah 0–7), serta P390, P398, P400, P403, P408, P409 di `Claude-ERP.md`. Artifact simulasinya ada di
folder `Artifact Makloon`.

## 1. Alur satu fiscal period

```
                   Gudang (bahan)                                   Gudang (barang jadi)
                        │                                                  ▲     │
   Pemakaian Bahan (MKI/…) ── bahan keluar pada rata-rata ──► WIP kelompok │     │ Delivery Note
   Dr WIP Makloon / Cr Persediaan                                          │     │ qty keluar, NILAI 0,
                                                                           │     │ tanpa jurnal
   Pengeluaran Biaya (MKP/…) ── gaji, listrik, … ──► Beban per Jenis Biaya │     ▼
   Dr Beban / Cr Kas & Bank, tanpa partner                                 │   customer
                                                                           │
   Penerimaan Barang Jadi (MKR/…) ── qty masuk, NILAI 0, tanpa jurnal ─────┘

   ── akhir bulan ──────────────────────────────────────────────────────────────────────────
   Penutupan HPP Makloon (MKH/…), satu per fiscal period:
     1. Bahan terpakai = WIP awal + Pemakaian − WIP akhir (diketik)  ┐
     2. BOP = Σ Pengeluaran Biaya, dibagi ke kelompok menurut qty hasil ├─► nilai persediaan barang jadi
     3. Rata-rata baru per item → barang yang terjual menjadi HPP     ┘    lalu HPP
   Periode itu terkunci untuk dokumen Makloon.
```

| # | Dokumen / master | Menu | Tabel | Posting |
| --: | --- | --- | --- | --- |
| 01 | Kelompok HPP Makloon | Makloon › Master › Kelompok HPP Makloon (`/makloon/hpp-group`) | `mkl_hpp_group` | master |
| 01 | Jenis Biaya Makloon | Makloon › Master › Jenis Biaya Makloon (`/makloon/expense-type`) | `mkl_cost_type` | master |
| 01 | Tab *Makloon* di Item | Master › Item | `m_item.is_makloon_fg`, `mkl_hpp_group_id` | master |
| 02 | Pemakaian Bahan `MKI/…` | Makloon › Operasi (`/makloon/issue`) | `mkl_issue(_line, _tracking)` | stok keluar; Dr WIP / Cr Persediaan |
| 02 | Penerimaan Barang Jadi `MKR/…` | Makloon › Operasi (`/makloon/receipt`) | `mkl_receipt(_line)` | stok masuk nilai 0; tanpa jurnal |
| 02 | Pengeluaran Biaya `MKP/…` | Makloon › Biaya (`/makloon/cost-payment`) | `mkl_cost_payment(_line)` | Buku Kas & Bank Out; Dr Beban / Cr Kas & Bank |
| 02 | Delivery Note (penjualan) | Persediaan › Pengeluaran Barang | `log_delivery_note(…)` | barang jadi Makloon keluar nilai 0, tanpa jurnal |
| 03 | Penutupan HPP Makloon `MKH/…` | Makloon › Biaya (`/makloon/close`) | `mkl_close(_line, _cost, _item)` | revaluasi pool + jurnal persediaan dan HPP; kunci periode |
| 04 | HPP Makloon per Fiscal Period | Makloon › Laporan (`/makloon/report/hpp`) | dibaca | — |

## 2. Kode

| Bagian | File |
| --- | --- |
| Master dan aturan akun | `src/lib/erp/makloon-master.ts` |
| Tiga dokumen harian | `makloon-issue.ts`, `makloon-receipt.ts`, `makloon-cost-payment.ts`, `makloon-doc.ts`, `makloon-doc-workflow.ts` |
| Penutupan | `makloon-close.ts` (checklist, posting, halaman), `makloon-close-shape.ts` (hitungan murni, dipakai pratinjau dan posting) |
| Penjaga nilai barang jadi | `inventory.ts` (`issueStock`, `receiveStock`, `revaluePool`, `assertMakloonPoolsEmptied`) |
| Kunci periode | `period-lock.ts` (`makloonClosedRefusal`) |

## 3. Status

| Dokumen | Status |
| --- | --- |
| Pemakaian Bahan, Pengeluaran Biaya | Draft → *Posting* → Diposting; Dibatalkan (Draft, dengan alasan) |
| Penerimaan Barang Jadi | Draft → *Terima* → Diterima; Dibatalkan |
| Penutupan HPP Makloon | satu per fiscal period, final, tidak bisa dibatalkan |

## 4. Lima aturan yang berlaku di mana-mana

1. **Barang jadi Makloon bergerak di stok dengan nilai 0** (M18). Penerimaan menambah qty tanpa nilai,
   Delivery Note mengurangi qty tanpa nilai dan tanpa jurnal. **Nilainya hanya dibentuk oleh
   Penutupan** (`revaluePool` dengan izin Penutupan).
2. **Selain dijual (dan diretur), barang jadi Makloon tidak boleh keluar** (M19): Stock Issue, Stock
   Adjustment dan Stock Revaluation menolaknya, dan pemilih stoknya tidak menawarkannya.
3. **Bahan milik kelompoknya, BOP dibagi menurut qty hasil** tiap kelompok (M5). Satu satuan per
   kelompok (M6).
4. **Rata-rata per item, seperti stock ledger biasa** (M17). Kelompok hanya membagi biaya ke item dan
   menjumlahkan HPP.
5. **Fiscal period adalah bulan** (M2). Setelah ditutup, periode itu terkunci untuk dokumen Makloon dan
   pergerakan barang jadi Makloon; Tutup Buku tahun ditolak selama ada periode beraktivitas yang belum
   ditutup.

## 5. Data yang harus ada

| Data | Di mana |
| --- | --- |
| Kelompok HPP (Satuan, Account WIP, Account HPP) | Makloon › Master |
| Jenis Biaya Makloon (akun beban) | Makloon › Master |
| Item barang jadi: Kelola Stok, tab *Makloon* dicentang, Kelompok HPP, Satuan Dasar = satuan kelompok | Master › Item |
| Account Persediaan per Kategori Item (fallback Account Mapping) | Accounting › Account Kategori Item |
| *Account BOP Makloon Dibebankan* | Accounting › Account Mapping › Makloon |
| Kas & Bank rupiah | Master › Kas & Bank |
| Izin `MAKLOON_*`, `REPORT_MAKLOON_HPP_VIEW` (awalnya hanya ADMIN) | Pengaturan › Role |

`npm run db:seed-accounts` mengisi akun WIP / HPP Makloon dan Non Makloon serta BOP Makloon
Dibebankan; `npm run db:seed-makloon` menambah kelompok MKL dan NMK, enam Jenis Biaya Makloon dan tiga
barang jadi contoh.

## 6. Cerita contoh

Angkanya **dijalankan kode asli** oleh `tests/makloon-flow.test.ts` (Juni dan Juli), dan test itu
gagal bila angkanya berubah. Dua kelompok: **A** (barang jadi FG-A) dan **B** (FG-B), satuan PCS.
Bahan dibeli 100 kg × Rp10.000 = Rp1.000.000.

| # | Kejadian | Angka |
| --: | --- | --- |
| **Juni** | | |
| 1 | Pemakaian Bahan kelompok A 30 kg, kelompok B 20 kg | A 300.000, B 200.000 |
| 2 | Pengeluaran Biaya: Gaji 300.000, Listrik 100.000 | BOP 400.000 |
| 3 | Penerimaan Barang Jadi: FG-A 100 pcs, FG-B 60 pcs | nilai 0 |
| 4 | Delivery Note FG-A 40 pcs | nilai 0, tanpa jurnal |
| 5 | Penutupan Juni, WIP Akhir A 100.000, B 0 | Biaya A 450.000, B 350.000; HPP A 180.000 |
| 6 | Dokumen Makloon bertanggal Juni sesudah ditutup | ditolak |
| **Juli** | | |
| 7 | Pemakaian Bahan A 10 kg | 100.000 |
| 8 | Pengeluaran Biaya: Listrik 50.000 | BOP 50.000 |
| 9 | Penerimaan FG-A 40 pcs; Delivery Note FG-A 50 pcs | |
| 10 | Penutupan Juli, WIP Akhir A 0 | Biaya A 250.000; HPP A 260.000; persediaan 50 · 260.000 |

Script 01 menjelaskan master dan penjaga, script 02 langkah 1–4 dan 7–9, script 03 langkah 5–6 dan
10, script 04 laporan, query dan cek. Script 05 menguji satu bulan penuh bersama alur penjualan
(PO Customer sampai Invoice, retur, Credit Note, kirim ulang) dan mencatat celah yang ditemukan.
