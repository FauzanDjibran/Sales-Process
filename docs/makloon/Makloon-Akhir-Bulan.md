# Makloon — Pemakaian, Biaya, Persediaan dan HPP per Fiscal Period

> Analisa modul Makloon, 07/12/2026; penutupan direvisi setelah konsultasi
> dengan akunting kantor (M16–M20). **Belum dibangun.** Tidak mengubah apa pun
> yang sudah ada (Walet, aplikasi Produksi, Costing). Keputusan user ada di §2;
> yang masih terbuka di §11. Setelah disetujui, isinya menjadi keputusan P3xx
> di `Claude-ERP.md` §12.

---

## 1. Tujuan

Satu aplikasi melayani dua cara produksi. Walet tetap di aplikasi Produksi
(Unit, Workspace, standard cost). **Makloon adalah modul di dalam ERP**, berdiri
sendiri, dengan logika yang jauh lebih sederhana:

1. **Pemakaian** — bahan keluar dari gudang dan langsung menjadi WIP. Bahan itu
   habis terpakai. Tidak ada barang yang berpindah ke tempat produksi, dan
   tidak ada hasil yang lahir di sana.
2. **Tagihan Biaya Makloon** — semua biaya produksi (BOP) dicatat lewat menu ini
   dan menghasilkan tagihan yang dibayar lewat Kas & Bank.
3. **Penerimaan Barang Jadi** — barang jadi masuk gudang tiap hari dengan
   **kuantitas saja, nilai 0**.
4. **Penjualan** — Surat Jalan mengeluarkan barang jadi makloon **tanpa journal**
   (M18).
5. **Penutupan HPP Makloon per fiscal period** — mengalir dalam dua langkah:
   biaya produksi bulan itu **menjadi nilai persediaan** barang jadi
   (revaluasi), lalu **barang yang terjual dinilai dengan rata-rata baru** dan
   menjadi HPP. Hasilnya: *"Fiscal period ini: biaya produksi sekian, barang jadi
   sekian; terjual sekian, HPP sekian; persediaan akhir sekian"*, per kelompok
   HPP (Makloon, Non Makloon).

---

## 2. Keputusan user

