# Makloon — uji satu bulan: penjualan dan Makloon sampai Penutupan

Script ini menceritakan satu bulan penuh (Maret 2019) dari bahan dipakai, barang jadi diterima, dijual
lewat seluruh alur penjualan, diretur, dikredit, dikirim ulang, sampai **Penutupan HPP Makloon** di akhir
bulan. Setiap angka di sini dibuktikan oleh tes `tests/makloon-sales-month.test.ts`, termasuk **semua cek
`db:reconcile`** (bukan hanya area *makloon*) yang tidak boleh bertambah satu baris pun. Bagian akhir
mencatat **celah** yang ditemukan uji ini.

Jalankan:

```powershell
node --env-file-if-exists=.env --conditions=react-server --import tsx --test --test-concurrency=1 tests/makloon-sales-month.test.ts
```

> Penutupan membaca **semua** Barang Jadi Makloon di database. Dua tes Makloon yang berjalan paralel
> saling mengganggu; selalu pakai `--test-concurrency=1` (seperti `npm test`).

## 1. Pemeran

| | Isi |
| --- | --- |
| Kelompok HPP | **A** (WIP A, HPP A) dengan FGA1 dan FGA2; **B** (WIP B, HPP B) dengan FGB; satuan PCS |
| Bahan | BAHAN, 200 kg masuk 01/03 senilai Rp 2.000.000 (Rp 10.000 / kg) |
| Jenis Biaya | Gaji, Listrik |
| Customer | PKP, Termin Net 30 |
| Bank | Bank Uji IDR, Saldo Awal Rp 10.000.000 (tanpa jurnal, P27) |

## 2. Cerita tanggal per tanggal

| Tanggal | Dokumen | Stok | Jurnal |
| --- | --- | --- | --- |
| 02/03 | Pemakaian Bahan A 60 kg, B 40 kg | BAHAN −100 kg | Dr WIP A 600.000 · Dr WIP B 400.000 / Cr Persediaan bahan |
| 05/03 | Pengeluaran Biaya: Gaji 600.000, Listrik 150.000, biaya bank 5.000 | — | Dr Gaji · Dr Listrik · Dr Beban Bank / Cr Bank 755.000 |
| 06/03 | Jurnal manual akrual upah 100.000 | — | Dr Gaji / Cr Hutang Biaya — **tidak masuk BOP** |
| 10/03 | Penerimaan Barang Jadi FGA1 100, FGA2 50, FGB 80 | masuk, **nilai 0** | **tanpa jurnal** (M18) |
| 12/03 | Pemakaian Bahan A 10 kg (sesudah barang jadi masuk) | BAHAN −10 kg | Dr WIP A 100.000 / Cr Persediaan bahan |
| 14/03 | PO Customer: FGA1 60 × 15.000, FGB 30 × 20.000, Kena PPN, Exclude → Sales Order → Delivery Order | — | tanpa jurnal |
| 15/03 | Delivery Note `sales_delivery` FGA1 60, FGB 30 | keluar, **nilai 0** | **tanpa jurnal** (P399); HPP belum ada |
| 16/03 | Invoice Penjualan | — | Dr Piutang 1.665.000 / Cr Penjualan 1.500.000 · Cr PPN Keluaran 165.000 |
| 18/03 | Sales Return 10 FGA1 (rusak), disetujui | — | tanpa jurnal |
| 20/03 | Receipt Note `sales_return` 10 FGA1 | masuk, **nilai 0** | **tanpa jurnal** (P398) |
| 21/03 | Credit Note Penjualan 6 dari Receipt Note itu (uang kembali) | — | Dr Retur Penjualan 90.000 · Dr PPN Keluaran 9.900 / Cr Piutang 99.900 |
| 22/03 | Keputusan Retur (6 Ganti Uang, 4 Ganti Barang) + Delivery Note `return_redelivery` 4 FGA1 (barang pengganti) | keluar, nilai 0 | tanpa jurnal; **dihitung terjual** (SR30) |
| 26/03 | QC Inspection 10 FGB Tersedia → Karantina | status saja | tanpa jurnal; qty dan nilai pool tetap |
| 28/03 | Pemakaian Bahan B 1 kg, **Draft** | — | memblokir Penutupan, lalu dibatalkan |

Hitungan Invoice: PPN per baris (P60) = round(12 % × round(900.000 × 11/12)) + round(12 % × round(600.000 × 11/12))
= 99.000 + 66.000 = 165.000. Credit Note 6 × 15.000 = 90.000, PPN round(12 % × 82.500) = 9.900.

## 3. Halaman Penutupan sebelum ditutup

