# HPP Akhir Bulan: Biaya Standar vs Aktual

> **Status:** usulan 29/12/2026, belum dibangun. **§1a sudah diputuskan user (P435)**; sisanya menunggu §10.
> Menjawab yang ditahan di `Closing-Produksi-Plan.md` (per Line atau glondongan) dan `Alur-Line-Produksi-Plan.md` §9 (HPP per line setelah ada Transfer Line).
> Angka nyata diambil dari `walet/costing rev.xlsx` dan `walet/costing semua.xlsx`, April 2026.

## 1. Kesimpulan

1. **Jurnalnya satu angka per bulan, rinciannya di laporan.** Varians total selalu `biaya aktual − biaya standar`, serinci apa pun pembagiannya. Jadi glondongan dan rinci tidak perlu dipilih salah satu.
2. **Bandingkan per Unit dulu, bukan per Line.** Gaji, orang dan listrik melekat pada Unit, sehingga di sana biaya aktual bisa diukur. Line, barang jadi dan partai lalu dihitung dari hasil per Unit.
3. **Varians dipecah dua: Belanja dan Volume.** Tanpa ini, bulan sepi selalu terlihat boros.
4. Rincian terdalam yang masih bermakna adalah **per partai**. Per No. Stok atau per keping hanya ketelitian semu.

## 1a. Yang sudah diputuskan (P435, 29/12/2026)

1. **Produksi hanya memakai rate Standard Cost.** Tidak ada harga pasar atau estimasi harga di proses mana pun; nilai hasil grading tetap dibagi menurut gram (W32).
2. Di akhir bulan biaya standar dibandingkan dengan biaya aktual. **Selisihnya adalah varians.**
3. **Varians hanya muncul di Laba Rugi** sebagai biaya bulan itu. Tidak dibebankan ke persediaan, WIP atau HPP barang mana pun.

HPP aktual per Line di dokumen ini karena itu **hanya angka laporan**, tidak pernah mengubah nilai barang.

## 2. Kenapa cara sekarang belum cukup

| # | Temuan | Akibat |
| --- | --- | --- |
| 1 | Biaya aktual dibagi menurut porsi standar (CP5) | Persentase varians semua Line selalu sama. Tidak terlihat siapa yang boros |
| 2 | Mesin closing (P426) dibuat sebelum ada line Persiapan dan Transfer Line (P433) | Diuji dengan alur baru: bahan REG terbaca 0, *belum jadi* minus Rp 274 juta, dan varians Persiapan tidak masuk HPP barang mana pun. **Total variansnya tetap benar, HPP per Line-nya tidak** |
| 3 | Rate Excel = biaya ÷ gram **barang jadi**; aplikasi mengalikannya dengan gram **yang masuk Unit** | Partai Reguler contoh: 40.000 g masuk, 28.841 g jadi. Rate Excel yang disalin mentah membebankan sampai **39% terlalu besar** di Unit awal (Indomie 47%, S-MK 22%) |
| 4 | Hasil pabrik naik turun antara 1,69 juta g (Januari) dan 2,50 juta g (Mei) | −20% sampai +17% dari rata-rata. Varians sebesar itu muncul walau pengeluaran tidak berubah |

## 3. Cara membandingkan

### 3.1 Standar

Finance mengisi **dua angka** per Unit, bukan rate jadi:

```
rate Unit = anggaran biaya sebulan ÷ gram normal yang MASUK Unit sebulan
```

*Gram normal* adalah kapasitas wajar, misalnya rata-rata 12 bulan, bukan bulan lalu. Pembebanan harian tidak berubah: gram masuk × rate.

### 3.2 Aktual per Unit

Setiap akun biaya punya satu **dasar pembagian**. Tiap bulan Finance mengisi dasar itu per Unit; sistem membagi saldo akunnya.

| Dasar | Akun | Porsi biaya, April | Sifat |
| --- | --- | ---: | --- |
| **Upah** | Upah langsung | 64,0% | Terukur; rekap HR sudah per unit |
| **Orang** | BPJS, asuransi, seragam, kantin | 12,9% | Pendekatan yang baik |
| **kWh** | Listrik, penyusutan panel surya | 2,9% | Pendekatan yang baik |
| **Luas** | Gedung, kebersihan | 4,6% | Pendekatan yang baik |
| **Bersama** | Lab, QMS, PPIC, alat | 15,5% | Alokasi, menurut biaya standar Unit |

