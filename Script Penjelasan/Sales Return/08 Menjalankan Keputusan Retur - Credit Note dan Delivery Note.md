# 08 Menjalankan Keputusan Retur — Credit Note dan Delivery Note

> P413, P418, langkah 17–18 (P421, P422). Keputusannya sendiri di script 09. Pengajuan Pengiriman Kembali (`PPK/…`) sudah tidak ada: barang dikirim langsung dari Keputusan Retur.

| Bagian | File |
| --- | --- |
| Baris yang bisa dijalankan, pelepasan, tutup sendiri | `src/lib/erp/return-decision.ts` (`decisionsToCarry`, `carryOutDecision`) |
| Nilai yang ditahan | `src/lib/erp/receipt-note.ts` (`releaseHeldReturn`) |
| Ganti Uang | `src/lib/erp/ar-credit-note.ts` |
| Ganti Barang, Dikembalikan | `src/lib/erp/delivery-note.ts` (purpose `return_redelivery`) |

## 1. Dokumen mana untuk hasil apa

| Hasil | Dibuat di | Qty | Lot |
| --- | --- | --- | --- |
| **Ganti Uang** | Finance › Invoice › Credit Note Penjualan | terkunci, baris utuh, satu Credit Note per Invoice | – |
| **Ganti Barang** | Persediaan › Delivery Note, Tujuan *Pengiriman Kembali Retur* | boleh bertahap, sampai sisa baris | lot apa pun yang **Tersedia** di gudang yang dipilih |
| **Dikembalikan** | sama | boleh bertahap | **hanya lot yang diterima** Receipt Note itu, status apa pun |

Hanya keputusan **Open** yang ditawarkan. Gudang Delivery Note dimulai dari gudang Receipt Note-nya. Tidak ada Invoice untuk Delivery Note ini.

## 2. Nilai yang ditahan

Saat barang yang sudah ditagih diterima, nilainya masuk **Penampung Retur Penjualan** (kewajiban, per customer) dan dicatat di `log_receipt_note_line.base_held_amount`. Setiap posting melepas bagiannya:

```
dilepas = round(nilai tertahan × qty ÷ qty yang belum dijalankan)
```

Pelepasan terakhir mengambil semuanya, jadi akun ini selalu kembali ke nol.

## 3. Jurnal

```
Credit Note (Ganti Uang)
Dr  Retur Penjualan                         DPP
Dr  PPN Keluaran                            PPN
    Cr  Piutang Usaha (customer)                Total
Dr  Penampung Retur Penjualan (customer)    dilepas
    Cr  HPP                                     dilepas

Delivery Note (Ganti Barang, Dikembalikan)
Dr  Penampung Retur Penjualan (customer)    dilepas
Dr/Cr  Selisih Retur Penjualan              nilai stok keluar − dilepas
    Cr  Persediaan                              nilai stok keluar (rata-rata bergerak)
```

HPP hanya turun untuk barang yang diganti uang. Barang Jadi Makloon ditahan dengan nilai 0, jadi Delivery Note-nya tanpa jurnal.

**Retur yang diterima sebelum langkah 17** sudah mengurangi HPP saat diterima (`base_held_amount` kosong). Credit Note-nya tidak menyentuh HPP lagi, dan Delivery Note-nya Dr HPP / Cr Persediaan.

## 4. Contoh: 30 PCS kembali setelah ditagih, 15 / 10 / 5

Dijalankan `tests/sales-return.test.ts`. Nilai kembali 300.000 (10.000 per PCS); harga jual 1.000.

| Kejadian | Penampung | HPP |
| --- | ---: | ---: |
| Receipt Note 30 PCS, status bukan Tersedia | 300.000 | 0 |
| Delivery Note 1: Ganti Barang 4 dari lot lain | 260.000 | 0 |
| Delivery Note 2: Ganti Barang 6 dan Dikembalikan 5 dari lot retur | 150.000 | 0 |
| Credit Note 15 (DPP 15.000) | **0** | **−150.000** |

Persediaan turun sebesar rata-rata saat itu; bedanya dengan 150.000 ada di Selisih Retur Penjualan. Sesudah Credit Note, keputusan **menutup sendiri** (Riwayat: *Ditutup — seluruhnya dijalankan*).

## 5. Yang ditolak

| Keadaan | Pesan |
| --- | --- |
| Lot Diblokir untuk Ganti Barang | *diganti hanya dari lot berstatus Tersedia* |
| Lot lain untuk Dikembalikan | *dikembalikan hanya dari lot yang diterima …* |
| Qty lebih dari sisa baris | *Melebihi sisa keputusan* |
| Credit Note kedua atas baris yang sama | *sudah ada Credit Note-nya* |
| Tutup selama ada Credit Note atau Delivery Note Draft | nomor Draft-nya disebut |
| Credit Note Draft yang dibuat sebelum ada keputusan | hanya bisa dibatalkan |

Bila lot retur sudah terpakai, sisanya diputuskan ulang: *Tutup* keputusan, lalu buat yang baru.

## 6. Di mana terlihat

- Ubin **Ganti Uang, Belum Dibuat Credit Note** (register Credit Note) dan **Keputusan Retur, Belum Dikirim** (register Delivery Note).
- Tab **Dokumen Terkait** di Keputusan Retur; tab **Posisi Retur** di Sales Return.

## 7. Cek

`npm run db:reconcile`: Penampung Retur Penjualan = Σ nilai tertahan per customer, dan nol setelah semua dijalankan; qty dijalankan = Credit Note atau Delivery Note diposting; keputusan Open yang sudah dijalankan penuh harus Ditutup; satu baris Ganti Uang paling banyak satu Credit Note; Dikembalikan hanya memakai lot yang kembali. Penutupan HPP Makloon menghitung barang yang dikirim di sini sebagai terjual (SR30).
