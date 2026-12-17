# Pengajuan dan Uang Muka Perizinan — estimasi sampai uang muka dibayar

Langkah 1–3 cerita contoh. Aturan: P138, P139, P141, P397 (RZ1–RZ5), Z1–Z12. Angka diuji
`tests/permit-flow.test.ts` dan `tests/permit-request.test.ts`.

## 1. Pengajuan Perizinan (`PRZ/…`)

Menu Penjualan › Perizinan › Pengajuan Perizinan (`/sales/permit`). Tabel `sal_permit_request`
(header) dan `sal_permit_request_line` (satu baris per Jenis Perizinan). **Hanya estimasi**: harga
sebenarnya ada di Realisasi (script 02).

### 1.1 Isian

| Di Pengajuan | Asal | Pembanding PO Customer |
| --- | --- | --- |
| Customer, Alamat, Termin, Kena PPN, Mode Harga, No. Referensi, Salesperson | diketik / dipilih, default dari Partner | sama |
| **Produk yang Didaftarkan** | diketik | tidak ada |
| **Jenis PPh** | **satu** untuk seluruh Pengajuan, penggunaan Penjualan | per baris |
| Baris | **Jenis Perizinan**, dipilih di *Pilih Perizinan*, sekali per Pengajuan | Item, qty, diskon |
| Harga Estimasi | default *Harga Estimasi Standar* Jenis Perizinan (dinaikkan bila Include), bisa diubah, > 0 | harga |
| Tarif PPN dan faktor 11/12 | snapshot dari Pengaturan saat disimpan | sama |

### 1.2 Rumus (`computePermitTotals`)

```
amount          = Σ harga estimasi baris
Exclude: DPP    = amount             Include: DPP, PPN = inclusiveSplit(amount)
DPP Nilai Lain  = round(DPP × 11/12)
PPN             = round(12 % × DPP Nilai Lain)     ← SEKALI dari total, bukan per baris
Total           = DPP + PPN
PPh (estimasi)  = round(DPP × tarif Jenis PPh)    ← informasi, tidak disimpan
```

PPN dari total karena faktur pajak dan invoice ke customer hanya satu baris uraian (Z1). Hasilnya
bisa beda Rp1 dari penjumlahan per baris; itu disengaja.

### 1.3 Contoh (langkah 1)

| Baris | Harga Estimasi |
| --- | ---: |
| PRE (pre-registrasi) | 500.000 |
| BPOM | 100.000 |
| STAB (uji stabilitas) | 200.000 |
| **DPP** (Exclude) | **800.000** |
| DPP Nilai Lain = round(800.000 × 11/12) | 733.333 |
| PPN = round(12 % × 733.333) | 88.000 |
| **Total estimasi** | **888.000** |
| PPh 23 2 % (estimasi) | 16.000 |

### 1.4 Status

```
Draft ─Ajukan─► Diajukan ─Setujui─► Open ─(semua uji terealisasi & tertagih)─► Ditutup
  │               │                  │
Batalkan        Tolak            Tutup (manual, alasan) · Batalkan (hanya tanpa Uang Muka / Realisasi hidup)
```

| Status | Kode | Artinya |
| --- | --- | --- |
| Draft | `Draft` | bisa diubah |
| Diajukan | `Submitted` | angka estimasi dan snapshot PPN dibekukan |
| Open | `Open` | boleh dibuatkan Uang Muka dan Realisasi |
| Ditutup | `Closed` | sendiri tanpa alasan (RZ4), atau Tutup manual dengan alasan untuk uji yang batal |
| Dibatalkan / Ditolak | `Cancelled` / `Rejected` | final, dengan alasan |

**Ditutup sendiri** terjadi di posting Invoice Perizinan (script 03), bila setiap baris estimasi
sudah direalisasi oleh Realisasi Diterbitkan **dan** setiap Realisasi Diterbitkan sudah ditagih
Invoice yang diposting. **Tutup manual** ditolak selama ada Realisasi atau Invoice Perizinan Draft.
Pengajuan Ditutup tidak menerima Uang Muka atau Realisasi baru.

Pengajuan **tidak memposting apa pun**, seperti PO Customer.

### 1.5 Halaman Pengajuan

