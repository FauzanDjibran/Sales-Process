# Invoice yang salah — analisa dan usulan Pembatalan Invoice

> **Usulan, belum disetujui dan belum dibangun.** Permintaan user 29/12/2026: bila Invoice yang sudah
> diposting ternyata salah, langkah apa yang harus diambil supaya Delivery Note-nya bisa ditagih lagi.

## 1. Keadaan hari ini

Invoice **Draft** yang salah cukup diubah atau dibatalkan; Delivery Note-nya langsung bebas.
Invoice yang **sudah diposting** tidak punya jalan kembali. Delivery Note-nya terkunci karena tiga hal:

| Yang mengunci | Di mana |
| --- | --- |
| Baris Delivery Note hanya boleh ada di satu Invoice yang hidup | `billedNoteLines` di `ar-invoice.ts` |
| Qty sudah tercatat ditagih | `log_delivery_note_line.billed_qty` |
| HPP sudah keluar dari *Barang Terkirim Belum Ditagih* | `log_delivery_note_line.base_unbilled_amount` = 0 |

**Retur dan Credit Note bukan jalannya.** Credit Note hanya lahir dari barang yang benar-benar kembali,
dan tidak membuka kunci Delivery Note. Membuat retur palsu mencatat stok masuk dan keluar yang tidak
pernah terjadi.

## 2. Tentukan dulu apa yang salah

Harga, PPN, customer dan Termin **tidak diketik di Invoice**, tetapi disalin dari PO Customer. Membuka
Delivery Note lalu menagih ulang akan menghasilkan angka yang sama bila yang salah adalah PO-nya.

| Yang salah | Penyebab | Penyelesaian | Delivery Note ditagih ulang? |
| --- | --- | --- | --- |
| Tanggal, alamat, rekening, uang muka yang dipakai | Invoice | **Pembatalan Invoice**, lalu Invoice baru | Ya |
| Delivery Note yang ditagih keliru atau kurang | Invoice | **Pembatalan Invoice**, lalu Invoice baru | Ya |
| Harga atau diskon | PO Customer | Koreksi harga (§5), belum ada | Tidak perlu |
| Kena PPN, Mode Harga, Jenis PPh, Termin | PO Customer | Perlu PO yang benar; ikut §5 | Tidak cukup dengan pembatalan |
| Qty tidak sama dengan yang diterima customer | Delivery Note | Retur, atau pengiriman tambahan | Tidak |
| Customer | PO Customer dan Delivery Note | Barang juga tercatat ke customer yang salah: Pembatalan Invoice, lalu retur lewat Receipt Note, lalu jual ulang | Tidak, Delivery Note baru |

## 3. Usulan: dokumen Pembatalan Invoice

Dokumen sendiri dengan nomor sendiri, yang memposting **kebalikan persis** dari Invoice. Invoice asal
tetap ada dan bertanda *Dibatalkan*; tidak ada yang dihapus. Ini sesuai konsep yang diadopsi
(`foundations/document-lifecycle` §3.3: koreksi boleh berupa dokumen pembatalan).

```
Invoice salah (Diposting)
   │  Buat Pembatalan Invoice, alasan wajib → Posting
   ├─ journal kebalikan, tertanggal hari pembatalan
   ├─ Piutang Invoice menjadi 0
   ├─ Uang Muka yang dipakai kembali ke sisanya
   ├─ HPP kembali ke Barang Terkirim Belum Ditagih
   └─ baris Delivery Note bebas
          │
          └─ Buat Invoice baru dari Delivery Note yang sama
```

Contoh: 100 pcs × 100.000, PPN 11 % efektif, HPP 6.000.000.

| | Debit | Kredit |
| --- | --- | --- |
| **Invoice** | Piutang 11.100.000 | Penjualan 10.000.000 · PPN Keluaran 1.100.000 |
| | HPP 6.000.000 | Barang Terkirim Belum Ditagih 6.000.000 |
| **Pembatalan** | Penjualan 10.000.000 · PPN Keluaran 1.100.000 | Piutang 11.100.000 |
| | Barang Terkirim Belum Ditagih 6.000.000 | HPP 6.000.000 |

Stok tidak bergerak sama sekali, karena barangnya memang masih di customer.

### Aturan