| # | Keputusan |
| --- | --- |
| M1 | **Seluruh biaya produksi fiscal period dibebankan ke barang jadi period itu.** Tidak ada WIP akhir. *Diubah oleh M16:* biaya itu menjadi nilai persediaan, bukan langsung HPP. *Diubah oleh M22:* bahan yang belum terpakai terbawa sebagai WIP; BOP tetap habis tiap period |
| M2 | **Fiscal period adalah penanda bulan.** Penutupan, laporan dan penguncian semuanya per `acc_fiscal_period` |
| M3 | **Tabel berawalan `mkl_`** (jawaban **A** pada cek deviasi `engineering/code-conventions` — awalan modul, seperti `sal_`, `pur_`, `prd_`) |
| M4 | **BOP hanya lewat Tagihan Biaya Makloon.** Gaji, listrik dan biaya lain dicatat dan dibayar lewat menu ini. *Diubah oleh M21:* juga lewat Pengeluaran Biaya untuk biaya yang dibayar langsung |
| M5 | **Bahan milik kelompoknya; BOP dibagi menurut qty barang jadi** tiap kelompok dalam fiscal period |
| M6 | **Satu satuan per kelompok HPP** |
| M7 | **Jenis Biaya Makloon adalah master sendiri** di modul Makloon (`mkl_cost_type`), terpisah dari Jenis Biaya Costing Walet |
| M8 | **Tagihan menghasilkan hutang yang bisa dibayar, tanpa AP item.** Tagihan menyimpan sendiri berapa yang sudah dibayar, seperti Tagihan Biaya Produksi (P202) |
| M9 | **Biaya non-kas** (penyusutan dan sejenisnya, §8) **ditahan**: belum masuk HPP Makloon sampai diputuskan |
| M10 | **Gaji dicatat gelondongan**: satu baris per Jenis Biaya, tanpa rincian per karyawan |
| M11 | **Setiap fiscal period selalu punya barang jadi.** Period tanpa barang jadi dianggap tidak terjadi; penutupan menolaknya (§4.5) |
| M12 | **Nama modul *Makloon***, sama dengan seed demo `db:seed-makloon`; tabel tetap berawalan `mkl_` |
| M13 | **Menu Pembebanan Biaya Makloon dicatat (§8.1), belum diimplementasikan** |
| M14 | **Tagihan Biaya Makloon tidak punya Partner sama sekali.** Ia langsung menjadi biaya; pihak eksternalnya tidak perlu dijadikan Supplier. Pengeluaran yang membayarnya juga tanpa Partner |
| M15 | **Item mendapat tab *Makloon*** (seperti tab Timbangan): centang *Barang Jadi Makloon*, lalu bila dicentang pilih Kelompok HPP. *Diubah oleh M16:* centang itu tidak lagi mengunci nilai 0, tetapi menyatakan bahwa nilainya hanya dibentuk oleh Penutupan |
| M16 | **Penutupan mengalir: biaya produksi → persediaan → HPP** (akunting kantor, 07/12/2026). Biaya produksi kelompok masuk dulu ke nilai persediaan barang jadinya (revaluasi). Baru dari rata-rata baru itu, barang yang terjual dinilai menjadi HPP. Sisanya tetap persediaan dan terbawa ke bulan berikutnya |
| M17 | **Rata-rata per item, seperti stock ledger biasa.** Kelompok hanya dipakai untuk membagi biaya produksi ke itemnya (menurut qty hasil) dan untuk menjumlahkan HPP |
| M18 | **Qty terjual dari Surat Jalan** (Delivery Note `sales_delivery`) yang diposting dengan Tanggal Kirim di period itu. **Surat Jalan barang jadi makloon tidak membuat journal**, walaupun persediaannya bernilai: qty keluar, nilai tidak. Ini pengecualian lokal atas `inventory/stock-books` §2 butir 3 (jawaban **D**, dicatat di `KNOWLEDGE.md`) |
| M19 | **Selain penjualan, barang jadi makloon tidak boleh keluar dulu.** Stock Issue (pemusnahan, sampel) dan Stock Adjustment ditolak untuk Item itu. **Retur penjualan boleh (P398, 17/12/2026):** Receipt Note `sales_return` memasukkan qty dengan nilai 0 (nilai keluarnya di Surat Jalan juga 0), tanpa journal persediaan; Penutupan memakai qty terjual bersih (Surat Jalan − retur di period itu). Retur barang yang terjual bulan lalu mengurangi HPP bulan retur pada rata-rata bulan itu |
| M20 | **Akun Persediaan barang jadi dari Kategori Item**, seperti dokumen stok lain, sehingga Nilai Persediaan cocok dengan General Ledger |
| M21 | **Jenis Biaya Makloon punya Cara Pembebanan** (08/12/2026): *Lewat Tagihan* (Tagihan Biaya Makloon → Hutang Biaya Makloon → dibayar) atau *Dibayar Langsung*. Yang langsung dicatat di menu baru **Pengeluaran Biaya** (`mkl_cost_payment(_line)`, `MKP/YYYY/MM/NNNN`, tabel sendiri seperti Transfer P299, menulis Buku Kas & Bank sendiri): Dr Beban / Cr Kas & Bank, tanpa Partner, tanpa hutang. Tiap menu hanya menawarkan Jenis Biaya caranya, dan server menolak yang lain. **Pengeluaran Biaya juga melunasi Tagihan Biaya Makloon**, sehingga purpose *Pembayaran Biaya Makloon* di Pengeluaran bersama dan `partner_id` nullable di `fin_cash_bank_tx` tidak dibangun. **BOP = Σ Tagihan + Σ biaya langsung Pengeluaran Biaya**; biaya langsung bertanggal di period yang sudah ditutup ditolak |
| M23 | **Tagihan Biaya Makloon ditunda untuk implementasi pertama** (15/12/2026). BOP hanya dari Pengeluaran Biaya (biaya dibayar langsung); setiap Jenis Biaya dibayar langsung, tanpa Cara Pembebanan, Hutang Biaya Makloon atau pelunasan tagihan. Bentuk M21 dipasang belakangan tanpa membongkar (`Makloon-Plan.md` §6). Artifact tetap memperagakan keduanya |
| M22 | **WIP Akhir diisi di Penutupan; sisa WIP terbawa** (08/12/2026). Per kelompok: WIP Tersedia = WIP Awal (WIP Akhir period sebelumnya, sama dengan saldo GL akun WIP kelompok) + Pemakaian period itu. Satu-satunya isian user adalah **WIP Akhir** (sisa), **wajib** untuk setiap kelompok yang punya barang jadi dan bahan (0 bila habis), 0 ≤ WIP Akhir ≤ Tersedia; **Bahan Terpakai = Tersedia − WIP Akhir**; **Catatan Penutupan wajib** (dasar angkanya, mis. hitung fisik). Biaya(g) = Bahan Terpakai(g) + BOP(g); journal mengkredit WIP sebesar yang terpakai saja. Hanya bahan yang terbawa; BOP tetap dibebankan habis tiap period (penyederhanaan sadar terhadap PSAK 14). Kelompok tanpa barang jadi membawa seluruh bahannya. M11 tetap. Period berjalan (*Sementara*) menganggap seluruh WIP terpakai. Saldo WIP go-live masuk lewat Saldo Awal akun WIP. **Halaman Penutupan adalah satu tabel alur per kelompok, urut seperti Laba Rugi, tanpa item dan tanpa kalimat penjelas:** 1 Bahan (WIP awal + Pemakaian = Tersedia − WIP akhir = Bahan terpakai), 2 BOP (satu baris per Jenis Biaya dari Tagihan dan Pengeluaran Biaya langsung, Total BOP, lalu BOP per kelompok menurut qty hasil), lalu baris ringkasan Modal produksi (Bahan terpakai + BOP) dengan Biaya per satuan hasil di bawahnya (Modal ÷ qty hasil, seperti Rp per bale laporan costing pabrik), 3 Barang jadi (Persediaan awal — 0 bila tidak ada — + Hasil = Tersedia dijual; nilai lalu qty), 4 Penjualan (Terjual qty), ditutup **Nilai HPP** dan **HPP per satuan** bulan itu. Qty Total dan HPP per satuan Total hanya bila semua kelompok satu satuan. Rincian per item tetap di laporan HPP Makloon per Fiscal Period |

