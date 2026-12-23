# Closing Produksi: HPP Standar vs Aktual per Line

**Disepakati 23/12/2026 (P415, P416, W171), belum dibangun**; yang ditunda ada di §8.
Dasarnya [Produksi Walet (Real).md](<Produksi Walet (Real).md>) §10; bentuk menunya mengikuti
Penutupan HPP Makloon (P403). Simulasi: artifact "Closing Biaya Produksi"
(<https://claude.ai/artifact/LMsnnNQ1fvJBu7n1HzM36S>), sumber di
`Script Penjelasan/Artifact Closing Produksi/`.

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
**HPP per Gram tiap Line**, Alur Penutupan, jurnal yang akan dibuat, dan tab rinciannya. Period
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

## 4. Perhitungan

> **HPP per gram = (nilai bahan + nilai biaya) ÷ qty hasil**

| Angka per Line | Rumus | Sumber |
| --- | --- | --- |
| Nilai bahan | WIP awal + bahan masuk − pemusnahan − WIP akhir | Buku produksi, Line dari No. Stok |
| Biaya standar `S_L` | Σ `base_process_amount` yang posting-nya di period itu | `connect_prd_posting_cost` |
| Biaya aktual `A_L` | `A` dibagi menurut cara di §5 | `A` = debit bersih period pada akun Jenis Biaya (Tagihan Biaya dan jurnal manual) |
| Qty hasil | Σ `base_qty` Production Issue ke Finish Goods yang Kirim-nya di period itu | `connect_prd_issue_line` |
| Nilai hasil | Σ `base_cost_amount` baris yang sama, dikunci saat Kirim | `connect_prd_issue_line` |
| **HPP standar** | (nilai bahan + `S_L`) ÷ qty hasil | Sama dengan nilai hasil ÷ qty hasil |
| **HPP aktual** | (nilai bahan + `A_L`) ÷ qty hasil | Angka pembanding, tidak dibukukan |
| **Varians** `V_L` | `A_L − S_L` | |

- **Alat cek:** (HPP aktual − HPP standar) × qty hasil = `V_L`.
- **WIP akhir di sini tidak memuat barang Production Issue yang belum diterima gudang**, karena
  sudah dihitung sebagai hasil. Akun WIP di General Ledger masih memuatnya sampai gudang Terima,
  jadi keduanya berbeda sebesar barang di perjalanan itu.
- BSTB Pengeluaran bukan hasil: nilainya dikurangkan dari nilai bahan, seperti pemusnahan.
- **Jalan pintas yang sama hasilnya:** nilai bahan = nilai hasil − `S_L`, dan HPP aktual =
  (nilai hasil + `V_L`) ÷ qty hasil. Penutupan cukup membaca salinan `connect_`, tanpa menghitung
  WIP. Arus WIP tinggal menjadi rincian untuk dicocokkan.
- Bila hasil sebulan jauh lebih kecil daripada yang diproses, baris nilai bahan bisa menjadi
  negatif. HPP standarnya tetap benar.
- **WIP akhir adalah gabungan bahan dan biaya**, karena buku tidak menyimpannya terpisah.
  Seluruhnya dikurangkan di baris nilai bahan. HPP per gramnya benar, tetapi rincian bahan dan
  biayanya bukan pemisahan murni.
- **Seluruh varians ditanggung hasil bulan itu**, tidak ada yang tinggal di WIP. Bulan dengan
  hasil sedikit dan WIP besar menunjukkan HPP aktual yang lebih jauh dari standar.
- **Line tanpa hasil** tetap mendapat varians, tetapi HPP-nya kosong.
- **Period dengan biaya tanpa standar sama sekali**: tidak ada dasar pembagian, jadi varians
  dijurnal satu baris tanpa Line.

Contoh sederhana:

| | REG standar | REG aktual | MIE standar | MIE aktual |
| --- | --- | --- | --- | --- |
| WIP awal + bahan masuk | 1.000.000 | 1.000.000 | 500.000 | 500.000 |
| WIP akhir | (315.000) | (315.000) | 0 | 0 |
| Nilai bahan | 685.000 | 685.000 | 500.000 | 500.000 |
| Nilai biaya | 260.000 | 320.000 | 130.000 | 160.000 |
| Qty hasil | 600 gr | 600 gr | 400 gr | 400 gr |
| **HPP per gram** | **1.575** | **1.675** | **1.575** | **1.650** |
| Varians | | 60.000 | | 30.000 |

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
di-mapping.

**Sesudahnya**, yang ditolak pada tanggal di period itu hanya dokumen produksi dan akun biaya
(Jenis Biaya, Biaya Produksi Dibebankan), karena keduanya mengubah varians yang sudah dijurnal.
Penjualan, penerimaan dan pergerakan stok lain tetap jalan, termasuk gudang menerima barang
Production Issue.

## 7. Yang akan dibangun

`prd_cost_close` + rincian per Line (migrasi, DBML), menu di atas, satu fungsi hitung untuk
proyeksi dan tutup (`accountNetMovements`, `costPoolAccountIds` sudah ada), cek
`db:reconcile`, tes. Yang harus ikut diubah:

- `inventory.ts` memanggil `costedPeriodRefusal` di dua tempat, jadi period yang ditutup kini
  mengunci stok. Keduanya dilepas (CP9).
- Terima gudang atas Production Issue mengeluarkan barang dari buku produksi, dan buku itu menolak
  period yang sudah ditutup. Gerakan ini dikecualikan, karena hasilnya sudah dihitung saat Kirim.
- `connect_prd_issue_line` mendapat `line_id`.
- Akun beban sendiri untuk Jenis Biaya Makloon di `db:seed-accounts` dan `db:seed-makloon`; satu
  akun tidak boleh dipakai Jenis Biaya Produksi dan Makloon sekaligus (CP11).

Tutup Fiscal Year yang sekarang tertahan
(P218) jadi bisa jalan.

## 8. Ditunda

| # | Hal | Catatan |
| --- | --- | --- |
| Q4 | Rambang dan Finish Goods punya rate di Excel, tetapi tidak ada Unit-nya | Selama itu biayanya muncul sebagai varians |
| Q5 | S-MK menjadi Line sendiri? | Hanya data master |

**HPP per partai** (cara `HPPunit ws` di Excel) dibahas dan tidak diambil untuk sekarang.