Total Rp 2,48 miliar tanpa Home Industri. Jadi **84% biaya aktual punya hubungan nyata dengan Unit-nya**.

- Isian adalah **bobot**, bukan jumlah yang harus sama dengan buku besar. Selisih kecil rekap HR dan akun gaji (April ±Rp 6 juta) tidak menahan penutupan.
- Excel membagi biaya bersama rata per unit, sehingga Rambang (3 orang) menanggung sama dengan Cabut (356 orang). Usulan ini tidak mengikutinya.
- **Standar dan aktual harus memakai dasar yang sama.** Bila berbeda, selisihnya hanya beda cara hitung.

### 3.3 Varians per Unit

| Varians | Rumus | Yang ditanya |
| --- | --- | --- |
| **Belanja** | Aktual − Anggaran | Finance dan kepala unit: kenapa pengeluaran lebih besar? |
| **Volume** | Anggaran − Standar | PPIC: kenapa gram yang masuk di bawah normal? |
| **Total** | Aktual − Standar | Angka yang dijurnal |

**Kerja ulang** (Balik QC) ditampilkan di sampingnya. Ia membebankan rate dua kali, jadi menaikkan HPP dan justru mengecilkan varians. Tanpa baris ini, unit yang banyak mengulang terlihat hemat. Datanya sudah ada (`is_rework`).

### 3.4 Dari Unit ke Line, barang jadi dan partai

```
indeks Unit = aktual Unit ÷ standar Unit
aktual sebuah Line atau partai = jumlah (standarnya di tiap Unit × indeks Unit itu)
```

Setiap biaya standar sudah tercatat dengan Unit, Line dan partainya, jadi tidak ada isian tambahan.

**Transfer Line hanya memindahkan barang, sama seperti pindah Unit biasa** (user, 29/12/2026): tidak ada biaya dan tidak ada jurnal di sana. Fokus pembahasan sekarang **Reguler**, dibaca sebagai satu jalur dari Grading Halus sampai Packing 95. Stock Issue hanya mengenal line Persiapan, jadi bahan dihitung untuk seluruh jalur; barang yang belum ditransfer adalah WIP seperti di Unit lain. Selama hanya Reguler yang berjalan, HPP-nya = nilai ÷ gram Production Issue, dan totalnya sudah benar tanpa data tambahan. Uraian per line di bawah berlaku nanti bila line lain ikut berjalan.

**Line Persiapan** diperlakukan sebagai pemasok bagi Reguler, Indomie dan SMK: hasilnya adalah barang yang keluar lewat Transfer Line, dan itu menjadi bahan ketiganya. Barang membawa bahan dan biaya standarnya, tanpa jurnal. Varians Persiapan tetap satu angka di Laba Rugi; di laporan ia dirinci ke line tujuan menurut biaya proses yang terbawa barangnya. Barang yang belum ditransfer tetap WIP Persiapan.

**HPP dipisah menjadi bahan dan konversi.** Hanya konversi yang punya standar dan aktual:

```
HPP standar = bahan + konversi standar
HPP aktual  = bahan + konversi standar × indeks Line
```

Bahan sudah bernilai aktual sejak masuk (moving average). Naik turunnya dibaca dari **rendemen**: gram jadi ÷ gram masuk.

## 4. Contoh angka

Tiga Unit. UGH di line Persiapan; UCL dan UMD di Reguler dan Indomie. Angka karangan, dalam ribu rupiah.

**Per Unit**

| | UGH | UCL | UMD | Total |
| --- | ---: | ---: | ---: | ---: |
| Anggaran | 60.000 | 240.000 | 60.000 | 360.000 |
| Gram normal | 100.000 | 80.000 | 60.000 | |
| Rate per gram (Rp) | 600 | 3.000 | 1.000 | |
| Gram masuk bulan ini | 90.000 | 70.000 | 54.000 | |
| **Standar** | 54.000 | 210.000 | 54.000 | **318.000** |
| **Aktual** | 55.189 | 224.623 | 60.189 | **340.000** |
| Belanja | (4.811) | (15.377) | 189 | (20.000) |
| Volume | 6.000 | 30.000 | 6.000 | 42.000 |
| **Varians** | 1.189 | 14.623 | 6.189 | **22.000** |
| Indeks | 1,022 | 1,070 | 1,115 | |

