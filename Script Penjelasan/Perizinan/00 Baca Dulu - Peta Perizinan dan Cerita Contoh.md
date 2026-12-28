# Perizinan — baca dulu: peta, tabel dan cerita contoh

Pintu masuk folder ini. Perizinan adalah **jasa pengurusan registrasi produk makloon** (BPOM, uji
stabilitas, uji mikro, sertifikat, dan sebagainya) yang ditagih ke customer **at cost**: customer
membayar sebesar biaya yang benar-benar dikeluarkan.

Aturan bisnisnya ada di `Perizinan-Realisasi-Plan.md` (RZ1–RZ17, QRZ1–QRZ6) dan P137–P144, P397 di
`Claude-ERP.md`. `Perizinan-Concept.md` (Z1–Z23) adalah konsep awal; bagian yang diganti P397 sudah
diberi catatan di sana. Script ini menggantikan script lama `08 Perizinan …`, yang masih memakai model
sebelum P397 (realisasi di dalam Pengajuan, satu Invoice per Pengajuan).

## 1. Alur

```
Pengajuan Perizinan (PRZ/…) — estimasi per uji, Ajukan → Setujui → Open
  │
  ├─► Uang Muka Perizinan (UMP/…) — dari estimasi
  │     └─► Penerimaan dari Customer (BKM/…) — Cr Uang Muka Perizinan, AR item Uang Muka
  │
  └─► Realisasi Perizinan (RLZ/…) ×n — uji yang sudah jadi, harga sebenarnya; tidak memposting
        ├─► Pengeluaran · Biaya Perizinan (BKK/…) — TANPA partner, Dr Biaya Perizinan / Cr Kas & Bank
        └─► Invoice Perizinan (INP/…) — menagih satu/lebih Realisasi, memotong Uang Muka
              └─► Penerimaan dari Customer (BKM/…) — Cr Piutang

Pengajuan → Ditutup sendiri saat semua uji terealisasi dan semua Realisasi tertagih (atau Tutup manual)
```

Analoginya (user): **Pengajuan seperti PO, Realisasi seperti Receipt Note / Delivery Note, Invoice
Perizinan seperti Invoice** yang menagih dokumen penerimaan dan memotong uang muka.

| # | Dokumen | Menu | Tabel | Posting |
| --: | --- | --- | --- | --- |
| 01 | Pengajuan Perizinan `PRZ/…` | Penjualan › Perizinan › Pengajuan Perizinan | `sal_permit_request(_line)` | tidak ada |
| 01 | Uang Muka Perizinan `UMP/…` | Finance › Perizinan › Uang Muka Perizinan | `fin_ar_permit_advance` | tidak ada (tagihan saja) |
| 01 | Penerimaan dari Customer `BKM/…` | Finance › Kas & Bank › Penerimaan | `fin_cash_bank_tx(_line, _line_wht)` | Buku Kas & Bank, jurnal, AR item, faktur uang muka |
| 02 | Realisasi Perizinan `RLZ/…` | Penjualan › Perizinan › Realisasi Perizinan | `sal_permit_realization(_line)` | tidak ada |
| 02 | Pengeluaran · Biaya Perizinan `BKK/…` | Finance › Kas & Bank › Pengeluaran | `fin_cash_bank_tx(_line)` | Buku Kas & Bank, jurnal |
| 03 | Invoice Perizinan `INP/…` | Finance › Perizinan › Invoice Perizinan | `fin_ar_permit_invoice(_advance_deduction, _realization)` | jurnal, AR item, faktur pajak |
| — | Jenis Perizinan | Master › Referensi › Jenis Perizinan | `ref_permit_type` | master |

Dokumen tanpa PPN memakai seri `-NP` (`PRZ-NP/…`, `RLZ-NP/…`, `UMP-NP/…`, `INP-NP/…`), mengikuti
Kena PPN Pengajuan (P109). Perizinan selalu rupiah.

## 2. Kode

| Bagian | File |
| --- | --- |
| Pengajuan | `src/lib/erp/permit-request.ts`, `permit-request-workflow.ts` |
| Realisasi | `src/lib/erp/permit-realization.ts`, `permit-realization-workflow.ts` |
| Uang Muka Perizinan | `src/lib/erp/permit-advance.ts` (mesin `ar-advance` dengan sumber ditukar) |
| Invoice Perizinan | `src/lib/erp/permit-invoice.ts` |
| Penerimaan / Biaya Perizinan | `src/lib/erp/cash-bank-tx.ts` (`customer_receipt`), `cash-payment.ts` (`permit_cost`) |
| Rumus | `src/lib/erp/sales-tax.ts` — `computePermitTotals`, `computeAdvance`, `computeInvoice`, `advancePpnUsed` |
| AR item | `src/lib/erp/ar-item.ts` |

## 3. Status

| Dokumen | Status |
| --- | --- |
| Pengajuan | Draft → Diajukan → **Open** → **Ditutup**; Dibatalkan, Ditolak |
| Realisasi, Uang Muka Perizinan | Draft → **Diterbitkan**; Dibatalkan |
| Invoice, Penerimaan, Pengeluaran | Draft → Diposting; Dibatalkan |

