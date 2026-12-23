# Rencana Merapikan Sidebar

> Status: **dibangun 18/12/2026 (P410)**, sesuai rencana awal; Finance tidak dipecah lagi menjadi blok AR / AP, Opening Balance ke Pembukuan, Partner Category tetap di Klasifikasi.
> Ruang lingkup: hanya **pengelompokan dan urutan** menu di sidebar
> (`src/lib/erp/nav.ts`). Isi menu, nama menu, URL, izin, dan modul di rail
> tidak berubah.

## 1. Prinsip

1. **Satu grup, satu fungsi.** Tiap grup memuat menu yang menjawab satu
   pertanyaan, misalnya "barang masuk", "barang keluar", atau "tagihan ke
   customer". Grup tidak lagi menjadi tempat menampung semua dokumen.
2. **Urutan mengikuti alur kerja**: masuk sebelum keluar, tagihan sebelum
   pelunasan, dokumen sebelum laporan, master paling akhir. Ini sama dengan
   urutan modul di rail (P131).
3. **Menu tidak pindah modul.** URL dibentuk dari modul dan slug (`/inventory/receipt-note`),
   sedangkan grup tidak ikut masuk URL. Jadi mengganti grup tidak mengubah
   URL, bookmark, izin, atau breadcrumb. Sebaliknya, memindah menu ke modul
   lain akan mengubah URL-nya, jadi hal itu tidak dilakukan di sini.
4. **Grup berisi satu menu boleh**, asal fungsinya memang berbeda (contoh
   yang sudah ada: Pembelian › Retur).

## 2. Usulan per modul

Tanda ✱ = berubah dari yang sekarang.

### Penjualan
| Sekarang | Usulan |
| --- | --- |
| **Dokumen**: PO Customer, Sales Order, Delivery Order, Sales Return, Pengajuan Pengiriman Kembali | ✱ **Pesanan**: PO Customer, Sales Order |
| | ✱ **Pengiriman**: Delivery Order |
| | ✱ **Retur**: Sales Return, Keputusan Retur (Pengajuan Pengiriman Kembali dihapus, P422) |
| **Perizinan**: Pengajuan, Realisasi | **Perizinan** (tetap) |

Dengan begitu bentuknya sejajar dengan Pembelian (Permintaan · Pesanan · Retur).

### Pembelian
Sudah rapi: **Permintaan · Pesanan · Retur**. Tidak diubah.

### Produksi (ERP, biaya)
**Biaya · Master Biaya**. Tidak diubah.

### Makloon
| Sekarang | Usulan |
| --- | --- |
| Operasi: Pemakaian Bahan, Penerimaan Barang Jadi | **Operasi** (tetap) |
| Biaya: Pengeluaran Biaya, Penutupan HPP Makloon | ✱ **Biaya**: Pengeluaran Biaya |
| | ✱ **Penutupan**: Penutupan HPP Makloon |
| Laporan, Master | tetap |

Penutupan adalah tutup periode, bukan pembayaran biaya.

### Persediaan (masalah utama)
Sekarang sembilan menu bertumpuk di **Operasi Gudang**. Usulannya:

| Grup | Menu | Fungsi |
| --- | --- | --- |
| ✱ **Penerimaan Barang** | Receipt Note, Stock Receipt | barang masuk gudang |
| ✱ **Pengeluaran Barang** | Delivery Note, Stock Issue | barang keluar gudang |
| ✱ **Transfer Gudang** | Transfer Kirim, Transfer Terima | pindah antar gudang |
| ✱ **Kontrol Stok** | Stock Adjustment, QC Inspection, Stock Revaluation | koreksi qty, status, dan nilai tanpa barang masuk atau keluar |
| **Laporan** | Kartu Stok, Saldo Stok, Kartu Nilai Persediaan, Nilai Persediaan | tetap |

### Finance (masalah kedua)
Sekarang grup Invoice mencampur sisi customer dan supplier (8 menu), dan
Laporan mencampur Kas & Bank, Piutang, dan Hutang (10 menu). Usulannya
memisah **per sisi**, seperti Odoo (Customers / Vendors), SAP (AR / AP), dan
Business Central (Sales / Purchases):

