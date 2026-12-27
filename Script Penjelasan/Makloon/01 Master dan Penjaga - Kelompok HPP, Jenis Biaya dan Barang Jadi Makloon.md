# Master dan penjaga — Kelompok HPP, Jenis Biaya dan Barang Jadi Makloon

Aturan: P390, P398, M5–M7, M15–M20. Diuji `tests/makloon-guard.test.ts`.

## 1. Kelompok HPP Makloon (`mkl_hpp_group`)

Menu Makloon › Master › Kelompok HPP Makloon. Kode `mhg.NNNN`.

| Isian | Aturan |
| --- | --- |
| Label, Nama | bebas |
| **Satuan** | satu satuan per kelompok (M6); terkunci setelah ada Penerimaan Barang Jadi yang diterima |
| **Account WIP** | tempat nilai bahan yang dipakai menunggu sampai Penutupan |
| **Account HPP** | tempat HPP kelompok saat Penutupan |
| Status | aktif / nonaktif; tidak bisa dinonaktifkan selama Item aktif memakainya |

Akun harus postable, daun, aktif dan tidak mewajibkan Partner; WIP dan HPP satu kelompok berbeda.
Akun Persediaan **tidak** di sini: diambil dari Kategori Item barang jadinya (M20), supaya Nilai
Persediaan cocok dengan General Ledger.

Contoh awal dari seed: **MKL** (Makloon) dan **NMK** (Non Makloon), PCS.

## 2. Jenis Biaya Makloon (`mkl_cost_type`)

Menu Makloon › Master › Jenis Biaya Makloon. Kode `mct.NNNN`. Master sendiri, terpisah dari Jenis
Biaya Costing Walet (M7).

| Isian | Aturan |
| --- | --- |
| Label, Nama | mis. GAJI — Gaji Produksi, LISTRIK — Listrik Pabrik |
| **Account Beban** | terkunci setelah dipilih; postable, daun, aktif, tanpa Partner, dan belum dipakai Jenis Biaya Produksi (P425) |

Akun yang dipakai Makloon tidak bisa dinonaktifkan. Akun beban tetap memperlihatkan biaya aktual di
Laba Rugi; Penutupan memindahkannya ke persediaan lewat kontra *BOP Makloon Dibebankan* (script 03).

## 3. Tab *Makloon* di Item

Form Item mendapat tab **Makloon**, hanya untuk Barang dengan Kelola Stok:

- **Barang Jadi Makloon** (`m_item.is_makloon_fg`): nilai Item ini hanya dibentuk Penutupan.
- **Kelompok HPP Makloon** (`mkl_hpp_group_id`): wajib bila dicentang; Satuan Dasar Item harus sama
  dengan satuan kelompok. CHECK di database: keduanya terisi atau keduanya kosong.
- Centang dan kelompok **terkunci** setelah Item punya pergerakan stok.

Disimpan di `m_item`, bukan tabel `mkl_`, karena penjaga di `inventory.ts` (kernel bersama) dan dokumen
lain boleh membaca master Item tetapi tidak boleh membaca tabel `mkl_`.

## 4. Penjaga nilai barang jadi

Barang jadi Makloon memakai stock ledger biasa (P120): qty per gudang · lokasi · lot · status, dan satu
pool Q dan V per item. Yang berbeda hanya cara nilainya bergerak.

| Kejadian | Qty pool | Nilai pool | Jurnal |
| --- | --- | --- | --- |
| Penerimaan Barang Jadi | + qty | + 0 | tidak ada |
| Delivery Note (`sales_delivery`, `return_redelivery`) | − qty | − 0 | tidak ada |
| Receipt Note `sales_return` | + qty | + 0 | tidak ada (persediaan) |
| Transfer Kirim / Terima | tetap | tetap | tidak ada |
| Penutupan: revaluasi | tetap | + biaya produksi item | Dr Persediaan / Cr WIP · Cr BOP Dibebankan |
| Penutupan: HPP | tetap | − HPP | Dr HPP / Cr Persediaan |

**Mengapa Delivery Note tidak melepas nilai** (M18): aturan stock ledger biasa melepas round(V × q ÷ Q).
Di tengah bulan itu berarti rata-rata **bulan lalu**, padahal biaya bulan ini belum diketahui.
Akunting meminta HPP dihitung sekali di akhir bulan dari rata-rata yang sudah memuat biaya bulan itu.
Ini pengecualian lokal atas `inventory/stock-books` (jawaban D, dicatat di `KNOWLEDGE.md`).

Di kode (`inventory.ts`):

| Jalur | Penjaga |
| --- | --- |
| `issueStock` | barang jadi Makloon selalu melepas nilai 0 |
| `receiveStock` | menolak nilai selain 0 (atau nilai yang dibawa transfer) |
| `revaluePool` | hanya dengan izin Penutupan (`makloonClose`); boleh pada pool berqty 0 (P398) |
| `assertMakloonPoolsEmptied` | di akhir Penutupan: pool berqty 0 harus bernilai 0, kalau tidak seluruh Penutupan batal |
| Stock Issue, Stock Adjustment, Stock Revaluation | ditolak (`MAKLOON_GOODS_REFUSED`), pemilihnya tidak menawarkan |
| Stock Receipt Lain-lain, Receipt Note pembelian, `db:stock-inject` bernilai | ditolak: nilai hanya dari Penutupan |

### 4.1 Pool kosong yang masih bernilai (P398)

Karena Delivery Note melepas 0, pool yang qty-nya habis di bulan berjalan masih memegang nilai bulan
lalu: nilai barang yang sudah terjual, menunggu Penutupan. Contoh: awal 10 · 100, hasil 10 · 0, terjual
20 → pool 0 · 100; Penutupan merevaluasi + biaya 100 → 0 · 200; HPP 200 → 0 · 0.

### 4.2 Contoh pool FG-A di cerita

| Kejadian | Qty | Nilai |
| --- | ---: | ---: |
| Juni: terima 100 | 100 | 0 |
| Juni: Delivery Note 40 | 60 | 0 |
| Penutupan Juni: revaluasi + 450.000 | 60 | 450.000 |
| Penutupan Juni: HPP − 180.000 | 60 | 270.000 |
| Juli: terima 40 | 100 | 270.000 |
| Juli: Delivery Note 50 | 50 | 270.000 |
| Penutupan Juli: revaluasi + 250.000 | 50 | 520.000 |
| Penutupan Juli: HPP − 260.000 | 50 | 260.000 |

Di tengah bulan Nilai Persediaan memperlihatkan nilai setelah Penutupan bulan lalu; rata-rata V ÷ Q di
tengah bulan tidak bermakna dan tidak pernah dipakai menghitung.

## 5. Ke depan (P399, P402, belum dibangun)

Keputusan P399 akan memperlakukan **semua barang jadi** seperti ini, bukan hanya Makloon: makloon dan
non-makloon hanya label pada satu proses. Penutupan membaca qty terjual bersih = `sales_delivery` +
`return_redelivery` − Receipt Note `sales_return` (SR30); bagian ini sudah berlaku untuk barang jadi
Makloon.
