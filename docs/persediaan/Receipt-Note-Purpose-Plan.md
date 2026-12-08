# Receipt Note — satu form untuk semua purpose

> Status: **disetujui 08/12/2026 (P373); langkah 1–5 dibangun 08/12/2026; `npm test` hijau, belum dilihat di browser (build lokal gagal memuat font Google).** Keputusan RP1–RP8. Tiap langkah
> build dicatat di §7 saat selesai.

## 1. Latar

Receipt Note sudah **satu menu, satu register, satu seri nomor (`RN/…`, `RN-NP/…`), satu tabel
`log_receipt_note(_line, _tracking)`, satu server action dan satu jalur posting yang bercabang per
purpose** (P106, P268). Yang terpisah hanya **tampilan**:

| Hal | Sekarang |
| --- | --- |
| Tombol di register | *Buat Receipt Note* (pembelian) dan *Penerimaan Retur* (`?purpose=sales_return`) |
| Komponen form | `receipt-note-form.tsx` (pembelian) dan `return-receipt-form.tsx` (retur) |
| Dialog lot | `receipt-lot-dialog.tsx` dan `return-lot-dialog.tsx` |
| Halaman new / edit / view | memilih komponen dengan `purpose === SALES_RETURN` |

**Sebabnya historis, bukan keputusan.** Form retur dibuat 19/11/2026 (P289) sebagai komponen
sendiri. Sesudahnya form pembelian diperbarui sendirian: satuan alternatif (P320), penimbangan
(P321, P328), lot dalam satuan PO (P338). Kedua form makin berbeda tanpa ada keputusan bahwa
keduanya harus dipisah.

## 2. Beda perilaku per purpose

Semua perbedaan adalah perilaku, bukan bentuk data.

| Hal | `purchase_receipt` | `sales_return` |
| --- | --- | --- |
| Sumber | Purchase Order Open | Sales Return Open |
| Lawan | Supplier | Customer, dengan PO Customer (dibaca) |
| Satuan baris | satuan PO + `= n <satuan dasar>` | satuan dasar |
| Penimbangan | ya, bila Item punya Timbangan | **tidak pernah** |
| Lot | **dibuat**: No. Stok diketik atau otomatis, kadaluarsa diketik | **diambil** dari tracking Delivery Note asal |
| Status stok | Tersedia | dipilih per lot |
| Nilai | bagian kumulatif DPP PO | bagian kumulatif biaya keluar |
| Bonus, kolom Ditagih, No. SJ Supplier | ada | tidak ada |

## 3. Tabel tracking: satu, perilakunya dibedakan

`log_receipt_note_tracking` sudah memuat keduanya. Tidak ada tabel baru.

| Kolom | Pembelian | Retur |
| --- | --- | --- |
| `tracking_no`, `expiry_date`, `seq` | diketik, No. Stok baru | tidak diketik, ikut lot asal |
| `source_tracking_id` | kosong | baris `log_delivery_note_tracking` asal |
| `stock_status_id` | Tersedia | dipilih |
| `location_id`, `qty`, `base_qty`, `base_cost_amount` | dipakai | dipakai |
| `tracking_id` (buku stok) | lot baru | lot yang sama dengan saat keluar |

Pola mainstream sama: Odoo menyimpan baris lot penerimaan dan retur di satu `stock.move.line`, dan
untuk retur lotnya terisi dari pengiriman asal.

## 4. Pembanding ERP mainstream

| ERP | Penerimaan retur penjualan |
| --- | --- |
| Odoo | satu dokumen penerimaan gudang; retur dibuat dari Delivery lewat wizard *Return*, lot terisi |
| NetSuite | satu record *Item Receipt*, dibuat dari PO atau Return Authorization; form menyesuaikan sumber |
| SAP | satu alur penerimaan barang, dibedakan movement type (101 PO, 651 retur) |
| Business Central | dokumen terpisah, *Return Receipt* dari Sales Return Order |
| ERPNext | retur penjualan = Delivery Note bertanda `is_return` |

Business Central dan ERPNext memisahkan karena dokumen returnya milik sisi penjualan. Di sini sisi
penjualan sudah punya **Sales Return**; Receipt Note adalah kejadian gudangnya, berdiri sendiri
per purpose (P106). Itu pola Odoo dan NetSuite.

**Kapan menu memang perlu dipisah:** pengguna atau izin berbeda, seri nomor berbeda, persetujuan
khusus satu purpose, atau dokumennya milik modul lain. Untuk retur tidak ada yang berlaku: petugas
gudangnya sama, seri sudah satu (SR7), persetujuan terjadi di Sales Return. Bila suatu saat gudang
retur dipegang tim lain, jawabannya **izin per purpose**, bukan menu terpisah.

## 5. Keputusan

