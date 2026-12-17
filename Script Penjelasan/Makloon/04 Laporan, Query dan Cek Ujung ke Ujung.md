# Makloon — laporan, query dan cek ujung ke ujung

Aturan: P408, P409. Diuji `tests/makloon-flow.test.ts`.

## 1. Laporan HPP Makloon per Fiscal Period

Menu Makloon › Laporan › **HPP Makloon per Fiscal Period** (`/makloon/report/hpp`), izin
`REPORT_MAKLOON_HPP_VIEW`. Filter: Tahun Fiskal, Dari, Sampai.

Satu blok per fiscal period, bisa dilipat:

- periode **Ditutup** dibaca dari yang disimpan Penutupan (`mkl_close_*`);
- periode berjalan dihitung dengan fungsi Penutupan yang sama (`closeFigures`) tanpa menulis apa pun,
  ditandai **Sementara**;
- periode tanpa aktivitas dan yang belum dimulai tidak ditampilkan.

Tiap blok dua tabel:

**Bahan per kelompok**

| Kelompok | WIP Awal | Pemakaian Bahan | WIP Tersedia | Bahan Terpakai | WIP Akhir |
| --- | ---: | ---: | ---: | ---: | ---: |
| A — Juni | 0 | 300.000 | 300.000 | 200.000 | 100.000 |
| B — Juni | 0 | 200.000 | 200.000 | 200.000 | 0 |
| A — Juli | 100.000 | 100.000 | 200.000 | 200.000 | 0 |

**Barang jadi per kelompok dan item** (qty · nilai)

| Item | Persediaan Awal | Biaya Produksi | Tersedia | Terjual | HPP | Persediaan Akhir |
| --- | --- | ---: | --- | ---: | ---: | --- |
| FG-A — Juni | 0 · 0 | 100 · 450.000 | 100 · 450.000 | 40 | 180.000 | 60 · 270.000 |
| FG-B — Juni | 0 · 0 | 60 · 350.000 | 60 · 350.000 | 0 | 0 | 60 · 350.000 |
| FG-A — Juli | 60 · 270.000 | 40 · 250.000 | 100 · 520.000 | 50 | 260.000 | 50 · 260.000 |

BOP tidak punya kolom sendiri: ia bagian dari Biaya Produksi. Unduh XLSX belum dibuat.

## 2. Query pemeriksaan

```sql
-- Penutupan per kelompok
SELECT c.close_no, g.hpp_group_label, l.base_wip_open_amount, l.base_issued_amount,
       l.base_wip_end_amount, l.base_material_amount, l.base_bop_amount, l.base_cost_amount,
       l.produced_qty, l.sold_qty, l.base_hpp_amount
FROM mkl_close c
JOIN mkl_close_line l ON l.close_id = c.id
JOIN mkl_hpp_group g ON g.id = l.hpp_group_id
ORDER BY c.fiscal_period_id, g.hpp_group_label;

-- Penutupan per item
SELECT c.close_no, i.item_label, x.opening_qty, x.base_opening_amount, x.produced_qty,
       x.base_cost_amount, x.sold_qty, x.base_hpp_amount, x.end_qty, x.base_end_amount
FROM mkl_close c
JOIN mkl_close_item x ON x.close_id = c.id
JOIN m_item i ON i.id = x.item_id
ORDER BY c.fiscal_period_id, i.item_label;

-- Pool barang jadi Makloon sekarang
SELECT i.item_label, b.qty_balance, b.value_balance
FROM log_stock_valuation_balance b
JOIN m_item i ON i.id = b.item_id
WHERE i.is_makloon_fg;

-- Pemakaian Bahan diposting per kelompok
SELECT g.hpp_group_label, SUM(m.base_cost_amount) AS dipakai
FROM mkl_issue m JOIN mkl_hpp_group g ON g.id = m.hpp_group_id
WHERE m.status = 'Posted'
GROUP BY g.hpp_group_label;

-- Pengeluaran Biaya diposting per Jenis Biaya
SELECT t.cost_type_label, SUM(l.amount) AS bop
FROM mkl_cost_payment p
JOIN mkl_cost_payment_line l ON l.cost_payment_id = p.id
JOIN mkl_cost_type t ON t.id = l.cost_type_id
WHERE p.status = 'Posted'
GROUP BY t.cost_type_label;
```

