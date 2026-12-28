# Closing Produksi: HPP Standar vs Aktual per Line

**Disepakati 23/12/2026 (P415, P416, W171). Tahap 1 dibangun 27/12/2026 (P425), tahap 2 dibangun 28/12/2026 (P426)**, tahap 3–4 belum (§7); yang ditunda ada di §8.
Dasarnya [Produksi Walet (Real).md](<Produksi Walet (Real).md>) §10; bentuk menunya mengikuti
Penutupan HPP Makloon (P403). Simulasi: artifact "Closing Biaya Produksi"
(<https://claude.ai/artifact/LMsnnNQ1fvJBu7n1HzM36S>), sumber di
`Script Penjelasan/Artifact Closing Produksi/`.

> **Ditahan user 28/12/2026 (P430).** Tahap 3–4 menunggu pilihan: per Line seperti di bawah, atau glondongan satu varians per bulan. Lihat `Line-Awal-Plan.md` §5.

## 1. Yang disepakati

| # | Keputusan |
| --- | --- |
| CP1 | Penutupan **per akhir bulan**, satu fiscal period satu penutupan. Bukan per partai |
| CP2 | Setiap Line punya **dua HPP per gram**: dari biaya standar dan dari biaya aktual, supaya selisihnya terlihat |
| CP3 | **Hasil** = barang yang sudah dikirim produksi lewat **Production Issue ke Finish Goods**, menurut tanggal Kirim. Belum diterima gudang pun sudah dianggap selesai. Satu Line dianggap satu satuan. Penjualan dan Delivery Note tidak dibaca |
| CP4 | **WIP dipisah**: barang yang belum jadi tetap di WIP dan tidak ditanggung hasil bulan itu |
| CP5 | Biaya aktual dibagi ke Line menurut **porsi biaya standar, untuk sementara**. Cara ini akan diganti, jadi disiapkan supaya mudah diganti (§5) |
| CP6 | Varians per Line saja, tidak per Unit |
| CP7 | **Satu-satunya jurnal adalah varians.** Nilai WIP, persediaan dan HPP yang sudah dijurnal tidak berubah |
| CP8 | Rate Standard Cost adalah **per gram yang masuk Unit**. Finance memberi angka akhirnya; cara menurunkannya di luar sistem |
| CP9 | Penutupan **tidak mengunci stok**. Tugasnya hanya membentuk varians dan menyelesaikan biaya bulan itu |
| CP10 | Barang yang menunggu QC atau masih di perjalanan **tidak menghalangi** penutupan |
| CP11 | **Akun biaya Produksi dan Makloon dipisah**, supaya biaya Makloon tidak masuk biaya aktual produksi |

## 2. Menu

ERP › Produksi › Biaya › **Penutupan Biaya Produksi**. Satu baris per fiscal period: Status,
Biaya Standar, Biaya Aktual, Varians, Journal. Membuka period menampilkan syarat penutupan,
**Alur Penutupan** (§4), jurnal yang akan dibuat, dan tab rinciannya. Period
yang masih berjalan menampilkan angka yang sama sebagai proyeksi.

## 3. Angka yang diambil dari tiap proses

Setiap dokumen produksi yang membebankan biaya menulis satu baris di
`connect_prd_posting_cost`: Unit, No. Stok, **Line**, partai, qty, rate, nilai, rework.
Closing hanya menjumlahkan baris itu; ia tidak membaca dokumen satu per satu dan tidak
menghitung ulang.

**Hanya proses pertama tiap Unit yang membebankan** (W161): qty yang masuk × rate Unit pada
rate version yang berlaku di tanggal posting.

| Proses | Kapan membebankan | Di routing sekarang |
| --- | --- | --- |
| Grading | Posting, bila proses pertama Unit | UGH, UPY, UDA, UDB, UBC |
| Assign | Posting, bila proses pertama | UPC, UPW, UC1, USR, UWP. Di UML tidak (proses ke-3) |
| Cabut | **Selesai**, per baris | UCL |
| Mixing | Posting | UML |
| Job Order | Tidak (proses ke-2 di UML) | |
| Packing | Posting | UP5 |
| QC Check, Push, BSTB, Mulai Proses | Tidak pernah | |
| Diulang setelah QC Balik | Membebankan lagi (`is_rework`) | |

Bahan penolong tidak masuk standar: nilainya masuk WIP sebesar moving average, bukan lewat akun
biaya, jadi di perhitungan ini ia bagian dari nilai bahan.

## 4. Alur Penutupan

Satu tabel yang mengalir dari atas ke bawah, satu kolom per Line dan satu Total. Setiap langkah
memakai hasil langkah sebelumnya.

| Langkah | Isi | Hasil langkah | Sumber |
| --- | --- | --- | --- |
| 1 · Bahan dipakai bulan ini | Bahan masuk + bahan penolong dipakai. **WIP awal tidak dipakai dulu** (user, 23/12/2026) | Total bahan dipakai | Stock Issue menurut tanggal Kirim |
| 2 · Biaya standar | Per Unit: gram masuk × rate | Total biaya standar `S_L` | `connect_prd_posting_cost` |
| 3 · Barang jadi | Total bahan + biaya standar − pemusnahan − BSTB Pengeluaran − yang belum jadi | Nilai dan qty barang jadi | Production Issue ke Finish Goods menurut tanggal Kirim, nilai dikunci saat itu |
| 4 · HPP standar | Nilai barang jadi ÷ qty | **HPP standar per gram** | |
| 5 · Biaya aktual | Per Jenis Biaya, dibagi ke Line (§5) | Total biaya aktual `A_L` | Debit bersih period pada akun Jenis Biaya |
| 6 · HPP aktual | (Nilai barang jadi − `S_L` + `A_L`) ÷ qty | **HPP aktual per gram** | |
| 7 · Varians | `A_L − S_L` = selisih HPP × qty | **Varians, menjadi jurnal** | |

Contoh sederhana:

| Langkah | | REG | MIE |
| --- | --- | --- | --- |
| 1 | Total bahan | 1.000.000 | 500.000 |
| 2 | Biaya standar | 260.000 | 130.000 |
| 3 | WIP akhir | (315.000) | 0 |
| | Nilai barang jadi | 945.000 | 630.000 |
| | Qty barang jadi | 600 gr | 400 gr |
| 4 | **HPP standar** | **1.575** | **1.575** |
| 5 | Biaya aktual | 320.000 | 160.000 |
| 6 | Nilai barang jadi (aktual) | 1.005.000 | 660.000 |
| | **HPP aktual** | **1.675** | **1.650** |
| 7 | Selisih per gram | 100 | 75 |
| | **Varians** | **60.000** | **30.000** |

- **Tanpa WIP awal, HPP dan varians tetap benar**, karena nilai dan qty barang jadi diambil dari
  Production Issue, bukan dihitung dari bahan. Baris *yang belum jadi* adalah sisanya, dan hanya
  dari bahan bulan ini. Bila barang jadi bulan ini banyak berasal dari bahan bulan lalu, baris itu
  menjadi negatif; itulah saatnya WIP awal ditampilkan.
- **Seluruh varians ditanggung barang jadi bulan itu**, tidak ada yang tinggal di WIP. Bulan
  dengan hasil sedikit dan WIP besar menunjukkan HPP aktual yang lebih jauh dari standar.
- **WIP akhir di sini tidak memuat barang Production Issue yang belum diterima gudang.** Akun WIP
  di General Ledger masih memuatnya sampai gudang Terima.
- **Line tanpa barang jadi** tetap mendapat varians, tetapi HPP-nya kosong.
- **Period dengan biaya tanpa standar sama sekali**: tidak ada dasar pembagian, jadi varians
  dijurnal satu baris tanpa Line.

## 5. Cara membagi biaya aktual (akan diganti)

`A_L = A × S_L ÷ S`, sisa pembulatan ke sisa pecahan terbesar. Ini **alokasi, bukan pengukuran**:
tagihan listrik atau gaji tidak menyebut Line. Selama caranya ini, persentase aktual di atas
standar selalu sama untuk semua Line, jadi belum menunjukkan Line mana yang boros.

Persiapannya, tidak lebih dari ini:

1. Pembagian ada di **satu fungsi** yang menerima total dan dasar tiap Line. HPP, varians dan
   jurnal hanya membaca hasilnya (`splitActual` di simulasi).
2. Penutupan **menyimpan dasar, porsi dan hasil tiap Line**, sehingga mengganti cara tidak
   mengubah period yang sudah ditutup.

Belum dibuat: pilihan cara di layar, atau cara berbeda per Jenis Biaya.

## 6. Penutupan

```
V > 0:  Dr Varians Produksi (satu baris per Line)  / Cr Biaya Produksi Dibebankan
V < 0:  Dr Biaya Produksi Dibebankan               / Cr Varians Produksi (per Line)
```

Jurnal bertanggal akhir period. Akunnya tetap satu; nama Line ada di keterangan baris.
Penutupan menyimpan `S`, `A`, `V` dan rincian per Line. Final.

**Syarat:** period sudah berakhir; period sebelumnya sudah ditutup; tidak ada Tagihan Biaya atau
jurnal biaya Draft; tidak ada Grading, Assign, Mixing, Packing Draft di period itu; akun sudah
di-mapping, dan keduanya bukan akun Jenis Biaya. Period tanpa produksi dan tanpa biaya tidak perlu
ditutup; period dengan gerakan tetapi tanpa biaya ditutup tanpa jurnal.

**Sesudahnya**, yang ditolak pada tanggal di period itu hanya dokumen produksi dan akun biaya
(Jenis Biaya, Biaya Produksi Dibebankan), karena keduanya mengubah varians yang sudah dijurnal.
Penjualan, penerimaan dan pergerakan stok lain tetap jalan, termasuk gudang menerima barang
Production Issue.

## 7. Tahap pembangunan

1. **Data per Line — dibangun 27/12/2026 (P425).** `connect_prd_issue_line.line_id`: Line setiap
   barang yang dikirim Production Issue. `connect_prd_posting.line_id` dan `base_aux_amount`: Line
   dokumen produksi dan bahan penolong yang dipakainya; pemusnahan (`base_scrap_amount`) ikut Line
   itu, karena satu dokumen hanya untuk satu Line (kini Cabut juga). Data lama diisi migrasi. Akun
   beban Makloon dipisah di `db:seed-accounts` / `db:seed-makloon`, dan satu akun ditolak bila
   sudah dipakai sisi lain (`cost-account.ts`, CP11).
2. **Tabel, perhitungan dan tutup period — dibangun 28/12/2026 (P426).** `prd_cost_close(_line, _cost)`,
   nomor `PBP/YYYY/MM/NNNN`. `production-close-shape.ts` berisi hitungannya (`splitActual` satu-satunya
   tempat cara membagi); `production-close.ts` membaca angka, menjalankan syarat dan menutup. Proyeksi
   dan tutup memakai fungsi yang sama; period yang sudah ditutup membaca angka yang disimpan. Stok
   tidak lagi dikunci, dan gudang tetap bisa Terima barang Production Issue bertanggal di period itu.
   Belum ada menunya: penutupan baru bisa dijalankan dari kode.
3. **Menu dan layarnya** (§2).
4. **Cek `db:reconcile` dan tes satu bulan penuh.**

Tutup Fiscal Year yang sekarang tertahan (P218) jadi bisa jalan sesudah tahap 3.

## 8. Ditunda

| # | Hal | Catatan |
| --- | --- | --- |
| Q4 | Rambang dan Finish Goods punya rate di Excel, tetapi tidak ada Unit-nya | Selama itu biayanya muncul sebagai varians |
| Q5 | S-MK menjadi Line sendiri? | Hanya data master |

**HPP per partai** (cara `HPPunit ws` di Excel) dibahas dan tidak diambil untuk sekarang.