---

## 3. Barang jadi di stock ledger yang sudah ada

**Tidak ada ledger sendiri.** Barang jadi makloon memakai buku stok yang ada
(P120): kuantitas per gudang · lokasi · lot · status, dan nilai per item sebagai
satu pool Q dan V. Kartu Stok, Saldo Stok, No. Stok, FEFO, lokasi, status,
Transfer Gudang dan Delivery Note langsung bisa dipakai.

### 3.1 Bagaimana nilai bergerak

| Kejadian | Qty pool | Nilai pool | Journal |
| --- | --- | --- | --- |
| Penerimaan Barang Jadi | + qty | + 0 | tidak ada |
| Surat Jalan (M18) | − qty | − 0 | tidak ada |
| Transfer Kirim / Terima | tetap | tetap (keluar dan masuk dengan nilai yang sama) | tidak ada |
| Penutupan: revaluasi | tetap | + biaya produksi item | Dr Persediaan / Cr WIP · Cr BOP Dibebankan |
| Penutupan: HPP | tetap (qty sudah keluar lewat Surat Jalan) | − HPP | Dr HPP / Cr Persediaan |

Jadi **nilai barang jadi makloon hanya bergerak di Penutupan**. Selama bulan
berjalan, Nilai Persediaan menampilkan nilai setelah penutupan bulan lalu.

### 3.2 Mengapa Surat Jalan tidak melepas nilai

Aturan stock ledger (`inventory/stock-books` §2 butir 3): setiap barang keluar
melepas round(V × q ÷ Q). Kalau aturan itu dipakai, Surat Jalan di bulan
berjalan melepas rata-rata **bulan lalu**, padahal biaya bulan ini belum
diketahui. Akunting meminta HPP dihitung sekali di akhir bulan dari rata-rata
yang sudah memuat biaya bulan itu. Karena itu, khusus Item Barang Jadi Makloon,
`issueStock` melepas qty dengan nilai 0, dan Delivery Note yang nilainya 0 sudah
tidak menulis journal (P120).

### 3.3 Penjaga

Item ber-centang *Barang Jadi Makloon*:

| Jalur | Penjaga |
| --- | --- |
| Penerimaan Barang Jadi, Transfer Terima | Boleh, bernilai 0 / nilai yang dibawa transfer |
| Stock Receipt › Penerimaan Lain-lain (nilai diketik), Stock Revaluation, Receipt Note pembelian, `db:stock-inject` bernilai | Ditolak: nilai hanya dibentuk Penutupan |
| Delivery Note `sales_delivery` | Boleh: qty keluar, nilai 0, tanpa journal |
| Stock Issue, Stock Adjustment | Ditolak (M19) |
| Sales Return → Receipt Note `sales_return` | Boleh: qty masuk, nilai 0, tanpa journal persediaan (P398) |
| Dokumen apa pun bertanggal di fiscal period yang sudah ditutup Makloon | Ditolak |

