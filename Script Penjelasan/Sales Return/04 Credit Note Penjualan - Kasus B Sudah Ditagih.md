# Credit Note Penjualan — Kasus B, barang sudah ditagih

| Bagian | File |
| --- | --- |
| Cek, simpan, posting | `src/lib/erp/ar-credit-note.ts` |
| Status | `src/lib/erp/ar-credit-note-workflow.ts` |
| AR item *Retur* | `src/lib/erp/ar-item.ts` (`createArItem`) |
| Penerimaan membaca Invoice bersih | `postedCreditsByInvoices` (`ar-credit-note.ts`), `arReturnAppliedByDocument` (`ar-item.ts`) |
| Form | `src/components/finance/credit-note-form.tsx` |

Aturan: P292, P293, P329, P330, P335, P402, P404, P413, P421, SR2, SR41, SR8, SR9, SR11, SR12, SR16. Angka contoh diuji
`tests/sales-return.test.ts`.

## 1. Yang perlu dipahami

0. **Credit Note dibuat dengan tangan dari Keputusan Retur yang Open, hanya untuk baris *Ganti Uang*** (SR41,
   P421). Pilih Keputusan Retur, lalu Invoice yang menagih barangnya. Qty mengikuti keputusan, utuh, dan
   tidak diketik di sini. Credit Note itulah nota returnya. Bila diganti barang, tidak ada Credit Note.
1. **Satu Credit Note untuk satu Invoice Penjualan yang sudah diposting** (SR9). Nama *Credit Note*,
   bukan *Nota Retur*: di Indonesia Nota Retur adalah dokumen pajak buatan pembeli (SR8).
2. **Angkanya dari baris Invoice** yang menagih barang itu. Ruangnya hanya barang yang kembali
   **sesudah** ditagih, dikurangi Credit Note hidup lain.
3. **Angkanya bagian kumulatif baris Invoice** (P112), DPP dan PPN penuh. Tidak dihitung ulang dari harga.
4. **Credit Note tidak pernah memotong Invoice-nya sendiri** (P330). Posting melahirkan AR item
   *Retur* yang terbuka utuh, kredit customer, sampai dipotongkan atau dikembalikan (script 05).
5. **Penjualan dan PPN Keluaran turun di periode retur**, saat Credit Note diposting, tidak menunggu penerapan.

## 2. Ruang kredit

```
kembali sesudah ditagih = returned_qty − (qty Delivery Note − qty ditagih)
bisa dikredit           = kembali sesudah ditagih − Σ Credit Note hidup lain (Draft dan Diposting)
```

Ruang ini pengaman; qty-nya sendiri dari keputusan. Satu baris keputusan paling banyak satu Credit Note hidup, Draft ikut menahan.

## 3. Angka

Per baris Invoice, kumulatif atas Credit Note yang sudah diposting:

```
DPP kredit = round(DPP baris × (sudah dikredit + qty ini) ÷ qty baris) − DPP sudah dikredit
PPN kredit = sama, atas PPN baris
Total      = DPP + PPN
```

## 4. Jurnal

```
Dr  Retur Penjualan (Account Mapping)     DPP
Dr  PPN Keluaran                          PPN
    Cr  Piutang Usaha (customer)              Total
Dr  Penampung Retur Penjualan (customer)  nilai barang yang ditahan
    Cr  HPP                                   sama
```

Dua baris terakhir dalam rupiah, tidak ada untuk Barang Jadi Makloon dan untuk retur yang diterima
sebelum P421 (HPP-nya sudah dibalik saat diterima). Rumus pelepasannya di script 08.

AR item *Retur* lahir sebesar Total (arah Decrease). Konfirmasi Posting memakai dry run (P103).
Valas: base pada kurs Invoice.

## 5. Contoh

Invoice menagih 30 PCS: DPP 30.000, PPN 3.300, total 33.300 (script 03). Lalu 5 PCS lagi kembali
lewat Receipt Note, diputuskan *Ganti Uang* dalam dua keputusan, 2 lalu 3 PCS. Ruang kredit: 15 − (40 − 30) = **5**.

| Kejadian | Hasil |
| --- | --- |
| Credit Note tanpa keputusan | ditolak |
| Credit Note A dari keputusan pertama, 2 PCS (Draft) | Credit Note kedua dari keputusan itu ditolak |
| Credit Note B dari keputusan kedua, 3 PCS (Draft) | sisa ruang 0 |