Varians Rp 22 juta terlihat seperti pemborosan. Sebenarnya pengeluaran **Rp 20 juta di bawah anggaran**; penyebabnya gram yang masuk kurang.

**Per gram barang jadi**

| Rp per gram | Reguler | Indomie |
| --- | ---: | ---: |
| Bahan | 10.000 | 7.000 |
| Konversi standar | 4.333 | 5.000 |
| **HPP standar** | **14.333** | **12.000** |
| Konversi aktual | 4.642 | 5.343 |
| **HPP aktual** | **14.642** | **12.343** |

**Kecocokan ke jurnal:** Rp 16,1 juta varians melekat pada barang yang jadi bulan ini dan Rp 5,9 juta pada barang yang belum jadi. Jumlahnya tepat Rp 22 juta. Baris kedua ini mencegah barang jadi menanggung varians barang yang masih di WIP.

## 5. Penutupan

**Urutan tiap bulan**

1. Semua biaya bulan itu dibukukan. Tagihan yang belum datang, seperti listrik, dicatat sebagai perkiraan.
2. Finance mengisi dasar pembagian per Unit.
3. Finance membuka proyeksi: varians per Unit, HPP per Line, rendemen, kerja ulang.
4. Bila wajar, period ditutup.

**Jurnal, satu untuk satu bulan**

```
Dr Varians Produksi          22.000.000
   Cr Biaya Produksi Dibebankan          22.000.000
```

- WIP, persediaan dan HPP yang sudah dijurnal tidak diubah (CP7 tetap). Di Laba Rugi, HPP aktual = HPP penjualan + Varians Produksi.
- Rincian per Unit, Line dan barang jadi **disimpan bersama penutupan**, sehingga tidak berubah bila cara membagi diganti.
- Syarat penutupan sama seperti sekarang, ditambah satu: dasar pembagian sudah terisi untuk akun yang ada saldonya.

**Catatan:** PSAK 202 (dulu PSAK 14) membolehkan biaya standar selama mendekati aktual. Karena varians tidak pernah masuk persediaan (P435), yang menjaga syarat itu adalah rate yang diperbarui bila variansnya terus besar.

## 6. Sampai mana rinciannya, dan apa syaratnya

| Tingkat | Yang terjawab | Yang harus dipenuhi | Saran |
| --- | --- | --- | --- |
| 1 · Pabrik | Total varians bulan ini | Tidak ada; mesinnya sudah dibangun, tinggal menu | Ya |
| 2 · **Unit** | Unit mana yang boros | Dasar pembagian tiap bulan | **Ya** |
| 3 · Belanja dan Volume | Boros, atau hanya sepi | Anggaran dan gram normal per Unit, sekali setahun | **Ya** |
| 4 · **Line dan barang jadi** | HPP bahan dan konversi, standar dan aktual | Tidak ada isian; perlu kolom biaya proses di buku produksi | **Ya** |
| 5 · **Partai** | Partai mana yang mahal, rendemennya | Tidak ada isian; hanya laporan | Ya, setelah 4 |
| 6 · Jenis bulu di Cabut | Bulu berat lebih mahal dari bulu ringan | Uji waktu per jenis dan rate per jenis | Nanti, hanya Cabut |
| 7 · Karyawan, jam, No. Stok | | Catatan jam yang disiplin per orang | Tidak |

**Batasnya:**

- Dalam satu Unit, semua gram dianggap sama beratnya dikerjakan. Ini paling terasa di Cabut, yang memegang **59% upah langsung**. Karena itu tingkat 6 hanya layak untuk Cabut.
- Partai yang tercampur di Packing hanya punya HPP rata-rata campurannya. HPP per partai tepat sampai Barcoding.
- Partai yang melewati dua bulan memakai indeks bulan masing-masing.

## 7. Yang perlu kamu penuhi

**Sekali di awal**

