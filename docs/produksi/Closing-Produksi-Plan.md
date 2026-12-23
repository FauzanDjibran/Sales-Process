# Closing Produksi: HPP Standar vs Aktual per Line

**Arah disepakati 23/12/2026 (P415, W171), belum dibangun**; yang masih terbuka ada di §8.
Dasarnya [Produksi Walet (Real).md](<Produksi Walet (Real).md>) §10; bentuk menunya mengikuti
Penutupan HPP Makloon (P403). Simulasi: artifact "Closing Biaya Produksi"
(<https://claude.ai/artifact/LMsnnNQ1fvJBu7n1HzM36S>), sumber di
`Script Penjelasan/Artifact Closing Produksi/`.

## 1. Yang disepakati

| # | Keputusan |
| --- | --- |
| CP1 | Penutupan **per akhir bulan**, satu fiscal period satu penutupan. Bukan per partai |
| CP2 | Setiap Line punya **dua HPP per gram**: dari biaya standar dan dari biaya aktual, supaya selisihnya terlihat |
| CP3 | **Hasil** = barang yang kembali dari produksi dan sudah diterima gudang (BSTB ke Finish Goods). Satu Line dianggap satu satuan. Penjualan dan Delivery Note tidak dibaca |
| CP4 | **WIP dipisah**: barang yang belum jadi tetap di WIP dan tidak ditanggung hasil bulan itu |
| CP5 | Biaya aktual dibagi ke Line menurut **porsi biaya standar, untuk sementara**. Cara ini akan diganti, jadi disiapkan supaya mudah diganti (§5) |
| CP6 | Varians per Line saja, tidak per Unit |
| CP7 | **Satu-satunya jurnal adalah varians.** Nilai WIP, persediaan dan HPP yang sudah dijurnal tidak berubah |
| CP8 | Rate Standard Cost adalah **per gram yang masuk Unit**. Finance memberi angka akhirnya; cara menurunkannya di luar sistem |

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
| Qty hasil | Qty BSTB ke Finish Goods yang diterima di period itu | Stock Receipt dari produksi |
| **HPP standar** | (nilai bahan + `S_L`) ÷ qty hasil | Sama dengan nilai per gram barang yang masuk gudang |
| **HPP aktual** | (nilai bahan + `A_L`) ÷ qty hasil | Angka pembanding, tidak dibukukan |
| **Varians** `V_L` | `A_L − S_L` | |

- **Alat cek:** (HPP aktual − HPP standar) × qty hasil = `V_L`.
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
Penutupan menyimpan `S`, `A`, `V` dan rincian per Line, lalu mengunci period. Final.

## 7. Yang akan dibangun

`prd_cost_close` + rincian per Line (migrasi, DBML), menu di atas, satu fungsi hitung untuk
proyeksi dan tutup (`accountNetMovements`, `costPoolAccountIds` sudah ada), kunci period
(`period-lock.ts` sudah ada), cek `db:reconcile`, tes. Tutup Fiscal Year yang sekarang tertahan
(P218) jadi bisa jalan.

## 8. Yang masih terbuka

| # | Pertanyaan | Usulan |
| --- | --- | --- |
| Q1 | Closing juga mengunci stok (penjualan, penerimaan)? Kunci yang ada sekarang ikut menolak pergerakan stok | **Tidak**, cukup produksi dan akun biaya |
| Q2 | Checklist W90 menolak juga barang menunggu QC dan BSTB yang belum Terima | **Longgarkan**: barang itu masih WIP dan sudah dipisah |
| Q3 | Pisahkan akun biaya Produksi dan Makloon? Seed Makloon memakai akun beban yang sama, jadi biayanya ikut masuk `A` | **Ya** |
| Q4 | Rambang dan Finish Goods punya rate di Excel, tetapi tidak ada Unit-nya. Biayanya akan selalu muncul sebagai varians | Buat Unit, atau gabungkan ke rate Unit lain |
| Q5 | S-MK menjadi Line sendiri? | Ya, bila HPP-nya ingin dilihat terpisah |

**HPP per partai** (cara `HPPunit ws` di Excel) dibahas dan tidak diambil untuk sekarang.
