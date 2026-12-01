# Stock Adjustment — Konsep Penyesuaian Kuantitas Langsung

> **Status:** disetujui dan **dibangun 01/12/2026 (P357)**: OD-1 Draft →
> Posting tanpa Ajukan, OD-2 *Muat Saldo* dihapus dan stock opname menjadi menu
> tersendiri nanti, OD-3 dan OD-4 seperti tertulis. Mengubah P318 (Stock
> Adjustment sebagai hitungan satu gudang) dan melanjutkan P356 (kuantitas dan
> nilai dua menu).

## 1. Masalah

Stock Adjustment hari ini (P318) adalah **hitungan gudang**: pilih gudang,
*Muat Saldo* membawa semua lot, user mengisi jumlah fisik setiap baris, lalu
Ajukan → Setujui & Posting. Bentuk itu cocok untuk stock opname besar, tetapi
berat untuk kebutuhan sehari-hari: **satu atau beberapa lot yang ingin
dikoreksi sekarang juga.**

Ada juga satu kebocoran terhadap P356: bila perusahaan tidak punya stok barang
itu sama sekali (Q = 0), selisih lebih memakai **nilai yang diketik user**. Ini
adalah harga di luar rata-rata.

## 2. Perbandingan ERP mainstream

Perbandingan ini dibuat dari pengetahuan umum tentang produk-produk tersebut,
bukan dari pengecekan dokumentasi terbaru.

| ERP | Koreksi cepat (bukan opname) | Apa yang diketik | Harga |
| --- | --- | --- | --- |
| SAP S/4HANA | MIGO movement 701/702, atau MI10 (dokumen inventaris + hitung + posting sekaligus) | Item, plant/storage location, batch, qty selisih (MIGO) atau qty fisik (MI10) | Moving average (MAP); harga lain lewat MR22 terpisah |
| Business Central | Item Journal, *Positive/Negative Adjmt.*, atau *Calculate Inventory* per item | Item, lokasi, bin, lot, qty | Unit cost terisi rata-rata dan **masih bisa diubah**; Revaluation Journal untuk nilai |
| Odoo | Physical Inventory: cari produk, isi *Counted Quantity*, *Apply* | Qty terhitung (qty baru) | AVCO/FIFO, user tidak mengetik harga; revaluation terpisah |
| NetSuite | Inventory Adjustment | Item, lokasi, *Adjust Qty By*, est. unit cost | Unit cost default rata-rata, **bisa diubah** |
| ERPNext | Stock Reconciliation | Item, gudang, batch, qty baru, valuation rate | Valuation rate default rata-rata, **bisa diubah** |
| Accurate / Jurnal.id | Penyesuaian Persediaan per barang | Qty bertambah/berkurang | Mengikuti rata-rata; nilai bisa diatur di sebagian versi |

**Yang tervalidasi:**

1. **Koreksi cepat adalah dokumen per barang**, bukan muat seluruh gudang.
   Opname besar ada di menu atau mode lain (SAP Physical Inventory, BC Phys.
   Inventory Journal, Odoo daftar hitung).
2. **Mengetik qty baru** (Odoo *Counted Quantity*, ERPNext, SAP MI10) sama
   lazimnya dengan mengetik selisih (BC, NetSuite, SAP MIGO). Qty baru lebih
   dekat dengan cara kerja gudang: lihat rak, tulis angkanya.
3. **Harga:** SAP dan Odoo mengunci pada rata-rata; BC, NetSuite dan ERPNext
   mengisi rata-rata tetapi masih membolehkan diubah. Konsep ini mengikuti
   SAP/Odoo, sejalan dengan P356.

## 3. Usulan

### 3.1 Alur

1. **Pilih Gudang** — gudang milik user (P301), bukan Gudang Transit.
2. **Pilih Stok** — tombol *Pilih Stok* membuka dialog berisi stok gudang itu,
   **dibaca dari stock balance, hanya yang qty-nya masih ada (> 0)**: Barang ·
   No. Stok · Lokasi · Status · Qty, bisa dicari. Yang dicentang menjadi baris.
   **Tidak ada *Muat Saldo*.**
3. **Per baris tampil Qty Lama** (saldo buku saat dipilih, read-only), lalu
   user mengetik **Qty Baru**. Kolom berikutnya **Selisih** (+/−) dan **Nilai**,
   yang dihitung dari rata-rata dan tidak bisa diketik.
4. **Alasan** di header, wajib diisi.