| Grup | Menu |
| --- | --- |
| ✱ **Piutang** | Uang Muka Penjualan, Invoice Penjualan, Tagihan Lain-lain Penjualan, Credit Note Penjualan, Penerapan Kredit |
| ✱ **Perizinan** | Uang Muka Perizinan, Invoice Perizinan |
| ✱ **Hutang** | Uang Muka Pembelian, Invoice Pembelian, Tagihan Lain-lain Pembelian, Credit Note Pembelian |
| **Kas & Bank** | Penerimaan, Pengeluaran, Transfer (tetap) |
| ✱ **Laporan Kas & Bank** | Buku Kas & Bank, Saldo Kas & Bank |
| ✱ **Laporan Piutang** | Buku Piutang, Saldo Piutang, Umur Piutang, Uang Muka Customer |
| ✱ **Laporan Hutang** | Buku Hutang, Saldo Hutang, Umur Hutang, Uang Muka Supplier |

Deskripsi modul di atas submenu ikut disesuaikan agar sesuai isinya.

### Pajak
Modul ini sedang disembunyikan (MC19). Tidak diubah.

### Accounting
| Sekarang | Usulan |
| --- | --- |
| Chart of Accounts (1 menu), Journal (1 menu) | ✱ **Pembukuan**: Chart of Accounts, Journal, Opening Balance |
| Laporan | **Laporan** (tetap) |
| Period Control: Fiscal Year, Fiscal Year Closing, Opening Balance | ✱ **Periode**: Fiscal Year, Fiscal Year Closing |
| Pengaturan | tetap |

Opening Balance adalah saldo awal pembukuan, jadi ditaruh bersama Journal.
*(Opsional: kalau lebih suka Opening Balance tetap di grup periode, cukup
gabungkan Chart of Accounts dan Journal saja.)*

### Master
**Referensi** sekarang mencampur mata uang, satuan, termin, pajak, dan jenis
tagihan. **Entitas** mencampur partner, barang, gudang, dan kas.

| Grup | Menu |
| --- | --- |
| ✱ **Partner & Item** | Partner, Item, Satuan |
| ✱ **Gudang** | Gudang, Lokasi Gudang |
| ✱ **Keuangan** | Kas & Bank, Currency, Kurs, Termin Pembayaran |
| ✱ **Pajak & Tagihan** | Jenis PPh, Jenis Tagihan Lain-lain, Jenis Perizinan |
| **Produksi** | Workstation, Unit, Line Produksi, Routing (tetap) |

### Pengaturan
Kontrol Akses · Klasifikasi · Sistem · Akun Saya. Tidak diubah. *(Opsional:
Klasifikasi hanya berisi Partner Category. Bisa digabung ke Sistem.)*

### Aplikasi Produksi › Dokumen
Sekarang sepuluh menu bertumpuk di **Pengerjaan di Unit**: dokumen proses,
QC, dan perpindahan barang tercampur.

| Grup | Menu |
| --- | --- |
| ✱ **Proses** | No. Grading, Cabut, Assign, Mixing, Job Order, Packing |
| ✱ **Kontrol Mutu** | QC Check |
| ✱ **Perpindahan Barang** | Production Receipt (masuk), Push dan BSTB (antar Unit), Production Issue (keluar) |

Pengerjaan, Laporan, dan Master di aplikasi Produksi tidak diubah.

## 3. Yang disentuh saat dibangun

- `src/lib/erp/nav.ts`: hanya `key`, `name`, dan urutan grup, serta
  deskripsi modul Finance dan Persediaan. Entitas (`key`, `slug`, `name`,
  `permission`) tidak disentuh.
- `tests/reports.test.ts:195`: tes saat ini mencari grup Finance ber-key
  `report`. Tes diubah supaya memeriksa bahwa grup laporan mana pun hilang
  untuk user tanpa izin laporan.
- `docs/Claude-ERP.md`: satu keputusan baru di §12.
- Tidak ada perubahan skema, izin, URL, breadcrumb, atau isi halaman.
  Breadcrumb memakai nama modul dan menu, bukan grup (P311).

## 4. Pertanyaan untuk user

1. Finance dipisah **per sisi** (Piutang / Hutang), atau tetap **per jenis
   dokumen** (Uang Muka / Invoice) tetapi dengan menu customer dan supplier
   dipisah di dalamnya?
2. Opening Balance pindah ke **Pembukuan**, atau tetap di grup periode?
3. Partner Category digabung ke **Sistem**, atau tetap di **Klasifikasi**?
