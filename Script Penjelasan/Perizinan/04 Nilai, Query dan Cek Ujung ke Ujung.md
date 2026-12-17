# Perizinan — nilai, query dan cek ujung ke ujung

Rangkuman cerita contoh setelah langkah 8, query untuk memeriksanya di database, dan cek yang
dijalankan `npm run db:reconcile`.

## 1. Ringkasan akhir cerita

### 1.1 Dokumen

| Dokumen | Status | Angka |
| --- | --- | --- |
| PRZ | Ditutup (sendiri) | estimasi 800.000 / 888.000 |
| UMP | Diterbitkan | 888.000, lunas |
| RLZ | Diterbitkan | DPP 950.000, `cost_paid_amount` 950.000 |
| BKK #1, #2 (Biaya Perizinan) | Diposting | 600.000 + 350.000 |
| INP | Diposting | total 166.500, lunas |
| BKM uang muka, BKM invoice | Diposting | 872.000 + 163.500 masuk |

### 1.2 AR item (scope: Pengajuan)

| Item | Tipe | original | paid | saldo |
| --- | --- | ---: | ---: | ---: |
| Uang Muka (source UMP) | Uang Muka | 800.000 | 888.000 | 0 |
| Invoice (source INP) | Invoice | 1.054.500 | 166.500 | 0 |

### 1.3 Buku Piutang

| # | Item | Event | Movement | Lawan |
| --: | --- | --- | ---: | --- |
| 1 | Uang Muka | Create (BKM uang muka) | +800.000 | |
| 2 | Invoice | Create (INP) | +1.054.500 | |
| 3 | Uang Muka | AdvanceUsed | −800.000 | Invoice |
| 4 | Invoice | AdvanceApplied | −888.000 | Uang Muka |
| 5 | Invoice | Payment (BKM invoice) | −166.500 | |

### 1.4 Saldo akun yang digerakkan

| Akun | Debit | Kredit | Saldo |
| --- | ---: | ---: | ---: |
| Kas & Bank | 872.000 + 163.500 | 600.000 + 350.000 | +85.500 |
| PPh Dibayar Dimuka | 16.000 + 3.000 | | +19.000 |
| Uang Muka Perizinan | 800.000 | 800.000 | 0 |
| PPN Keluaran | 88.000 | 88.000 + 104.500 | −104.500 |
| Piutang Usaha | 1.054.500 | 888.000 + 166.500 | 0 |
| Pendapatan Perizinan | | 950.000 | −950.000 |
| Biaya Perizinan | 950.000 | | +950.000 |

**Laba = Pendapatan 950.000 − Biaya 950.000 = 0** (at cost). Kas bersih +85.500 = PPN 104.500 yang
akan disetor − PPh 19.000 yang menjadi kredit pajak. Jumlah saldo = 0, jurnal seimbang.

## 2. Query pemeriksaan

```sql
-- Pengajuan dan Realisasinya
SELECT r.request_no, r.status, z.realization_no, z.status AS rlz_status,
       z.dpp_amount, z.cost_paid_amount
FROM sal_permit_request r
LEFT JOIN sal_permit_realization z ON z.permit_request_id = r.id
WHERE r.request_no = 'PRZ/2026/12/0001';

-- Baris estimasi dan realisasinya (estimasi 0 = Tambahan)
SELECT l.request_line_id, l.permit_type_id, l.estimate_price, l.realized_price
FROM sal_permit_realization_line l
JOIN sal_permit_realization z ON z.id = l.realization_id
WHERE z.realization_no = 'RLZ/2026/12/0001';

-- Invoice dan Realisasi yang ditagihnya
SELECT i.invoice_no, i.status, i.dpp_amount, i.advance_dpp_amount, i.total_amount,
       x.realization_no, x.dpp_amount AS rlz_dpp
FROM fin_ar_permit_invoice i
JOIN fin_ar_permit_invoice_realization x ON x.invoice_id = i.id
WHERE i.invoice_no = 'INP/2026/12/0001';

-- AR item ber-scope Pengajuan
SELECT a.ar_item_no, a.item_type, a.original_amount, a.paid_amount, a.current_balance
FROM fin_ar_item a
JOIN sys_doc_type t ON t.id = a.scope_doc_type_id AND t.doc_table = 'sal_permit_request'
WHERE a.scope_doc_id = (SELECT id FROM sal_permit_request WHERE request_no = 'PRZ/2026/12/0001');

-- Biaya Perizinan: tanpa partner, dibayar per Realisasi
SELECT t.tx_no, t.partner_id, d.doc_table, l.doc_id, l.settled_amount
FROM fin_cash_bank_tx t
JOIN fin_cash_bank_tx_line l ON l.tx_id = t.id
JOIN sys_doc_type d ON d.id = l.doc_type_id
WHERE t.purpose = 'permit_cost' AND t.status = 'Posted';
```

Ganti nomor dokumen dengan yang ada di database.

## 3. Cek yang harus selalu benar

| Cek | Rumus |
| --- | --- |
| Estimasi dan Realisasi | `total = dpp + ppn`, PPN sekali dari total; `amount` Realisasi = Σ `realized_price` barisnya |
| Satu realisasi per baris | baris Pengajuan dipegang paling banyak satu Realisasi hidup, dengan Jenis yang sama |
| Jenis sekali | satu Jenis Perizinan sekali per Pengajuan (estimasi + Tambahan hidup) |
| Batas uang muka | Σ Uang Muka Perizinan hidup ≤ estimasi Pengajuan |
| AR item Uang Muka | `paid_amount` = Σ Dilunasi baris Penerimaan diposting; saldo = DPP diterima − DPP dipakai |
| Biaya | `cost_paid_amount` = Σ baris Biaya Perizinan diposting ≤ DPP Realisasi; tanpa partner hanya `permit_cost` |
| Satu Invoice per Realisasi | Realisasi ditagih paling banyak satu Invoice hidup, dari Pengajuannya, hanya selama Diterbitkan |
| DPP Invoice | DPP Invoice diposting = Σ DPP Realisasi yang ditagih |
| Invoice | `total = net_dpp + ppn`, `ppn = full_ppn − advance_ppn`; `original_amount` item = DPP + PPN penuh |
| Pelunasan | total − dibayar = saldo item Invoice |
| Tutup sendiri | Pengajuan Ditutup tanpa alasan ⇔ semua baris terealisasi dan semua Realisasi tertagih; tidak ada yang Open padahal sudah memenuhi |
| Akun | saldo Uang Muka Perizinan per customer = Σ saldo item Uang Muka Perizinan |

Semua ada di `db:reconcile` (area *permit* dan *finance*); tiap cek dibuktikan menangkap data yang
dirusak dalam transaksi yang di-rollback.

## 4. Yang belum dibangun

| | Status |
| --- | --- |
| Refund sisa uang muka | ditunda (RZ12): satu proses refund untuk semua uang muka |
| Perizinan dalam valas | tidak ada: selalu rupiah |
| Retest Jenis Perizinan yang sama | tidak diizinkan (QRZ3) |
| Koreksi Invoice / nota retur jasa | belum ada |