| Yang diuji | Hasil |
| --- | --- |
| Qty terjual FGA1 | 60 (kirim) + 4 (kirim ulang) − 10 (retur diterima) = **54** |
| Qty terjual FGB / FGA2 | 30 / 0 |
| BOP dibaca | Gaji 600.000 + Listrik 150.000 = **750.000**: biaya bank dan akrual manual tidak ikut |
| Draft Pemakaian Bahan 28/03 | checklist *Tidak ada Draft* gagal; Tutup ditolak sampai Draft dibatalkan |
| WIP Akhir B dikosongkan | ditolak: *WIP Akhir wajib diisi (isi 0 bila seluruh bahan terpakai)* (M22) |

Catatan: **Credit Note tidak mengubah qty terjual.** Yang mengurangi qty terjual adalah **barang yang
kembali** (Receipt Note `sales_return`), bukan dokumen uangnya. Dari 10 yang kembali, 6 dikredit dan 4
dikirim ulang: kirim ulang menambah lagi qty terjual, sehingga bersihnya 60 − 6 = 54.

## 4. Penutupan 31/03 — WIP Akhir A 70.000, B 0

| Kelompok | A | B | Jumlah |
| --- | ---: | ---: | ---: |
| WIP awal + Pemakaian = Tersedia | 0 + 700.000 = 700.000 | 0 + 400.000 = 400.000 | 1.100.000 |
| WIP Akhir (diketik) | 70.000 | 0 | 70.000 |
| Bahan terpakai | 630.000 | 400.000 | 1.030.000 |
| Qty hasil (bobot BOP) | 150 | 80 | 230 |
| BOP: ⌊750.000 × qty ÷ 230⌋, sisa ke terberat | 489.130 + **1** = 489.131 | 260.869 | 750.000 |
| Modal produksi | 1.119.131 | 660.869 | 1.780.000 |

Modal A dibagi ke itemnya menurut qty hasil 100 : 50 → FGA1 ⌊746.087,3⌋ + **1** = 746.088, FGA2 373.043.

| Item | Tersedia (qty · nilai) | Terjual | HPP | Akhir (qty · nilai) |
| --- | --- | ---: | ---: | --- |
| FGA1 | 100 · 746.088 | 54 | round(746.088 × 54 ÷ 100) = **402.888** | 46 · 343.200 |
| FGA2 | 50 · 373.043 | 0 | 0 | 50 · 373.043 |
| FGB | 80 · 660.869 | 30 | round(660.869 × 30 ÷ 80) = **247.826** | 50 · 413.043 |
| Jumlah | 1.780.000 | | 650.714 | 1.129.286 |

FGB akhir 50 termasuk 10 yang berstatus Karantina: status tidak mempengaruhi qty, nilai atau rata-rata.

| Jurnal Penutupan 31/03 | Debit | Kredit |
| --- | ---: | ---: |
| Persediaan barang jadi | 1.780.000 | |
| WIP A | | 630.000 |
| WIP B | | 400.000 |
| BOP Makloon Dibebankan | | 750.000 |
| HPP Makloon A | 402.888 | |
| HPP Makloon B | 247.826 | |
| Persediaan barang jadi | | 650.714 |

## 5. Saldo GL akhir Maret (dibuktikan tes)

| Akun | Saldo | Asal |
| --- | ---: | --- |
| WIP A | 70.000 | = WIP Akhir A |
| WIP B | 0 | |
| Persediaan barang jadi | 1.129.286 | = Σ nilai akhir item = pool stok |
| BOP Makloon Dibebankan | (750.000) | lawan Gaji + Listrik yang dibayar |
| Gaji | 700.000 | 600.000 dibayar + **100.000 akrual yang tidak terserap** |
| Listrik | 150.000 | |
| Beban Bank | 5.000 | bukan BOP |
| HPP A / HPP B | 402.888 / 247.826 | |
| Piutang Usaha | 1.565.100 | Invoice 1.665.000 − kredit terbuka 99.900 |
| Penjualan | (1.500.000) | |
| Retur Penjualan | 90.000 | |
| PPN Keluaran | (155.100) | 165.000 − 9.900 |
| Bank | (755.000) | Saldo Awal tidak berjurnal; GL hanya melihat pembayaran |

**Laba kotor Maret** = Penjualan bersih 1.410.000 − HPP 650.714 = 759.286. Di Laba Rugi, Gaji 700.000 +
Listrik 150.000 − BOP Dibebankan 750.000 menyisakan **100.000 akrual** sebagai beban periode, ditambah
Beban Bank 5.000.

Yang perlu dipahami pembaca laporan:

- **4 pcs kirim ulang menjadi HPP tanpa pendapatan.** Barang pengganti adalah biaya retur; HPP-nya
  ditanggung bulan pengiriman ulang (SR30).