| Credit Note | DPP | PPN | Total |
| --- | ---: | ---: | ---: |
| A, 2/30 | round(30.000 × 2/30) = 2.000 | round(3.300 × 2/30) = 220 | **2.220** |
| B, 5/30 kumulatif | round(30.000 × 5/30) − 2.000 = 3.000 | round(3.300 × 5/30) − 220 = 330 | **3.330** |

| Jurnal A + B | Debit | Kredit |
| --- | ---: | ---: |
| Retur Penjualan | 5.000 | |
| PPN Keluaran | 550 | |
| Piutang Usaha (customer) | | 5.550 |
| Penampung Retur Penjualan (customer) | 50.000 | |
| HPP | | 50.000 |

Sesudah posting: item Invoice **tetap 33.300**, dua item Retur terbuka 2.220 dan 3.330.

Kedua kredit lalu dipotongkan ke Invoice ini (script 05): item Invoice 33.300 − 5.550 = **27.750**,
kedua item Retur 0.

### Contoh: barang diterima dulu, Credit Note menyusul (P402)

Delivery Note kedua 10 PCS, Invoice kedua: DPP 10.000, PPN 1.100, total 11.100. Lima PCS kembali
(Sales Return dengan No. Nota Retur `NR-0380`). Konfirmasi Posting Receipt Note menampilkan **dua baris
jurnal** (Persediaan / Penampung Retur). Setelah Posting tidak ada Credit Note dan item Invoice tetap 11.100. Lalu
kelimanya diputuskan Ganti Uang, dan Credit Note 5 PCS dibuat dan diposting dengan tangan:

| Hasil | Nilai |
| --- | ---: |
| Credit Note | diposting, No. Nota Retur `NR-0380`, DPP 5.000, total **5.550** |
| Item Retur | 5.550, terbuka utuh |
| Credit Note berikutnya atas Invoice itu | ditolak, tidak ada lagi yang kembali |
| Penerimaan untuk Invoice kedua | total 11.100 (tidak turun), DPP / basis PPh 5.000 (SR16) |

## 6. Dampak ke Penerimaan dan PPh

Penerimaan dari Customer membaca Invoice **bersih** (P293):

```
Total ditagih = total Invoice − kredit yang sudah diterapkan ke itemnya
DPP (basis PPh) = DPP Invoice − DPP Credit Note diposting atas baris itu      ← SR16
```

| Angka penerimaan | Nilai |
| --- | ---: |
| Total | 33.300 − 5.550 = 27.750 |
| DPP | 30.000 − 5.000 = 25.000 |
| PPN | 2.750 |

Penerimaan 27.751 ditolak; 27.750 melunasi Invoice, item Invoice 0.

**Basis PPh turun saat Credit Note diposting, apa pun penggunaannya** (SR16). Kredit dari Credit
Note **lain** yang diterapkan ke sebuah Invoice mengurangi tagihannya, tetapi tidak basis PPh-nya.

## 7. Laporan

| Laporan | Yang tampil |
| --- | --- |
| Buku Piutang / Saldo Piutang, buku *Piutang Usaha* | item Retur dengan arah dibalik: lahir *Credit Note* (mengurangi), dipakai *Retur Dipakai Invoice* (menambah kembali); item Invoice turun oleh *Retur Diterapkan* |
| Umur Piutang | kolom **Kredit Retur** untuk item Retur terbuka, tidak di-aging, mengurangi Posisi Bersih |
| Halaman Credit Note | tab **Penggunaan Kredit**: Penerapan Kredit dan Pengembalian Dana yang memakainya (P335) |

## 8. Belum dibangun

- **No. Nota Retur customer** disimpan tetapi masih opsional. Menjadi wajib untuk customer PKP setelah
  modul Pajak dibuka (SR6).
- **Nota Retur di modul Pajak** dan **Perlu Pembetulan bukti potong** bila PPh sudah dipotong
  sebelum retur (QR2): menunggu modul Pajak (MC19).

## 9. Cek

`npm run db:reconcile`: Credit Note posted punya item Retur sebesar totalnya dan jurnal; header =
Σ baris; hanya mengkredit yang kembali sesudah ditagih; tidak melebihi qty baris Invoice; Piutang
Usaha = item Invoice − item Retur per customer; sisa Invoice = total − dibayar − retur diterapkan;
PPN Keluaran GL + PPN Credit Note = faktur.