| # | Aturan | Alasan |
| --- | --- | --- |
| BI1 | Satu Invoice dibatalkan **utuh**, tidak sebagian. | Sebagian adalah urusan koreksi harga atau retur. |
| BI2 | **Ditolak bila sudah ada pembayaran.** Kembalikan atau pindahkan uangnya dulu. | Penerimaan yang sudah diposting menunjuk Invoice itu. Jalan memindahkannya belum ada (C29). |
| BI3 | **Ditolak bila sudah dipotong Penerapan Kredit.** | Penerapan yang diposting juga final. |
| BI4 | **Ditolak bila barangnya sudah diretur setelah ditagih**, atau ada Credit Note hidup atasnya. | Nilainya sudah berada di Penampung Retur Penjualan; selesaikan lewat Keputusan Retur. |
| BI5 | Ditolak bila ada Draft (Penerimaan, Credit Note, Penerapan Kredit) yang menunjuknya. | Draft itu akan menggantung. |
| BI6 | Tanggal pembatalan di periode yang **terbuka**, tidak sebelum tanggal Invoice. | Periode yang sudah ditutup tidak disentuh. |
| BI7 | Izin sendiri, terpisah dari Posting Invoice. | Sebaiknya bukan orang yang sama. |
| BI8 | Invoice baru memakai nomor baru; halaman keduanya saling menautkan. | Jejaknya utuh. |

### Yang harus dijaga saat dibangun

- **Penagihan bertahap.** Pembagian harga per baris PO bersifat kumulatif (P112). Bila Invoice di tengah
  dibatalkan lalu ditagih ulang, jumlah semua Invoice bisa meleset beberapa rupiah dari baris PO.
  Aturannya harus diputuskan: Invoice yang melengkapi baris mengambil seluruh sisanya.
- **Nilai HPP** yang dikembalikan harus persis yang dibukukan Invoice, dibaca dari journalnya.
- **Lintas bulan.** Penjualan dan HPP bulan Invoice tetap; pembatalannya mengurangi bulan berjalan.
- **Faktur Pajak.** Belum dilaporkan: ditandai batal. Sudah dilaporkan: perlu pembatalan faktur pajak
  atau faktur pengganti di Coretax. **Pastikan ke konsultan pajak**; modul Pajak kita masih disembunyikan.

## 4. Sisi pembelian

Sama, dengan peran dibalik. **Pembatalan Invoice Pembelian** membalik Hutang, PPN Masukan, Hutang PPh dan
Selisih Tagihan Supplier, mengembalikan *Barang Diterima Belum Ditagih*, dan membebaskan baris Receipt Note.
Penolakannya sama: sudah dibayar, sudah dipotong kredit, sudah diretur setelah ditagih.

## 5. Bila yang salah harganya

Tidak perlu membuka Delivery Note. Koreksinya hanya selisih nilai, tanpa barang bergerak:

- harga terlalu **tinggi**: Credit Note *koreksi harga* (Penjualan dan PPN turun, HPP tetap);
- harga terlalu **rendah**: tagihan tambahan atas selisihnya.

Keduanya belum ada. Credit Note hari ini hanya dari Keputusan Retur. Tagihan Lain-lain bisa menagih selisih,
tetapi masuk ke pendapatan lain, bukan Penjualan. Ini plan tersendiri.

## 6. Rekomendasi

1. Bangun **Pembatalan Invoice Penjualan dan Pembelian** dulu (§3, §4), hanya untuk Invoice yang belum dibayar.
   Itu menjawab kebutuhan memakai ulang Delivery Note.
2. Sesudahnya **koreksi harga** (§5).
3. Sampai itu ada, periksa Invoice selagi **Draft**: di sana semuanya masih bisa diubah.

## 7. Yang perlu diputuskan

| # | Pertanyaan | Usulan |
| --- | --- | --- |
| Q1 | Perlu persetujuan, atau cukup Draft → Posting? | Draft → Posting dengan izin sendiri |
| Q2 | Invoice yang sudah dibayar: ditolak, atau pembayarannya otomatis menjadi kredit customer? | Ditolak dulu |
| Q3 | Penagihan bertahap: Invoice yang melengkapi baris mengambil sisanya? | Ya |
| Q4 | Harga salah yang paling sering, atau salah pilih Delivery Note? | Menentukan urutan §6 |