- **6 pcs yang dikredit kembali ke persediaan** pada rata-rata bulan itu, karena qty terjual bersih turun.
- **Sebelum Penutupan, HPP selalu 0** walau penjualan dan Invoice sudah ada: margin di tengah bulan
  tidak bisa dibaca dari GL.

## 6. Setelah Maret ditutup

| Percobaan | Hasil |
| --- | --- |
| Delivery Note kirim ulang barang jadi bertanggal 30/03 | ditolak: periode sudah ditutup HPP Makloon |
| Jurnal ke akun Gaji bertanggal 31/03 | ditolak: akun beban Makloon terkunci di periode itu |
| Semua cek `db:reconcile` | tidak ada yang bertambah dari baseline-nya |

## 7. Celah yang ditemukan

| # | Celah | Status |
| --- | --- | --- |
| C1 | Cek `db:reconcile` *the two stock books move together* menganggap baris revaluasi Penutupan HPP Makloon (nilai saja, qty 0) sebagai selisih: tiap Penutupan menambah satu baris palsu per barang jadi. Cek itu hanya mengecualikan Stock Revaluation, dan `makloon-flow.test.ts` hanya menjalankan area *makloon*, jadi tidak ketahuan | **Diperbaiki**: `scripts/reconcile.ts` kini juga mengecualikan `mkl_close` |
| C2 | **Bulan dengan penjualan tetapi tanpa Penerimaan Barang Jadi tidak pernah bisa ditutup** (checklist *Ada barang jadi yang diterima*), padahal penjualannya membuat bulan itu "beraktivitas". Bulan berikutnya pun tertahan (*Fiscal period sebelumnya sudah ditutup*), begitu juga tutup tahun buku. HPP penjualan bulan itu tidak pernah terbentuk. Tabel kasus tepi di script 03 menulis "Terjual tanpa produksi bulan itu → HPP = V awal × terjual ÷ Q awal": hitungannya memang begitu, tetapi checklist menolaknya | **Terbuka** — perlu keputusan: izinkan Penutupan tanpa hasil bila ada penjualan atau WIP |
| C3 | **Penerimaan Lain-lain (Stock Receipt) menerima Barang Jadi Makloon** bernilai 0. Qty itu bukan hasil produksi dan bukan penjualan, jadi checklist *Qty persediaan cocok dengan stok* gagal dan periode tidak bisa ditutup | **Terbuka** — usul: tolak Barang Jadi Makloon di Penerimaan Lain-lain seperti di Stock Adjustment (`MAKLOON_GOODS_REFUSED`) |
| C4 | **Bulan yang hanya berisi retur diterima dianggap Tanpa Aktivitas** (`activeDays` tidak membaca Receipt Note `sales_return`). Bulan itu dilewati, qty retur tidak masuk Penutupan mana pun, dan Penutupan bulan berikutnya gagal di cek qty | **Terbuka** — usul: Receipt Note `sales_return` barang jadi ikut dihitung aktivitas |
| C5 | **Akrual atau penyusutan lewat jurnal manual ke akun beban Makloon tidak masuk BOP** (BOP hanya dari Pengeluaran Biaya, M23), tetapi akunnya ikut terkunci setelah Penutupan. Biaya itu menjadi beban periode, tidak pernah masuk HPP | Perilaku yang disengaja (M9, M23); jangan pakai akun beban Makloon untuk akrual bila ingin terserap |
| C6 | Saldo Awal Kas & Bank tidak menulis jurnal (P27), sehingga GL bank negatif sebesar pembayaran | Diketahui (§17); bukan celah Makloon |

Catatan untuk developer: Invoice Penjualan membuat faktur pajaknya lewat hook yang diisi Server Action
(`createTaxDocsForInvoice`). Tes yang memanggil `transitionInvoice` tanpa hook membuat cek pajak
`db:reconcile` gagal; tes ini meneruskan hook yang sama.

## 8. Peta tes

| Tes | Membuktikan |
| --- | --- |
| *02–12/03* | bahan, biaya dengan biaya bank, akrual, penerimaan nilai 0 |
| *15–16/03* | alur penjualan lengkap, Delivery Note tanpa jurnal, Invoice hanya pendapatan |
| *18–22/03* | retur tanpa jurnal, Credit Note dari Receipt Note, kirim ulang |
| *26/03* | QC Inspection barang jadi |
| *halaman Penutupan* | qty terjual bersih, BOP, Draft memblokir, WIP Akhir wajib |
| *31/03* | seluruh angka §4–§5 |
| *db:reconcile* | semua cek tetap di baseline |
| *setelah ditutup* | kunci periode dan akun |
| *GAP-1 … GAP-3* | C2, C3, C4 seperti perilaku aplikasi hari ini; tes ini berubah saat celahnya diputuskan |