Penjaga nilai ada di `inventory.ts` (`receiveStock`, `issueStock`,
`revaluePool`), membaca centang di Item. Penolakan dokumen keluar ada di
masing-masing dokumen, juga dari centang di Item. Tidak ada modul lain yang
membaca tabel `mkl_`.

---

## 4. Alur dan journal

### 4.1 Pemakaian Bahan (`mkl_issue`)

Draft → **Posting** → Diposting; Batalkan Draft dengan alasan. Nomor
`MKI/YYYY/MM/NNNN`.

- Header: Tanggal, Gudang, **Kelompok HPP** (M5), Catatan.
- Baris: Barang (Kelola Stok), qty dasar, dipilih per lot · lokasi · status
  dengan pemilih lot yang sudah ada.
- Posting: `issueStock` per pick, pada rata-rata bergerak (stok kurang
  ditolak), lalu journal:

  ```
  Dr WIP Makloon (akun kelompok)       nilai yang dilepas
     Cr Persediaan (Kategori Item, fallback Account Mapping)
  ```

WIP Makloon hanya berupa angka di akun. Tidak ada saldo produksi per lot.

### 4.2 Tagihan Biaya Makloon (`mkl_cost_bill`)

Logikanya sama dengan Tagihan Biaya Produksi (P202), tetapi dengan tabel dan
master sendiri. Draft → **Posting** → Diposting; Batalkan Draft. Nomor
`MKB/YYYY/MM/NNNN`.

- Header: Tanggal, **Dibayar Kepada** (teks bebas, opsional), No. Referensi
  (opsional), Catatan. **Tanpa Partner** (M14).
- Baris: **Jenis Biaya Makloon** (akun bebannya), jumlah rupiah.
- Posting: Dr Beban (akun Jenis Biaya Makloon) per baris / Cr Hutang Biaya
  Makloon total.
- **Dibayar** lewat Pengeluaran Kas & Bank, purpose *Pembayaran Biaya Makloon*
  tanpa Partner, sebagian pun boleh, tidak melebihi sisa: Dr Hutang Biaya
  Makloon / Cr Kas & Bank. Tagihan menyimpan `paid_amount`-nya sendiri (M8).
  Akun Hutang Biaya Makloon **tidak boleh** akun yang mewajibkan Partner.
- **Gaji** dicatat gelondongan (M10).

### 4.3 Penerimaan Barang Jadi (`mkl_receipt`)

Draft → **Terima** → Diterima; Batalkan Draft. Nomor `MKR/YYYY/MM/NNNN`.

- Header: Tanggal, Gudang (dan lokasi bila gudang memakainya), Catatan.
- Baris: Barang jadi (Item Barang Jadi Makloon), qty dalam **satuan kelompok**
  (M6), No. Stok (diketik atau otomatis, unik — W10), Kadaluarsa bila Item
  memerlukannya, Status stok.
- Terima: `receiveStock` dengan **nilai 0, tanpa journal**.

### 4.4 Penjualan (Delivery Note)

Alurnya tidak berubah: Delivery Order → Delivery Note → Invoice. Satu
perbedaan (M18): baris barang jadi makloon keluar dengan **nilai 0**, jadi
Delivery Note tidak menulis journal HPP untuk baris itu. Baris barang lain
dalam Delivery Note yang sama tetap menulis HPP seperti biasa.

### 4.5 Penutupan HPP Makloon (`mkl_close`), satu per fiscal period

Halaman daftar fiscal period beserta statusnya. Halaman satu period berisi
checklist, angka dan satu tombol **Tutup HPP Makloon**. Konfirmasinya
menampilkan journal lewat dry run (P103).

**Checklist** (pola P210):

- fiscal period sudah berakhir dan masih Open, belum ditutup Makloon;
- fiscal period sebelumnya yang punya aktivitas Makloon sudah ditutup;
- **ada Penerimaan Barang Jadi yang diterima dalam period itu** (M11);
- tidak ada Draft Pemakaian, Tagihan Biaya Makloon atau Penerimaan Barang Jadi
  yang bertanggal dalam period itu;
- **tidak ada Draft Delivery Note berisi barang jadi makloon** yang bertanggal
  dalam period itu;
- akun kelompok, akun Persediaan Kategori Item dan kartu Makloon di Account
  Mapping sudah terisi.

**Hitungan**, untuk fiscal period P:

*Langkah 1 — biaya produksi per kelompok g*

