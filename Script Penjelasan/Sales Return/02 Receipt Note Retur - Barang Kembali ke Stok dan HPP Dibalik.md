# Receipt Note retur — barang kembali ke stok dan HPP dibalik

| Bagian | File |
| --- | --- |
| Cek dan posting purpose `sales_return` | `src/lib/erp/receipt-note.ts` (`checkReturnReceipt`, `postReturnReceipt`) |
| Pilihan Sales Return dan lot | `returnReceiptOptions` (`receipt-note.ts`) |
| Stok | `src/lib/erp/inventory.ts` (`receiveStock`) |
| Form | `ReceiptNoteForm` (satu form untuk semua purpose, P373), dialog lot `ReturnLotDialog` |
| Perilaku per purpose | `src/lib/erp/receipt-note-purposes.ts` |

Aturan: P289, P290, P114, P268, P381, SR7, SR19–SR22. Angka contoh diuji `tests/sales-return.test.ts`.

## 1. Yang perlu dipahami

1. **Satu tabel dengan Receipt Note pembelian, posting per purpose** (P268). Seri nomornya sama,
   `RN/…` atau `RN-NP/…`, mengikuti PO Customer Sales Return-nya.
2. **Sumbernya satu Sales Return Open.** Qty baris tidak melebihi sisa baris retur.
3. **Barang kembali dengan No. Stok yang sama** seperti saat keluar. Lot dipilih dari baris tracking
   Delivery Note asal, masing-masing tidak melebihi yang belum kembali.
4. **Status stok dipilih per lot.** Barang rusak bisa langsung masuk Diblokir atau Karantina.
   Lokasi dipilih bila gudang memakai lokasi.
5. **Nilainya nilai saat keluar**, bukan rata-rata hari ini. Tidak ada harga, PPN atau piutang.

Dibuat dari menu Receipt Note → *Buat Receipt Note* → **Tujuan** *Penerimaan Retur Penjualan* (P373). Form yang sama
dengan penerimaan pembelian; yang berbeda diatur katalog purpose: sumbernya Sales Return, satuan dasar, tidak pernah
ditimbang, lot diambil dari Delivery Note, status stok dipilih. Baris dicentang di *Pilih dari Sales Return* (Qty
Retur, Sudah Diterima, Sisa), lalu Qty diketik langsung di baris. Nilai tampil sebagai perkiraan selama Draft.

## 2. Nilai

Per baris tracking Delivery Note asal, kumulatif (P112, P114):

```
nilai kembali = round(cost keluar × (sudah kembali + qty ini) ÷ qty keluar)
              − nilai yang sudah kembali sebelumnya
```

Retur penuh berjumlah **tepat** biaya keluarnya, berapa kali pun dicicil.

## 3. Jurnal

```
Dr  Persediaan (Kategori Item, else Account Mapping)   nilai kembali
    Cr  HPP (Kategori Item, else Account Mapping)          nilai kembali
```

Persis kebalikan jurnal Delivery Note. Tanpa partner. Konfirmasi Posting menampilkan jurnal ini
lewat dry run (P103).

## 3a. Barang yang sudah ditagih: Credit Note ikut terbit (P381)

Bila barang yang kembali **sudah ditagih** Invoice yang diposting, posting Receipt Note ini juga
membuat dan memposting **Credit Note Penjualan dalam transaksi yang sama** (SR19), satu per Invoice,
untuk seluruh yang kembali sesudah ditagih dan belum dipegang Credit Note lain.

| Hal | Aturan |
| --- | --- |
| Tanggal | Tanggal Terima, atau tanggal Invoice bila Invoice lebih baru (SR20) |
| No. Nota Retur customer, catatan | dari Sales Return; catatan menyebut Sales Return dan Receipt Note |
| Kredit | terbuka, tidak memotong Invoice (P330, SR21) |
| Barang belum ditagih | tidak ada Credit Note; Invoice berikutnya menagih qty bersih (script 03) |
| Konfirmasi Posting | dry run dua jurnal: Persediaan / HPP, lalu Retur Penjualan · PPN Keluaran / Piutang (SR22) |
| Credit Note gagal dibuat (mapping kosong, periode terkunci) | Receipt Note ikut ditolak dengan pesannya |

Modul Receipt Note tidak mengenal dokumen Finance: Server Action mengoper `creditReturnedGoods`
(`ar-credit-note.ts`) sebagai hook `creditReturn`, pola yang sama dengan hook pajak. **Skrip atau test yang
memposting tanpa hook itu tidak membuat Credit Note.**

## 4. Contoh

Lot G1 100 PCS senilai Rp1.000.000. Delivery Note mengirim 40 PCS: HPP Rp400.000.
Sales Return 10 PCS disetujui, diterima dua kali.

| Receipt Note | Qty | Status | Nilai |
| --- | ---: | --- | ---: |
| RN pertama | 4 | Tersedia | round(400.000 × 4/40) = **40.000** |
| RN kedua | 6 | 5 Tersedia, 1 Diblokir | round(400.000 × 10/40) − 40.000 = **60.000** |

| Jurnal RN kedua | Debit | Kredit |
| --- | ---: | ---: |
| Persediaan | 60.000 | |
| HPP | | 60.000 |

Setelah RN kedua:

| Yang berubah | Nilai |
| --- | ---: |
| Saldo lot G1 Tersedia | 60 + 4 + 5 = **69** |
| Saldo lot G1 Diblokir | **1** |
| `sal_return_line.received_qty` | 10 → Sales Return **tutup sendiri** |
| `log_delivery_note_line.returned_qty` | 10 |

## 5. Yang ditolak

| Keadaan | Pesan |
| --- | --- |
| Qty melebihi sisa Sales Return (11 dari 10) | *Melebihi sisa Sales Return* |
| Lot tanpa status stok | minta status stok |
| Posting saat lot belum sama dengan qty baris | *Lengkapi lotnya* |
| Tutup Sales Return selama ada Receipt Note Draft | *…Receipt Note Draft…* |

## 6. Layar

Baris hanya memuat Qty dan ringkasan lot (*n lot · terbagi / Qty*) dengan tombol **Atur Lot**
(P290). Di dialog, tiap lot yang keluar di Delivery Note menjadi baris (No. Stok, Kadaluarsa,
Bisa Kembali), diisi Status Stok, Lokasi dan Qty. *Bagi* menambah baris lot yang sama untuk status
atau lokasi lain.

## 7. Cek

`npm run db:reconcile`: Receipt Note retur yang diposting bernilai Σ lotnya, dan jurnalnya membalik
HPP tepat sebesar itu; lot tidak kembali melebihi qty atau nilai keluarnya; `returned_qty` = Σ
Receipt Note retur posted, di Sales Return dan di Delivery Note.