Per baris: **Estimasi · Realisasi · No. Realisasi · Selisih**, ditambah baris Tambahan dari
Realisasinya (estimasi 0). Hanya Realisasi **Diterbitkan** yang dihitung (RZ5). Tab *Dokumen Terkait*
mendaftar Uang Muka, Realisasi dan Invoice — ditautkan, tidak ditanam.

## 2. Uang Muka Perizinan (`UMP/…`)

Menu Finance › Uang Muka › Uang Muka Perizinan (`/finance/advance/permit`). Tabel
`fin_ar_permit_advance`. Kodenya mesin Uang Muka Penjualan dengan sumber ditukar, jadi rumusnya sama.

| | Uang Muka Penjualan | Uang Muka Perizinan |
| --- | --- | --- |
| Sumber | PO Customer Open | Pengajuan **Open** |
| Dasar 100 % | DPP (Exclude) / Total (Include) PO Customer | **Estimasi** Pengajuan, aturan yang sama |
| Baris | satu baris uraian | sama |
| Batas | Σ tagihan hidup ≤ nilai PO Customer | Σ tagihan hidup ≤ **estimasi**, dicek di bawah kunci Pengajuan |
| PPh estimasi | per Jenis PPh baris | Jenis PPh tunggal Pengajuan |

Diketik % atau Nominal; form baru mulai dari sisa estimasi. Draft → *Terbitkan* → Diterbitkan →
(boleh *Tutup*); Batalkan ditolak setelah ada pembayaran. **Tidak memposting apa pun**: uang muka baru
menjadi buku saat dibayar. Pengajuan tidak bisa dibatalkan selama ada Uang Muka hidup.

**Contoh (langkah 2):** 100 % → DPP 800.000, PPN 88.000, total 888.000, estimasi PPh 16.000.

## 3. Pembayaran uang muka (Penerimaan `BKM/…`)

Menu dan purpose **sama dengan penjualan barang**: Finance › Kas & Bank › Penerimaan, purpose
`customer_receipt` (*Penerimaan dari Customer*). Di *Pilih Tagihan* Uang Muka Perizinan muncul dengan
lencana **UM Perizinan**; satu Penerimaan boleh melunasi campuran tagihan barang dan perizinan customer
yang sama. Baris menyimpan `doc_type = fin_ar_permit_advance`.

Yang diketik adalah **Dilunasi** (P302); PPh-nya bagian posisional dan uang masuk = Dilunasi − PPh.

### 3.1 Contoh (langkah 3)

| Kolom `fin_cash_bank_tx_line` | Nilai |
| --- | ---: |
| `settled_amount` (Dilunasi) | 888.000 |
| `dpp_part` | 800.000 |
| `ppn_part` | 88.000 |
| PPh 23 (`fin_cash_bank_tx_line_wht`) | 16.000 |
| Uang masuk ke bank | 872.000 |

### 3.2 Jurnal

| Keterangan | Debit | Kredit |
| --- | ---: | ---: |
| Kas & Bank | 872.000 | |
| PPh Dibayar Dimuka (PPh 23) | 16.000 | |
| **Uang Muka Perizinan** (customer) | | 800.000 |
| PPN Keluaran — PPN uang muka | | 88.000 |

Sama bentuknya dengan uang muka barang, hanya akun kreditnya **Uang Muka Perizinan** (Account Mapping
› Perizinan), terpisah dari Uang Muka Penjualan, sehingga laporan Uang Muka Customer mencocokkan
masing-masing dengan akunnya.

### 3.3 AR item dan faktur

| Tabel | Isi |
| --- | --- |
| `fin_ar_item` tipe **Uang Muka** | source = Uang Muka Perizinan; **scope = Pengajuan** (`sal_permit_request`); `original_amount` 800.000 (DPP); `paid_amount` 888.000; saldo 800.000 |
| `fin_ar_ledger` | `Create` +800.000 |
| `tax_faktur` | faktur uang muka satu baris uraian tanpa item, DPP 800.000, PPN 88.000, scope Pengajuan |

Scope Pengajuan inilah yang membuat Invoice hanya bisa memakai uang muka Pengajuan yang sama. Modul
Pajak sedang disembunyikan (MC19), tetapi faktur dokumen rupiah tetap dibuat.