| # | Keputusan |
| --- | --- |
| RP1 | **Satu tombol *Buat Receipt Note*.** Form baru dibuka dengan **Tujuan** sebagai isian pertama — *Penerimaan Pembelian* · *Penerimaan Retur Penjualan* — lalu halaman dimuat ulang pada `?purpose=` (dan `&source=` bila sumber dipilih), seperti Stock Receipt (P340). Tujuan terkunci setelah disimpan. Tombol *Penerimaan Retur* di register hilang; *Terima Barang* dari halaman Sales Return tetap membuka `?purpose=sales_return&source=<id>`. |
| RP2 | **Satu komponen form**, isinya diatur **katalog purpose** di `receipt-note-workflow.ts` (atau `receipt-note-purposes.ts`, mengikuti `delivery-note-purposes.ts` dan `stock-receipt-purposes.ts`): kata sumber dan pemilihnya, field lawan, satuan (`order` / `base`), boleh ditimbang, mode lot (`new` / `from_source`), boleh memilih status, kolom Nilai dan Ditagih, bagian Bonus, No. SJ Supplier. |
| RP3 | **Retur memilih baris lewat dialog yang sama** — *Pilih dari Sales Return* (Qty Retur, Sudah Diterima, Sisa) — menggantikan isi otomatis, supaya baris dipilih dengan sengaja (P81) di kedua purpose. |
| RP4 | **Qty retur diketik langsung di baris**, satuan dasar, paling banyak 4 desimal (P359). Penimbangan mati untuk retur walau Item punya Timbangan. |
| RP5 | **Dua dialog lot tetap dua**, dipilih form menurut mode lot: membuat No. Stok baru tidak sama dengan memilih dari lot yang pernah keluar (dengan *Bagi* per status / lokasi). |
| RP6 | **Kolom Nilai seragam**: tampil saat Draft (perkiraan) dan setelah diposting, di kedua purpose. Sekarang retur menyembunyikannya saat Draft. |
| RP7 | **Server, tabel dan posting tidak berubah.** Pekerjaannya di UI dan katalog. |
| RP9 | **Header seragam untuk semua purpose** (user 08/12/2026, setelah review): Tujuan · **No. Referensi** (dokumen sumber, jenisnya di bawah nomor; retur menyebut PO Customer di situ) · **Partner** (supplier atau customer) · **Jenis**, lalu Tanggal Terima · Gudang · **No. Surat Jalan Partner** (`supplier_dn_no`, kini juga untuk retur) · Catatan. Purpose baru tidak menambah isian header. |
| RP10 | **No. Stok ditentukan saat terima; Sales Return boleh menyebut lot yang diklaim** (user 08/12/2026, setelah membandingkan SAP, NetSuite, Odoo, Business Central, ERPNext: yang mengikat adalah penerimaan fisik). Baris Sales Return punya `claimed_tracking_no` opsional, salah satu lot yang keluar di baris Delivery Note-nya. Receipt Note retur mengisi lot itu lebih dulu, menandainya *diklaim*, dan menyebutnya di ringkasan bila tidak ikut diterima. Tidak menolak apa pun: label yang dibaca gudang yang berlaku. Satu lot per baris. |
| RP8 | **Purpose berikutnya cukup satu baris katalog** — retur pembelian / Debit Note (SR18) memakai mode lot `from_source` dari Receipt Note asal. |

## 6. Yang tidak berubah

- `log_receipt_note(_line, _tracking, _weighting)`, migrasi: tidak ada.
- `checkReturnReceipt` / `postReturnReceipt` dan jalur pembelian di `receipt-note.ts`.
- Nomor, izin `RECEIPT_NOTE_*`, jurnal, `db:reconcile`.
- Penimbangan dan bonus pembelian (P321, P328, P336), lot dalam satuan PO (P338).

## 7. Langkah build

Satu commit per langkah, berhenti untuk review.

| # | Langkah | Selesai bila |
| --: | --- | --- |
| 1 ✓ | **Katalog purpose** (RP2) — `receipt-note-purposes.ts`: pindahkan semua beda §2 ke katalog; kedua form lama membacanya tanpa beda tampilan | test katalog; kedua form tampil seperti sebelumnya |
| 2 ✓ | **Satu form** (RP2, RP5, RP6) — dibangun bersama langkah 1, karena form lama langsung dihapus: `receipt-note-form.tsx` menerima purpose, memakai dialog lot menurut mode lot; `return-receipt-form.tsx` dihapus; halaman new / edit / view memakai satu komponen | pembelian (dengan penimbangan dan bonus) dan retur bisa dibuat, diubah, diposting di browser; `npm test`, lint, build |
| 3 ✓ | **Tujuan di form baru** (RP1): isian Tujuan di form baru (Select, memuat ulang `?purpose=`; sumber tetap dipilih di halaman), satu tombol di register. Halaman Sales Return tidak punya tombol *Terima Barang* lagi sejak P308 T1, jadi tidak ada yang perlu dipertahankan; `?purpose=&source=` (atau `&sr=`) tetap bisa dibuka langsung | dari register dan dari Sales Return sampai ke form yang benar |
| 4 ✓ | **Baris retur lewat dialog** (RP3, RP4): `receipt-note-line-picker.tsx` menerima baris Sales Return (*Qty Retur*, Sudah Diterima, Sisa); retur baru mulai tanpa baris | retur sebagian dan penuh di browser; batas sisa tetap ditolak server |
| 5 ✓ | **Dokumentasi**: script `Script Penjelasan/Sales Return/02` dan `Purchasing/04` menyebut satu form; `Claude-ERP.md` mencatat selesai | dicek ulang di layar |

## 8. Pertanyaan terbuka

| # | Hal |
| --- | --- |
| QP1 | Nama Tujuan di layar: *Penerimaan Pembelian* / *Penerimaan Retur Penjualan*, atau mengikuti label katalog lain (*Pembelian* / *Retur Penjualan*)? Default: yang pertama. |
| QP2 | Perlu izin per purpose (mis. `RECEIPT_NOTE_RETURN_CREATE`) sekarang, atau ditunda sampai ada tim berbeda? Default: ditunda. |
