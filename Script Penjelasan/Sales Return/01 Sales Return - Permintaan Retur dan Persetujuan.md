# Sales Return — permintaan retur dan persetujuan

| Bagian | File |
| --- | --- |
| Cek, simpan, status | `src/lib/erp/sales-return.ts` (`checkSalesReturn`, `transitionSalesReturn`) |
| Alasan, tombol per status | `src/lib/erp/sales-return-workflow.ts` (`SALES_RETURN_REASONS`) |
| Ditulis balik oleh Receipt Note | `recordSalesReturnReceived` (`sales-return.ts`) |
| Form | `src/components/sales/sales-return-form.tsx` |

Aturan: P288, SR1, SR3, SR4, SR5. Angka contoh diuji `tests/sales-return.test.ts`.

## 1. Yang perlu dipahami

1. **Satu Sales Return untuk satu PO Customer**, Open atau Ditutup. Barang dari order yang sudah
   tertutup tetap boleh kembali. PO Customer dipilih sekali, lalu terkunci.
2. **Barisnya baris Delivery Note yang sudah diposting** dari order itu, dalam **satuan dasar**.
   Satu baris Delivery Note hanya sekali per Sales Return.
3. **Sales Return tidak memposting apa pun.** Tidak ada jurnal, tidak ada stok. Ini hanya
   permintaan dan persetujuan; barang kembali lewat Receipt Note (script 02).
4. **Tidak ada tukar barang** di fase ini (SR5). Barang pengganti dikirim lewat order baru.
5. **No. Stok tidak ditentukan di sini.** Gudang memilihnya saat Receipt Note dari lot yang keluar
   di baris itu. Baris boleh mencatat **No. Stok Diklaim** (RP10), lot yang disebut customer dalam
   keluhan; harus salah satu lot yang keluar di baris Delivery Note itu (*No. Stok … tidak keluar
   di …*). Isian ini hanya petunjuk: Receipt Note mengisinya lebih dulu dan menandai bila lot itu
   tidak ikut diterima, tanpa menolak apa pun.

## 2. Header

| Isian | Aturan |
| --- | --- |
| PO Customer | Open atau Ditutup, punya Delivery Note diposting; terkunci setelah disimpan |
| Tanggal | wajib, tidak sebelum tanggal PO Customer |
| Alamat pengambilan | salah satu alamat customer order itu |
| Alasan | Barang rusak · Salah kirim · Kadaluarsa · Tidak sesuai pesanan · Lainnya (wajib dijelaskan) |
| No. / Tgl Nota Retur Customer | opsional; dibaca lagi oleh Credit Note |
| Catatan | bebas |

Daftar alasan ada di kode, bukan master.

## 3. Batas qty

Untuk tiap baris Delivery Note:

```
Bisa diretur = qty keluar − Σ retur hidup lain atas baris itu
retur hidup  = Draft, Diajukan, Open                 → memegang qty barisnya
               Ditutup                               → memegang yang sudah diterima saja
               Dibatalkan, Ditolak                   → memegang 0
```

Dicek saat Simpan dan saat Ajukan, di bawah kunci PO Customer. Qty paling banyak 4 desimal.

## 4. Siklus

```
Draft ─Ajukan─► Diajukan ─Setujui─► Open ─(semua diterima)─► Ditutup
  └─Batalkan (alasan)       └─Tolak (alasan)     └─Tutup (alasan) ─► Ditutup
```

| Langkah | Izin | Catatan |
| --- | --- | --- |
| Ajukan | `SALES_RETURN_SUBMIT` | sesudah ini tidak bisa diubah |
| Setujui, Tolak | `SALES_RETURN_APPROVE` | Tolak final, qty kembali |
| Batalkan | `SALES_RETURN_CANCEL` | hanya Draft, final, qty kembali |
| Tutup | `SALES_RETURN_CLOSE` | melepas qty yang tidak pernah datang; **ditolak selama ada Receipt Note Draft** |

Hanya Sales Return **Open** yang bisa dibuatkan Receipt Note. Begitu semua baris diterima,
ia **tutup sendiri** (*Ditutup — seluruhnya diterima*).

## 5. Contoh

Delivery Note mengirim 40 dari 100 PCS. Yang bisa diretur 40; 60 yang belum dikirim tidak ditawarkan.

| Kejadian | Bisa diretur sesudahnya |
| --- | ---: |
| Draft A 30 PCS | 10 (Draft B 11 PCS ditolak: *Melebihi sisa*) |
| Draft A diubah jadi 40 PCS (qty sendiri tidak dihitung melawan dirinya) | 0 |
| Draft A dibatalkan | 40 |
| B 40 PCS diajukan, lalu ditolak | 40 |
| C 25 PCS disetujui, baru 5 diterima, lalu Tutup | 35 (C memegang 5) |

## 6. Yang ditulis balik

| Kolom | Ditulis oleh | Dibaca oleh |
| --- | --- | --- |
| `sal_return_line.received_qty` | posting Receipt Note retur | batas qty, tutup otomatis |
| `log_delivery_note_line.returned_qty` | posting Receipt Note retur | Invoice (script 03), Credit Note (script 04) |

## 7. Cek

`npm run db:reconcile`: retur hidup atas satu baris Delivery Note tidak melebihi yang keluar;
Sales Return Open yang semuanya sudah kembali harus Ditutup; `received_qty` = Receipt Note retur
yang diposting.
