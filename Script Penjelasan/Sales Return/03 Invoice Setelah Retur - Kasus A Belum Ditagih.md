# Invoice setelah retur — Kasus A, barang belum ditagih

| Bagian | File |
| --- | --- |
| Qty yang bisa ditagih | `src/lib/erp/delivery-note.ts` (`invoiceSourceLines`) |
| Invoice | `src/lib/erp/ar-invoice.ts` |

Aturan: P291, `Sales-Return-Plan.md` §2.1. Angka contoh diuji `tests/sales-return.test.ts`.

## 1. Yang perlu dipahami

1. **Barang yang kembali sebelum ditagih tidak punya piutang, pendapatan atau PPN** untuk dikoreksi.
   Cukup Sales Return dan Receipt Note (script 01–02). Tidak ada Credit Note, tidak ada Nota Retur.
2. **Invoice menagih qty Delivery Note dikurangi yang sudah diretur** (`returned_qty`).
   Form, cek dan posting Invoice memakai angka yang sama.
3. **Harga tetap dari PO Customer**, dibagi kumulatif (P112). Jadi Invoice yang menagih qty bersih
   tidak menggeser angka Invoice lain atas baris order yang sama.
4. Baris yang **sudah diretur seluruhnya** tidak bisa dicentang di *Pilih Surat Jalan* (lencana
   *Diretur*). Baris sebagian menampilkan *diretur n* di bawah Qty.
5. Invoice Draft yang dibuat sebelum retur **dihitung ulang saat Posting**.

Retur yang datang **sesudah** Invoice diposting tidak mengubah Invoice. Itu Kasus B: Credit Note dibuat
dengan tangan bila customer diganti uang (P402, script 04).

## 2. Angka

```
Qty ditagih = qty Delivery Note − returned_qty
DPP         = bagian kumulatif DPP baris PO Customer untuk qty itu
PPN         = round(12 % × round(DPP × 11/12))
```

## 3. Contoh

Delivery Note 40 PCS, 10 sudah kembali (script 02). Harga Rp1.000, Kena PPN, Exclude.

| Angka | Nilai |
| --- | ---: |
| Qty ditagih | 40 − 10 = **30** |
| DPP | 30.000 |
| DPP Nilai Lain | round(30.000 × 11/12) = 27.500 |
| PPN | round(12 % × 27.500) = 3.300 |
| Total, item Invoice | **33.300** |

| Jurnal Invoice | Debit | Kredit |
| --- | ---: | ---: |
| Piutang Usaha (customer) | 33.300 | |
| Penjualan | | 30.000 |
| PPN Keluaran | | 3.300 |
| HPP | 300.000 | |
| Barang Terkirim Belum Ditagih (customer) | | 300.000 |

Delivery Note menaruh 400.000 di Barang Terkirim Belum Ditagih, dua Receipt Note mengambil 100.000, dan
Invoice memindahkan sisanya ke HPP. Akun perantara kembali nol (P413).

## 4. Cek

`npm run db:reconcile`: qty Invoice ada di antara qty Delivery Note − retur dan qty Delivery Note
(bukan lagi harus sama persis), karena retur sesudah Invoice tidak mengubahnya.