```
WIP awal(g)     = WIP akhir(g) period sebelumnya
Tersedia(g)     = WIP awal(g) + Σ nilai Pemakaian kelompok g yang diposting dalam P
WIP akhir(g)    = diisi user, wajib, 0 ≤ WIP akhir(g) ≤ Tersedia(g)            (M22) → terbawa
Bahan(g)        = Tersedia(g) − WIP akhir(g)
BOP        = Σ Tagihan Biaya Makloon + Σ biaya langsung Pengeluaran Biaya diposting dalam P (M21)
Qty(g)     = Σ qty Penerimaan Barang Jadi kelompok g yang diterima dalam P
BOP(g)     = BOP × Qty(g) ÷ Σ Qty          (kelompok qty terbesar menyerap sisa)
Biaya(g)   = Bahan(g) + BOP(g)
```

*Langkah 2 — biaya kelompok dibagi ke itemnya*

```
Biaya(i)   = Biaya(g) × Qty hasil(i) ÷ Qty(g)   (item qty terbesar menyerap sisa)
```

*Langkah 3 — revaluasi dan HPP per item i (M17)*

```
Q awal(i), V awal(i)  = pool item i pada akhir period sebelumnya
Q tersedia(i)         = Q awal(i) + Qty hasil(i)
V tersedia(i)         = V awal(i) + Biaya(i)
Q terjual(i)          = Σ qty Surat Jalan item i yang diposting dalam P
                        − Σ qty Receipt Note sales_return item i yang diposting dalam P (M19)
HPP(i)                = round(V tersedia × Q terjual ÷ Q tersedia)
                        (kalikan dulu, bagi terakhir; terjual semua = V tersedia;
                        Q terjual negatif = HPP negatif, kredit ke HPP)
Q akhir(i), V akhir(i) = tersedia − terjual
HPP(g)                = Σ HPP(i) item kelompok g
```

Rata-rata V ÷ Q hanya ditampilkan, tidak pernah dikalikan (P114). Karena qty
penjualan sudah keluar dari pool lewat Surat Jalan, penutupan memakai **qty
tersedia** (awal + hasil), bukan qty yang tersisa di pool. Hasilnya sama persis
dengan stock ledger biasa seandainya semua penjualan terjadi setelah revaluasi.
Pemeriksaannya: Q awal + Qty hasil − Q terjual = qty pool saat ditutup.

**Pool kosong (P398).** Surat Jalan melepas nilai 0, jadi pool yang qty-nya
habis di bulan berjalan masih memegang V awal: nilai barang yang sudah
terjual, menunggu Penutupan. Penutupan boleh merevaluasi pool berqty 0
(`revaluePool` dengan `makloonClose`), asal di akhir transaksinya pool yang
kosong bernilai 0 (`assertMakloonPoolsEmptied`); bila tidak, seluruh
Penutupan batal. Contoh: awal 10 · 100, hasil 10 · 0, terjual 20 → pool 0 ·
100; revaluasi + biaya 100 → 0 · 200; HPP 200 → 0 · 0. Stock Revaluation dan
barang biasa tetap ditolak di pool kosong.

**Contoh, kelompok MKL, November** (biaya produksi 77.156.976 untuk 9.060 pcs):

| | Serum 30 ml | Toner 100 ml | **MKL** |
| --- | ---: | ---: | ---: |
| Saldo awal | 1.000 · 8.000.000 | 0 | |
| Hasil produksi | 6.000 · 51.097.334 | 3.060 · 26.059.642 | 77.156.976 |
| Tersedia | 7.000 · 59.097.334 | 3.060 · 26.059.642 | |
| Terjual | 5.000 → **42.212.381** | 2.500 → **21.290.557** | **63.502.938** |
| Persediaan akhir | 2.000 · 16.884.953 | 560 · 4.769.085 | 21.654.038 |

**Posting** — satu journal bertanggal hari terakhir fiscal period, dan di buku
stok dua baris nilai saja (qty 0) per item, lewat `revaluePool`:

```
Dr Persediaan (Kategori Item)         Σ Biaya(i)        ← revaluasi
   Cr WIP Makloon (akun kelompok g)   Bahan Terpakai(g)   ← sisanya tetap di WIP
   Cr BOP Makloon Dibebankan          BOP
Dr HPP Makloon (akun kelompok g)      HPP(g)            ← HPP
   Cr Persediaan (Kategori Item)      Σ HPP(i)
```