### 3.2 Nilai — hanya rata-rata

- Kurang: keluar pada round(V × q ÷ Q), yang mengosongkan pool melepas V utuh
  (P114).
- Lebih: masuk pada round(V × q ÷ Q).
- Karena setiap baris berasal dari stok yang qty-nya > 0, pool barang itu
  **selalu punya rata-rata** (pool memegang semua bucket barang itu). Kolom
  *Nilai Lebih* yang diketik dihapus dan kasus Q = 0 tidak ada lagi.
- Kekurangan dikeluarkan dulu, baru kelebihan, seperti sekarang.
- Jurnal tetap Dr/Cr **Selisih Persediaan** lawan Persediaan per barang.

### 3.3 Tidak memunculkan stok dari tidak ada

**Stock Adjustment hanya mengoreksi stok yang ada.** Stok dengan qty 0 tidak
ditampilkan, dan tidak ada *Lot Ditemukan* / *Tambah Lot*. Barang yang
ditemukan tanpa saldo di gudang itu adalah barang masuk: dicatat lewat Stock
Receipt › Penerimaan Lain-lain (P340) atau Transfer, bukan di sini.

### 3.4 Penjaga

- Qty Baru ≥ 0, paling banyak 6 desimal.
- **Saldo yang bergerak sejak dipilih menolak barisnya** saat Simpan dan
  Posting, termasuk stok yang sudah habis. Qty baru adalah angka mutlak, jadi selisihnya akan salah bila
  saldonya sudah berubah. User memuat ulang baris itu lewat *Pilih Stok*.
- Baris yang Qty Baru = Qty Lama boleh disimpan, tetapi tidak bergerak.
- Satu stok (lot · lokasi · status) sekali per dokumen.

### 3.5 Siklus

Dua pilihan, menunggu keputusan user (**OD-1**):

- **A (usulan):** Draft → **Posting** → Diposting, *Batalkan* Draft dengan
  alasan. Satu izin `STOCK_ADJUSTMENT_POST`. Cocok dengan "langsung adjust"
  dan dengan SAP MIGO / BC / Odoo *Apply*.
- **B:** tetap Ajukan → Setujui & Posting seperti P318, untuk pemisahan pembuat
  dan penyetuju.

### 3.6 Opname besar

Untuk sekarang tidak dibuat. Bila nanti dibutuhkan, opname besar menjadi menu
atau mode tersendiri (daftar hitung per gudang, P318 sekarang) di atas mesin
posting yang sama. **OD-2:** hapus *Muat Saldo* sekarang, atau simpan sebagai
mode *Opname* di menu yang sama?

## 4. Yang berubah bila disetujui

| Bagian | Sekarang (P318) | Konsep |
| --- | --- | --- |
| Isi baris | *Muat Saldo* seluruh gudang | *Pilih Stok* di dialog |
| Kolom | Buku · Fisik · Selisih · Nilai Lebih | Qty Lama · **Qty Baru** · Selisih · Nilai (rata-rata) |
| Sumber baris | semua bucket gudang | stock balance dengan qty > 0 |
| Nilai lebih saat Q = 0 | diketik user | tidak mungkin terjadi, kolom dihapus |
| Lot tanpa saldo | *Lot Ditemukan* | dihapus; lewat Penerimaan Lain-lain |
| Alasan | Catatan opsional | Alasan wajib |
| Siklus | Ajukan → Setujui & Posting | OD-1 |

Skema: `log_stock_adjustment_line.base_typed_amount` dibuang, `book_qty`
menjadi Qty Lama, `counted_qty` menjadi Qty Baru (nama kolom tetap). Bila OD-1
= A, enum `StockAdjustmentStatus` kehilangan `Submitted` / `Rejected` (data
lama dipindah ke Draft / Cancelled) dan izin `_SUBMIT` / `_APPROVE` diganti
`_POST`.

## 5. Keputusan terbuka

| # | Pertanyaan | Usulan |
| --- | --- | --- |
| OD-1 | Siklus | A: Draft → Posting, tanpa persetujuan |
| OD-2 | *Muat Saldo* / opname besar | Hapus sekarang; opname besar menjadi rencana sendiri saat dibutuhkan |
| OD-3 | Kelebihan saat Q = 0 | **Diputuskan user:** tidak ada — baris hanya dari stok qty > 0 |
| OD-4 | Lot yang belum tercatat di gudang | **Diputuskan user:** bukan tugas Stock Adjustment; lewat Penerimaan Lain-lain |
