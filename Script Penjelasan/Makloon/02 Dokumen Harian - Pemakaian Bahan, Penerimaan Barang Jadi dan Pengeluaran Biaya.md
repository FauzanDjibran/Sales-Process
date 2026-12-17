# Dokumen harian — Pemakaian Bahan, Penerimaan Barang Jadi dan Pengeluaran Biaya

Langkah 1–4 dan 7–9 cerita contoh. Aturan: P400, M14, M18, M23. Diuji `tests/makloon-documents.test.ts`
dan `tests/makloon-flow.test.ts`.

Ketiga dokumen memakai satu workflow (`makloon-doc-workflow.ts`) dan satu komponen aksi: Draft →
langkahnya → selesai; *Batalkan* hanya Draft, dengan alasan. Setiap posting menahan fiscal period
(P222) dan **ditolak bila periodenya sudah ditutup HPP Makloon** (script 03).

## 1. Pemakaian Bahan (`MKI/…`)

Bahan keluar dari gudang dan **langsung menjadi WIP kelompok**. Tidak ada barang yang berpindah ke
tempat produksi dan tidak ada saldo produksi per lot: WIP Makloon hanya angka di akun.

| Bagian | Isi |
| --- | --- |
| Header | Tanggal, **Kelompok HPP** (pemilik bahan, M5), Gudang (milik user, P301), Catatan |
| Baris | dari *Pilih Stok*: bucket **Tersedia** (lot · lokasi · status) yang ber-qty; barang jadi Makloon tidak ditawarkan |
| Qty | dalam satuan dasar, 4 desimal, kecuali mengambil seluruh isi bucket (P359) |
| Tabel | `mkl_issue`, `mkl_issue_line`, `mkl_issue_tracking` (satu baris per pick) |

**Posting:** `issueStock` per pick pada rata-rata bergerak (P114), stok kurang ditolak; nilai yang
dilepas disimpan di pick, baris dan header (`base_cost_amount`); lalu satu jurnal:

```
Dr WIP Makloon (Account WIP kelompok)      nilai yang dilepas
   Cr Persediaan (Kategori Item bahan, fallback Account Mapping)
```

Konfirmasi Posting menampilkan jurnal lewat dry run (P103).

**Contoh** (bahan 100 kg senilai 1.000.000, rata-rata 10.000/kg):

| Dokumen | Kelompok | Qty | Nilai dilepas | Pool bahan sesudahnya |
| --- | --- | ---: | ---: | --- |
| MKI Juni #1 | A | 30 kg | 300.000 | 70 · 700.000 |
| MKI Juni #2 | B | 20 kg | 200.000 | 50 · 500.000 |
| MKI Juli | A | 10 kg | 100.000 | 40 · 400.000 |

Jurnal MKI Juni #1: Dr WIP A 300.000 / Cr Persediaan 300.000.

## 2. Penerimaan Barang Jadi (`MKR/…`)

Barang jadi masuk gudang tiap hari, **qty saja, nilai 0** (M18).

| Bagian | Isi |
| --- | --- |
| Header | Tanggal, Gudang (milik user, bukan Gudang Transit), Catatan |
| Baris | hanya Item **Barang Jadi Makloon**; qty dalam satuan Kelompok HPP-nya; **No. Stok** baru dan unik (W10), kosong = otomatis `<no>-<baris>` saat Terima; Kadaluarsa bila Item memerlukan; Lokasi bila gudang memakai lokasi; Status stok (default Tersedia) |
| Tabel | `mkl_receipt`, `mkl_receipt_line` (Kelompok HPP disalin dari Item; `tracking_id` diisi saat Terima) |

**Terima:** `receiveStock` per baris dengan **nilai 0, tanpa jurnal**. Barang langsung tampil di Kartu
Stok dan Saldo Stok dan bisa dijual, ditransfer, dipilih per lot (FEFO). Kelompok yang sudah punya
penerimaan Diterima tidak bisa mengganti satuannya.

**Contoh:** Juni FG-A 100 pcs, FG-B 60 pcs; Juli FG-A 40 pcs. Qty inilah yang menjadi **qty hasil**
di Penutupan, dasar pembagian BOP dan biaya.

## 3. Pengeluaran Biaya (`MKP/…`)

Semua biaya produksi (BOP) yang dibayar langsung: gaji, listrik, sewa, dan sebagainya (M21, M23).
**Tanpa partner** (M14): pihak luar tidak perlu dijadikan Supplier. Tidak ada hutang atau AP item.
Tagihan Biaya Makloon (biaya lewat hutang) **ditunda** (M23).

| Bagian | Isi |
| --- | --- |
| Header | Tanggal, Kas & Bank (rupiah), Dibayar Kepada (teks bebas), No. Referensi, Catatan |
| Tab *Biaya* | baris Jenis Biaya Makloon · Deskripsi · Jumlah (rupiah utuh, > 0); gaji gelondongan satu baris (M10) |
| Kotak total | Biaya, **Biaya bank** (diketik, ditanggung perusahaan), Dana keluar dari bank |
| Draft | kartu *Dampak Transaksi* Kas & Bank (P243); register dengan ubin Saldo Kas & Bank |
| Tabel | `mkl_cost_payment`, `mkl_cost_payment_line` (akun beban disalin saat Posting) |

**Posting**, satu transaksi: Buku Kas & Bank Out sebesar total + biaya bank (overdraw per hari ditolak,
P221), lalu jurnal:

```
Dr Beban (akun Jenis Biaya) per baris
Dr Beban Bank                              biaya bank
   Cr Kas & Bank                           total + biaya bank
```

Dokumen ini **tidak** muncul di menu Pengeluaran bersama; Buku Kas & Bank menyebut nomornya lewat
`document-numbers.ts`, seperti Transfer.

**Contoh:**

| Dokumen | Baris | Jurnal |
| --- | --- | --- |
| MKP Juni | Gaji 300.000; Listrik 100.000 | Dr Beban Gaji 300.000, Dr Beban Listrik 100.000 / Cr Kas & Bank 400.000 |
| MKP Juli | Listrik 50.000 | Dr Beban Listrik 50.000 / Cr Kas & Bank 50.000 |

Biaya bank 0 di contoh. BOP periode = Σ baris Pengeluaran Biaya diposting dalam periode itu (biaya bank
tidak termasuk BOP).

## 4. Penjualan barang jadi

Alurnya tidak berubah: PO Customer → Sales Order → Delivery Order → Delivery Note → Invoice. Satu
perbedaan: baris barang jadi Makloon keluar dengan **nilai 0**, jadi Delivery Note **tidak menulis
jurnal HPP** untuk baris itu (baris barang lain di Delivery Note yang sama tetap menulis HPP). Invoice
tetap membukukan penjualan dan PPN seperti biasa.

Pengiriman kembali barang retur (`return_redelivery`, P407) juga dihitung terjual; retur yang
diterima (Receipt Note `sales_return`) masuk nilai 0 dan mengurangi qty terjual periode itu (P398).

**Contoh:** Juni Delivery Note FG-A 40 pcs, Juli 50 pcs; keduanya `journal_id` kosong.

## 5. Saldo akun setelah dokumen harian Juni (sebelum Penutupan)

| Akun | Saldo |
| --- | ---: |
| WIP A | +300.000 |
| WIP B | +200.000 |
| Persediaan bahan | 1.000.000 − 500.000 = +500.000 |
| Beban Gaji / Beban Listrik | +300.000 / +100.000 |
| Persediaan barang jadi | 0 |
| HPP | 0 |

Penjualan bulan ini belum punya HPP sampai Penutupan (script 03).