Akun beban per Jenis Biaya tetap memperlihatkan biaya aktualnya; kontra *BOP
Makloon Dibebankan* memindahkannya ke persediaan, sehingga di Laba Rugi BOP
tidak terhitung dua kali. Setelah penutupan, akun WIP Makloon tinggal sebesar WIP akhir kelompoknya.

**Disimpan:** `mkl_close` (fiscal period unik, BOP, Σ qty, journal),
`mkl_close_line` per kelompok (Bahan, BOP bagiannya, Biaya, Qty hasil, Qty
terjual, HPP, persediaan akhir) dan `mkl_close_item` per item (awal, hasil,
biaya, tersedia, terjual, HPP, akhir — qty dan nilai).

**Setelah ditutup:** fiscal period itu terkunci untuk dokumen Makloon, untuk
Delivery Note berisi barang jadi makloon dan untuk akun-akun Jenis Biaya
Makloon (pola `period-lock.ts`). Tutup Buku tahun ditolak selama masih ada
fiscal period beraktivitas Makloon yang belum ditutup (pola R28).

### 4.6 Yang terlihat

**HPP Makloon per Fiscal Period** — satu blok per fiscal period, satu baris per
kelompok, item di bawahnya bila dibuka:

| Kelompok | Persediaan Awal | Biaya Produksi | Hasil | Tersedia | Terjual | HPP | Persediaan Akhir |
| --- | --- | --- | --- | --- | --- | --- | --- |
| MKL | 1.000 · 8.000.000 | 77.156.976 (bahan · BOP) | 9.060 | 10.060 · 85.156.976 | 7.500 | 63.502.938 | 2.560 · 21.654.038 |

**Fiscal period yang masih berjalan** memakai hitungan yang sama tanpa menulis
apa pun (seperti Costing Sementara P211), ditandai *Sementara*.

---

## 5. Kasus tepi hitungan

| Kasus | Perlakuan |
| --- | --- |
| Satu kelompok punya bahan tetapi qty barang jadinya 0 | Seluruh bahannya terbawa sebagai WIP (M22); WIP Akhirnya tidak diisi, terkunci sebesar Tersedia. BOP tidak ke kelompok itu (dibagi menurut qty) |
| Tidak ada barang jadi sama sekali dalam period | Dianggap tidak terjadi (M11): penutupan ditolak |
| Barang jadi ada, tetapi tidak ada biaya | Biaya item 0; HPP dari nilai awal saja |
| Item terjual di period ini tanpa produksi di period ini | HPP dari saldo awalnya: V awal × terjual ÷ Q awal |
| Item terjual habis | HPP = V tersedia seluruhnya; pool kembali 0 / 0, walau di bulan berjalan pool sempat 0 unit bernilai (P398) |
| Retur lebih besar dari penjualan dalam period | Q terjual negatif, HPP negatif (P398) |
| Barang jadi diterima di period ini dari bahan yang dipakai period lalu | Tidak dipisah: setiap period dihitung dari dokumen yang tanggalnya ada di dalamnya |
| Stok barang jadi sebelum modul dipakai | Butuh nilai awal sekali (Q5) |

---

## 6. Kelompok HPP

Master **Kelompok HPP Makloon** (`mkl_hpp_group`): Label, Nama, **Satuan** (M6),
**Akun WIP**, **Akun HPP**, Status. Dua baris awal: *Makloon* dan *Non Makloon*.
Akun Persediaan tidak di sini: diambil dari Kategori Item barang jadinya (M20).

**Form Item mendapat tab *Makloon*** (M15), seperti tab Timbangan. Tab ini
hanya tampil untuk Barang dengan Kelola Stok.

- **Barang Jadi Makloon** (centang): nilai Item ini hanya dibentuk oleh
  Penutupan HPP Makloon (§3.3).
- **Kelompok HPP Makloon**: muncul dan wajib diisi hanya bila dicentang.
  Satuan Dasar Item harus sama dengan satuan kelompoknya.
- Centang dan kelompok terkunci setelah Item itu punya Penerimaan Barang Jadi.

Disimpan sebagai dua kolom di `m_item`: `is_makloon_fg` (boolean) dan
`mkl_hpp_group_id`. CHECK memastikan kelompok terisi tepat saat dicentang.
**Bukan tabel terpisah**, karena penjaga di `inventory.ts` (kernel bersama) dan
di dokumen lain boleh membaca master Item tetapi tidak boleh membaca tabel
`mkl_`.

---

## 7. Dampak ke master dan modul yang ada

