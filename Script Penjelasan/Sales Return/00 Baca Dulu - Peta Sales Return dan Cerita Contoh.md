# Sales Return — baca dulu: peta, tabel dan cerita contoh

Pintu masuk folder ini. Aturan bisnisnya ada di `Sales-Return-Plan.md` (SR1–SR22, QR1–QR4),
`Sales-Return-Decision-Plan.md` (SR33–SR48) dan P287–P295, P329, P330, P332, P335, P402, P404, P413, P418–P422 di `Claude-ERP.md`.

## 1. Alur

```
Delivery Note (diposting)
      │
      ▼
Sales Return ──► Receipt Note sales_return ──┬─► (belum ditagih) Invoice menagih qty bersih      — Kasus A
 (permintaan,     (barang kembali ke stok,    │
  persetujuan)     jurnal lihat script 02)    └─► (sudah ditagih) Keputusan Retur                 — Kasus B
                                                     │  (tanpa jurnal; nilainya menunggu di
                                                     │   Penampung Retur Penjualan)
                                                     ├─ Ganti Barang / Dikembalikan ─► Delivery Note return_redelivery
                                                     └─ Ganti Uang ─► Credit Note Penjualan (AR item Retur = kredit customer)
                                                        │
                                                        ├─► Penerapan Kredit ──► Invoice terbuka mana pun
                                                        └─► Pengeluaran Pengembalian Dana Customer
```

| # | Dokumen | Menu | Tabel | Posting |
| --: | --- | --- | --- | --- |
| 01 | Sales Return `SR/…` | Penjualan › Sales Return | `sal_return(_line)` | tidak ada |
| 02 | Receipt Note `RN/…` purpose `sales_return` | Persediaan › Operasi Gudang | `log_receipt_note(_line, _tracking)` | stok; Dr Persediaan / Cr Barang Terkirim Belum Ditagih (belum ditagih) atau Cr Penampung Retur Penjualan (sudah ditagih) |
| 03 | Invoice Penjualan `INV/…` | Finance › Invoice | `fin_ar_invoice(_line)` | menagih qty kirim − retur |
| 04 | Credit Note Penjualan `CNS/…` | Finance › Invoice | `fin_ar_credit_note(_line)` | jurnal (termasuk Penampung Retur → HPP), AR item *Retur* |
| 05 | Penerapan Kredit `PKR/…` | Finance › Invoice | `fin_ar_credit_application(_line)` | AR item; jurnal hanya valas |
| 05 | Pengeluaran `BKK/…` purpose `customer_refund` | Finance › Kas & Bank | `fin_cash_bank_tx(_line)` | Buku Kas & Bank, jurnal, AR item |
| 09 | Keputusan Retur `KRT/…` | Penjualan › Retur | `sal_return_decision(_line)` | tidak ada |
| 08 | Delivery Note `SJ/…` purpose `return_redelivery` | Persediaan › Operasi Gudang | `log_delivery_note(_line, _tracking)` | stok; Dr Penampung Retur Penjualan ± Selisih Retur Penjualan / Cr Persediaan |

Dokumen tanpa PPN memakai seri `-NP` (`SR-NP/…`, `RN-NP/…`, `CNS-NP/…`), mengikuti PO Customer-nya.
Penerapan Kredit hanya punya satu seri.

## 2. Status

| Dokumen | Status |
| --- | --- |
| Sales Return, Keputusan Retur | Draft → Diajukan → Open → Ditutup; Dibatalkan, Ditolak |
| Receipt Note, Credit Note, Penerapan Kredit, Pengeluaran | Draft → Diposting; Dibatalkan |

Dokumen yang sudah diposting tidak bisa diubah atau dibatalkan. Koreksinya dokumen baru.

## 3. Empat aturan yang berlaku di mana-mana

1. **Retur selalu berasal dari Delivery Note yang sudah diposting**, dalam satu PO Customer.
   Total retur hidup atas satu baris Delivery Note tidak pernah melebihi yang keluar.
2. **Barang kembali senilai saat keluar**, bukan rata-rata hari ini.
3. **Retur sebelum ditagih tidak menyentuh piutang** (Kasus A). Invoice cukup menagih sisanya.
   **Retur sesudah ditagih** (Kasus B): Receipt Note **hanya mengurus stok**. Piutang baru dipotong bila
   Keputusan Retur menyebut *Ganti Uang*, lewat Credit Note yang dibuat dengan tangan (SR23, SR41). Bila diganti
   barang atau dikembalikan, tidak ada Credit Note.