## 4. Lima perbedaan dengan penjualan barang

| # | Penjualan barang | Perizinan |
| --- | --- | --- |
| 1 | Dasar tagihan PO Customer: item, qty, harga | Pengajuan: daftar uji dengan **estimasi**; harga sebenarnya di **Realisasi** |
| 2 | Ada barang keluar: Delivery Note, stok, HPP | **Tidak ada barang.** Biayanya uang yang dibayar lewat **Biaya Perizinan** |
| 3 | PPN dihitung per baris | PPN **sekali dari total** (dokumen ke customer satu baris uraian, Z1) |
| 4 | Jenis PPh per baris | **Satu** Jenis PPh per Pengajuan |
| 5 | Laba = penjualan − HPP | **At cost**: Pendapatan Perizinan = Biaya Perizinan, laba 0 |

Yang **sama persis**: Penerimaan dari Customer, AR item dan Buku Piutang, rumus potongan uang muka
(PPN penuh − PPN uang muka, P113, P118), PPh atas DPP bersih (P119), bentuk jurnal Invoice.

## 5. Empat aturan yang berlaku di mana-mana

1. **Partner hanya customer** (RZ1). Pengajuan dan Realisasi tidak pernah menyebut lab atau instansi;
   Biaya Perizinan **tanpa partner sama sekali** (RZ13). Siapa yang dibayar ditulis di Catatan atau
   referensi bank.
2. **Satu baris estimasi direalisasi sekali, utuh**, oleh satu Realisasi hidup. **Satu Jenis
   Perizinan sekali per Pengajuan**, sebagai estimasi atau Tambahan — tidak ada retest (QRZ3).
3. **DPP Realisasi adalah biaya** (RZ9): Biaya Perizinan membayar sampai DPP-nya, Invoice menagih
   DPP-nya. Karena itu laba Perizinan selalu 0.
4. **Uang muka hanya dari Pengajuan yang sama** (scope AR item = Pengajuan, P140). Sisa uang muka
   yang tidak terpakai **tetap terbuka** di AR item sampai dikembalikan lewat Pengeluaran › *Pengembalian Dana Customer* (P431).

## 6. Data yang harus ada

| Data | Di mana |
| --- | --- |
| Jenis Perizinan (Harga Estimasi Standar, Uraian Default) | Master › Referensi › Jenis Perizinan |
| Customer dengan alamat dan identitas pajak | Master › Partner |
| Jenis PPh penggunaan *Penjualan* (mis. PPh 23 2 %) | Master › Referensi › Jenis PPh |
| Account Mapping › Perizinan: Uang Muka Perizinan, Pendapatan Perizinan, Biaya Perizinan | Accounting › Pengaturan › Account Mapping |
| Account Mapping › Invoice: Piutang Usaha, PPN Keluaran | idem |
| Izin `PERMIT_REQUEST_*`, `PERMIT_REALIZATION_*`, `PERMIT_ADVANCE_*`, `PERMIT_INVOICE_*`, `CASH_RECEIPT_*`, `CASH_PAYMENT_*` | Pengaturan › Role |

`npm run db:seed-accounts` mengisi akun dan mapping Perizinan; `db:seed-makloon` mengisi tujuh Jenis
Perizinan contoh.

## 7. Cerita contoh

Angkanya **dijalankan kode asli** oleh `tests/permit-flow.test.ts` (skenario *lebih tinggi dengan
Tambahan*), dan test itu gagal bila angkanya berubah. PPN 12 % dengan DPP Nilai Lain 11/12, Exclude,
PPh 23 2 %.

| # | Kejadian | Angka |
| --: | --- | --- |
| 1 | Pengajuan PRZ: PRE 500.000, BPOM 100.000, STAB 200.000 | estimasi DPP 800.000, PPN 88.000, total 888.000 |
| 2 | Uang Muka Perizinan 100 % estimasi | 888.000 (DPP 800.000 + PPN 88.000) |
| 3 | Customer membayar uang muka, dipotong PPh 23 | Dilunasi 888.000, PPh 16.000, uang masuk 872.000 |
| 4 | Realisasi RLZ: tiga uji sesuai estimasi + **Tambahan MICRO 150.000** | DPP 950.000 |
| 5 | Biaya Perizinan dibayar ke lab dalam dua kali | 600.000 + 350.000 = 950.000 |
| 6 | Invoice INP menagih RLZ, memotong seluruh uang muka | DPP 950.000, total tagihan 166.500 |
| 7 | Pengajuan tertutup sendiri | semua uji terealisasi dan tertagih |
| 8 | Customer melunasi Invoice, dipotong PPh 23 atas DPP bersih | Dilunasi 166.500, PPh 3.000, uang masuk 163.500 |

Script 01 memakai langkah 1–3, script 02 langkah 4–5, script 03 langkah 6–8 dan tiga skenario lain.
Script 04 merangkum nilai, query dan cek ujung ke ujung.