| Bagian | Perubahan | Dampak |
| --- | --- | --- |
| `m_item` | + `is_makloon_fg`, `mkl_hpp_group_id`, ditampilkan di tab *Makloon* | Satu centang + satu pilihan |
| `inventory.ts` | Item Barang Jadi Makloon: `issueStock` melepas nilai 0; `receiveStock` hanya menerima nilai 0 atau nilai yang dibawa transfer; `revaluePool` hanya dari Penutupan | **Sentuhan ke kernel bersama.** Tidak berpengaruh pada Item lain, jadi Walet tidak terkena |
| Delivery Note | Baris barang jadi makloon tanpa journal (otomatis dari nilai 0); ditolak di fiscal period yang sudah ditutup Makloon; menyediakan qty terjual per item per period untuk Penutupan (fungsi modul Delivery Note, §3.1 `Claude-ERP.md`) | Kecil |
| Stock Issue, Stock Adjustment | Menolak Item Barang Jadi Makloon (M19) | Satu pemeriksaan masing-masing |
| Receipt Note `sales_return` | Retur barang jadi makloon bernilai 0 (P398) | Penutupan membaca qty retur posted per item |
| Pengeluaran Kas & Bank | + purpose tanpa Partner | Form, validasi dan journal menerima Partner kosong untuk purpose ini saja |
| Account Mapping | + kartu **Makloon**: Hutang Biaya Makloon, BOP Makloon Dibebankan | Pola P61 |
| `db:seed-accounts` | + akun WIP Makloon, HPP Makloon, Non Makloon, Hutang Biaya Makloon, BOP Makloon Dibebankan | Aditif (P130) |
| Tutup Buku tahun | + penjaga "fiscal period Makloon belum ditutup" | Satu pemeriksaan |
| `nav.ts` | + modul **Makloon** di rail ERP | Hanya muncul bagi pemegang izin |
| Walet, Produksi, Costing | **Tidak berubah** | — |

**Satu instalasi satu perusahaan (P9):** perusahaan makloon dan Walet tetap dua
database dari kode yang sama. Tidak ada `company_id`.

---

## 8. Biaya non-kas — ditahan (M9)

Biaya yang membebani produksi **tanpa tagihan yang dibayar** tidak cocok
dengan "tagihan → hutang → Kas & Bank":

| Biaya | Mengapa tidak lewat tagihan | Akun lawan yang wajar |
| --- | --- | --- |
| **Penyusutan** mesin, gedung, kendaraan produksi | Tidak ada yang dibayar; uangnya keluar saat aset dibeli | Akumulasi Penyusutan |
| **Amortisasi biaya dibayar di muka** — sewa pabrik setahun, asuransi, lisensi | Dibayar sekali, dibebankan per bulan | Sewa / Asuransi Dibayar di Muka |
| **Akrual** — biaya bulan ini yang tagihannya baru datang bulan depan | Bebannya milik period ini, tagihannya belum ada | Biaya Masih Harus Dibayar |
| **Provisi karyawan** — THR, bonus, pesangon dicadangkan per bulan | Dibayar sekali setahun atau saat terjadi | Hutang / Provisi THR & Bonus |
| **Pemakaian bahan penolong non-stok** | Sudah menjadi beban saat dibeli lewat pembelian | Akun beban pembelian |
| **Selisih kurs** atas tagihan biaya valas | Muncul saat dibayar, bukan saat ditagih | Selisih Kurs |

Semuanya **ditahan**: tetap menjadi beban umum lewat journal manual dan tidak
masuk biaya produksi Makloon.

### 8.1 Menu Pembebanan Biaya Makloon — dicatat, belum dibangun (M13)

Jurnal biaya non-kas selalu berpola **Dr Beban / Cr akun neraca yang bukan
Kas & Bank dan bukan hutang supplier** (penyusutan, biaya dibayar di muka,
provisi). Placeholder yang disepakati: menu **Pembebanan Biaya Makloon**
(`mkl_cost_charge(_line)`, `MKC/YYYY/MM/NNNN`): Tanggal, Catatan; baris Jenis
Biaya Makloon, **Akun Lawan** (postable, bukan Kas & Bank, Hutang Biaya Makloon
atau control account), jumlah; Draft → Posting → Diposting. Penutupan membaca
**BOP = Σ Tagihan + Σ Pembebanan**. Akrual tidak dipakai dulu.

---

## 9. Menu, izin dan tabel

**Modul Makloon** di rail ERP, setelah *Produksi* (Costing) dan sebelum
*Persediaan*. Izin menu `MENU_MAKLOON_ACCESS`.