## 3. Cek `db:reconcile` (area *makloon*, 9 cek)

| # | Cek |
| --: | --- |
| 1 | Pemakaian Bahan diposting = Σ barisnya = Σ pick = nilai yang dilepas stok = debit jurnalnya ke WIP kelompok; yang belum diposting tidak menggerakkan apa pun |
| 2 | Penerimaan Barang Jadi yang diterima memasukkan qty-nya dengan nilai 0 dan tanpa jurnal |
| 3 | Barang Jadi Makloon keluar dari Delivery Note bernilai 0 |
| 4 | Nilai Barang Jadi Makloon hanya bergerak oleh Penutupan |
| 5 | Pengeluaran Biaya diposting = Σ barisnya; jurnalnya mendebit baris + biaya bank; Kas & Bank Out = total + biaya bank |
| 6 | Baris Penutupan: terpakai = WIP awal + pemakaian − WIP akhir, modal = terpakai + BOP; item menjumlah ke kelompoknya; tiap item awal + hasil − terjual = akhir |
| 7 | BOP Penutupan = Σ barisnya = Σ per Jenis Biaya = Pengeluaran Biaya diposting periodenya; baris nilai stok = modal − HPP; jurnalnya: Persediaan +modal, WIP −terpakai, BOP Dibebankan −BOP, HPP +HPP |
| 8 | WIP Akhir Penutupan = saldo GL akun WIP kelompoknya di akhir periode |
| 9 | Tidak ada dokumen Makloon diposting di periode setelah Penutupannya |

`tests/makloon-flow.test.ts` membuktikan tiap cek menangkap satu baris yang dirusak dalam transaksi yang
di-rollback. `tests/makloon-sales-month.test.ts` menjalankan **semua** cek `db:reconcile` sesudah satu bulan
penjualan dan Makloon (script 05); cek stok *the two stock books move together* mengecualikan baris nilai
Penutupan HPP Makloon, seperti Stock Revaluation.

## 4. Cek tangan cerita contoh

| Persamaan | Juni | Juli |
| --- | --- | --- |
| Bahan: awal + pakai − terpakai = WIP akhir (A) | 0 + 300.000 − 200.000 = 100.000 | 100.000 + 100.000 − 200.000 = 0 |
| BOP dibagi habis | 250.000 + 150.000 = 400.000 | 50.000 = 50.000 |
| Modal = revaluasi stok | 450.000 + 350.000 = 800.000 | 250.000 |
| FG-A: awal + hasil − terjual = akhir (qty) | 0 + 100 − 40 = 60 | 60 + 40 − 50 = 50 |
| FG-A: V tersedia − HPP = V akhir | 450.000 − 180.000 = 270.000 | 520.000 − 260.000 = 260.000 |
| Persediaan barang jadi di GL = Σ V akhir item | 620.000 = 270.000 + 350.000 | 620.000 + 250.000 − 260.000 = 610.000 = 260.000 + 350.000 |
| Laba Rugi: beban + BOP Dibebankan | 400.000 − 400.000 = 0 | 50.000 − 50.000 = 0 |

Seluruh biaya produksi berakhir di persediaan atau HPP; yang tersisa di Laba Rugi hanya HPP.

## 5. Yang belum dibangun

| | Status |
| --- | --- |
| Tagihan Biaya Makloon (biaya lewat hutang) | ditunda (M23); bentuknya di `Makloon-Plan.md` §6 |
| Biaya non-kas (penyusutan) ke HPP Makloon | ditahan (M9) |
| Menu Pembebanan Biaya Makloon | dicatat, belum dibangun (M13) |
| Unduh XLSX laporan HPP | belum |
| Semua barang jadi dinilai di Penutupan (bukan hanya Makloon) | disepakati P399, belum dibangun |