| Pekerjaan | Pemilik |
| --- | --- |
| Menetapkan dasar pembagian tiap akun biaya | Finance |
| Anggaran dan gram normal **masuk** per Unit. Rate Excel tidak bisa disalin | Finance, PPIC |
| Luas per Unit; sudah ada di Excel | Finance |
| Menyamakan Unit HR dengan Unit aplikasi. HR belum memisah Penyebaran, Dry A, Dry B dan Barcoding | HR |

Unit tanpa rekap gaji sendiri diberi rate 0, dan biayanya ditanggung Unit induknya. Contohnya Dry B ikut Moulding. **Dry A sebaiknya dipisah**, karena Indomie melewati Dry A tetapi tidak melewati Moulding.

**Setiap bulan**

| Pekerjaan | Beban |
| --- | --- |
| Upah dan jumlah orang per Unit | Dua kolom, ±13 baris, disalin dari rekap HR |
| kWh dan luas | Terbawa dari bulan lalu, diubah bila perlu |
| Membukukan semua biaya sebelum tutup | Perkiraan untuk tagihan yang terlambat |
| **THR dicicil 1/12 tiap bulan** | Satu jurnal. Tanpa ini Maret terlihat meledak: THR Rp 919 juta dibanding gaji Rp 1.284 juta |

**Disiplin yang tidak bisa diganti sistem:** semua barang yang masuk Unit tercatat pada bulannya, dan bahan penolong hanya lewat stok, tidak lewat akun biaya. Bila dilanggar, biayanya muncul sebagai varians.

## 8. Home Industri: risiko terbesar

April, Home Industri **Rp 3,67 miliar dari Rp 6,15 miliar** biaya yang dihitung Excel, atau 60%. Catatan Excel menyebut semuanya untuk Reguler, tetapi rate-nya disebar juga ke S-MK dan Indomie, ±Rp 1.500 per gram.

| Pilihan | Akibat |
| --- | --- |
| **A. Tetap di luar sistem** | Biayanya harus di akun terpisah, bukan akun Jenis Biaya produksi. Bila tidak, seluruhnya menjadi varians |
| **B. Menjadi Unit sendiri** | Tarif borongan (cabut Rp 1.050, cetak mangkok Rp 1.300 per gram) menjadi rate-nya, sehingga aktual hampir sama dengan standar dan melekat tepat ke Reguler |

Saran: A sekarang, B saat Home Industri dibangun. HPP Reguler belum lengkap sampai B jalan.

## 9. Yang dibangun

| Tahap | Isi | Membuka tingkat |
| --- | --- | --- |
| **1** | Kolom **biaya proses** di buku produksi, terbawa bersama nilai; ikut di Production Issue; Transfer Line dikabarkan ke ERP lewat tabel `connect_` | Dasar untuk 4 dan 5 |
| **2** | Dasar pembagian di Jenis Biaya, satu tabel isian per period, anggaran dan gram normal di Standard Cost, penutupan per Unit, menu dan layarnya | 1, 2, 3, 4 |
| **3** | Laporan HPP per partai dan rendemen | 5 |
| **4** | Cek `db:reconcile` dan tes satu bulan penuh | |

**Tahap 1 sebaiknya sebelum produksi sungguhan dimulai.** Barang yang masuk sebelum kolom itu ada tidak bisa dipisah bahan dan konversinya. Data produksi baru dibersihkan untuk P433, jadi sekarang paling murah.

Tidak perlu: Cost Center di jurnal, akun varians per Line, atau revaluasi stok.

## 10. Keputusan yang diminta

| # | Pertanyaan | Saran |
| --- | --- | --- |
| H1 | Varians dijurnal satu baris per bulan, rinciannya disimpan di penutupan? Bahwa ia hanya masuk Laba Rugi sudah diputuskan (P435) | Ya. Mengubah P415 (satu baris per Line) |
| H2 | Aktual dibagi per Unit memakai dasar pembagian? | Ya. Mengganti CP5 dan CP6 |
| H3 | Rate diturunkan dari anggaran ÷ gram normal masuk? | Ya. Mengubah CP8 |
| H4 | Cleaning dipisah per Line, seperti HR memisah *Noodle* dan *Reguler*? | Ya, bila orangnya memang berbeda. Hanya data master: Unit dan routing baru |
| H5 | Home Industri | A sekarang, B nanti |