| Grup | Menu |
| --- | --- |
| Operasi | Pemakaian Bahan · Penerimaan Barang Jadi |
| Biaya | Tagihan Biaya Makloon · Penutupan HPP Makloon |
| Laporan | HPP Makloon per Fiscal Period |
| Master | Kelompok HPP Makloon · Jenis Biaya Makloon |

Izin: `MAKLOON_ISSUE_*`, `MAKLOON_RECEIPT_*`, `MAKLOON_COST_BILL_*`
(`VIEW / CREATE / EDIT / POST / CANCEL`), `MAKLOON_CLOSE_VIEW / _RUN`,
`MAKLOON_HPP_GROUP_*`, `MAKLOON_COST_TYPE_*`, `REPORT_MAKLOON_HPP_VIEW`.

| Tabel | Isi |
| --- | --- |
| `mkl_hpp_group` | Kelompok HPP: label, nama, satuan, akun WIP, akun HPP, status |
| `mkl_cost_type` | Jenis Biaya Makloon: label, nama, akun beban, status |
| `mkl_issue`, `mkl_issue_line`, `mkl_issue_tracking` | Pemakaian: header (kelompok), baris, pick lot·lokasi·status dengan `base_cost_amount` |
| `mkl_receipt`, `mkl_receipt_line` | Penerimaan Barang Jadi: header, baris (No. Stok, qty, kadaluarsa, status) |
| `mkl_cost_bill`, `mkl_cost_bill_line` | Tagihan Biaya Makloon, dengan `paid_amount` di header |
| `mkl_close` | Penutupan per fiscal period (`fiscal_period_id` unik), BOP, journal |
| `mkl_close_line` | Per kelompok: bahan, BOP, biaya, qty hasil, qty terjual, HPP, persediaan akhir |
| `mkl_close_item` | Per item: qty dan nilai awal, hasil, biaya, tersedia, terjual, HPP, akhir |
| `m_item.is_makloon_fg`, `m_item.mkl_hpp_group_id` | Centang dan kelompok di master bersama (tab *Makloon*) |

**Aplikasi Database:** filter *Semua / ERP / Produksi / Makloon*;
`DBML/erp.dbml.md` mendapat **Bagian D Makloon**;
`tests/module-boundaries.test.ts` mendapat `MAKLOON_TABLES`.

**Batas modul (§3.1):** modul Makloon hanya menamai tabel `mkl_` miliknya dan
memanggil kernel (`inventory`, `journal`, `period`, `document-number`) serta
fungsi modul Delivery Note untuk qty terjual. Modul lain tidak membaca tabel
`mkl_`.

---

## 10. Pemeriksaan `db:reconcile`

1. Pemakaian diposting: nilai = Σ pick = stok keluar = journal Dr WIP Makloon.
2. Penerimaan Barang Jadi diterima: qty = stok masuk, nilai 0, tanpa journal.
3. Delivery Note: baris barang jadi makloon keluar bernilai 0, tanpa journal.
4. Nilai pool Item Barang Jadi Makloon hanya bergerak oleh Penutupan (dan
   transfer yang saling meniadakan).
5. Penutupan: Σ Biaya(g) = Σ Bahan(g) + BOP = Σ Biaya(i) = debit Persediaan;
   Σ HPP(i) = debit HPP; per item, awal + hasil − terjual = akhir (qty dan
   nilai), dan qty akhir = qty pool saat ditutup.
6. Tagihan Biaya Makloon: `paid_amount` = Pengeluaran yang diposting, ≤ total.
7. Tidak ada dokumen Makloon, atau Delivery Note berisi barang jadi makloon,
   bertanggal di fiscal period yang sudah ditutup.

---

## 11. Masih terbuka

| # | Pertanyaan | Usulan |
| --- | --- | --- |
| Q4 | Biaya non-kas (§8) | Ditahan (M9) |
| Q5 | Nilai awal stok barang jadi makloon yang sudah ada sebelum modul dipakai | Satu kali saat go-live, lewat `db:stock-inject` bernilai yang diizinkan hanya bila pool item itu masih kosong |
| Q6 | Barang jadi makloon keluar selain penjualan | Ditolak dulu (M19); kelak dinilai dengan rata-rata yang sama saat Penutupan, masing-masing ke akun bebannya. Retur penjualan diputuskan P398 |

---

## 12. Urutan bangun

Lihat **`Makloon-Plan.md`** (langkah 0–7, dengan berkas, tabel, izin dan
kriteria selesai per langkah).