4. **Credit Note tidak pernah memotong Invoice sendiri** (P330). Kreditnya terbuka sampai
   dipotongkan lewat Penerapan Kredit atau dikembalikan lewat Pengeluaran.

## 4. Data yang harus ada

| Data | Di mana |
| --- | --- |
| PO Customer dengan Delivery Note yang sudah diposting | Penjualan, Persediaan |
| Account Persediaan dan HPP per Kategori Item (atau fallback *Pengiriman Barang*) | Accounting › Account Kategori Item, Account Mapping |
| *Account Barang Terkirim Belum Ditagih*, *Penampung Retur Penjualan*, *Selisih Retur Penjualan* | Accounting › Account Mapping › Pengiriman Barang |
| *Account Retur Penjualan*, Piutang Usaha, PPN Keluaran | Accounting › Account Mapping › Invoice |
| *Account Selisih Kurs* (untuk valas) | Accounting › Account Mapping |
| Status stok (Tersedia, Karantina, Diblokir) | data sistem |
| Izin `SALES_RETURN_*`, `SALES_RETURN_DECISION_*`, `SALES_CREDIT_NOTE_*`, `SALES_CREDIT_APPLICATION_*` | Pengaturan › Role |

`npm run db:seed-accounts` mengisi akun dan mapping, termasuk 4.1.8 Retur Penjualan.

## 5. Cerita contoh

Semua script di folder ini memakai satu cerita. **Angkanya dijalankan kode asli oleh
`tests/sales-return.test.ts`**, dan test itu gagal bila angkanya berubah.

| # | Kejadian | Angka |
| --: | --- | --- |
| 1 | Stok lot G1: 100 PCS senilai Rp1.000.000 (Rp10.000/PCS) | |
| 2 | PO Customer 100 PCS @ Rp1.000, Kena PPN, Exclude | DPP 100.000 |
| 3 | Delivery Note 40 PCS dari lot G1 | Barang Terkirim Belum Ditagih 400.000 |
| 4 | Sales Return 10 PCS (barang rusak), diterima dua kali: 4, lalu 6 (5 Tersedia, 1 Diblokir) | stok kembali 40.000 + 60.000 |
| 5 | Invoice menagih 30 PCS (Kasus A) | DPP 30.000, PPN 3.300, total 33.300 |
| 6 | 5 PCS lagi kembali setelah ditagih; Credit Note 2 PCS lalu 3 PCS (Kasus B) | 2.220 + 3.330 = 5.550 |
| 7 | Kredit dipotongkan ke Invoice, sisanya dibayar | Penerimaan 27.750 |
| 8 | 5 PCS lagi kembali setelah lunas; Credit Note 5.550, sebagian dikembalikan | refund 2.000, sisa 3.550 |
| 9 | Delivery Note kedua 10 PCS, Invoice 11.100; 5 kembali: Receipt Note tidak membuat Credit Note; **Credit Note 5.550 dibuat dengan tangan**, dibiarkan terbuka (P402) | DPP 5.000, PPN 550 |
| 10 | Penerapan Kredit 3.550 + 1.000 ke Invoice kedua | Invoice tinggal 6.550 |

Script 01–02 memakai langkah 1–4, script 03 langkah 5, script 04 langkah 6–7 dan 9, script 05 langkah 8–10.
Langkah 6, 8 dan 9 memutuskan *Ganti Uang* di Keputusan Retur, lalu membuat Credit Note-nya dengan tangan. Contoh
ganti barang dan dikembalikan ada di script 08.

Semua rumus cerita ini, dari qty yang boleh diretur sampai cek ujung ke ujung, ada dalam satu workbook dengan rumus hidup: `07 Rumus dari Awal sampai Akhir.xlsx` (hijau = diketik, ubah angkanya dan semua ikut). Angkanya tetap berlaku; sebutan *HPP* di workbook itu ditulis sebelum P413, sekarang nilainya melewati Barang Terkirim Belum Ditagih dan Penampung Retur Penjualan.
