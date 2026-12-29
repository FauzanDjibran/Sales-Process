# Keputusan Retur Pembelian — Plan

> **Penerapan Kredit (B5) dibangun 29/12/2026 (P432)** dan Pengembalian Dana Supplier (B6) 29/12/2026 (P431); kata *ditunda* di bawah untuk keduanya tidak berlaku lagi.
>
> **Disepakati 27/12/2026 (P423, user). Dibangun 27/12/2026 (P424), langkah 7 dan 8 sekaligus.**
> Cermin `penjualan/Sales-Return-Decision-Plan.md` (P413, P418–P422) dengan peran dibalik.
> Melanjutkan `Purchase-Return-Plan.md`: langkah 1–4 yang sudah dibangun (P384, P385, P392,
> P393) dipakai, **§13 karantina (P417) ditunda** dan tidak dipakai di sini.

## 1. Ringkasan

Retur pembelian memakai pola dan bentuk tabel yang sama dengan retur penjualan:

- **Belum ditagih supplier:** qty yang akan ditagih berkurang. Selesai, tanpa keputusan.
  **Sudah berjalan hari ini.**
- **Sudah ditagih supplier:** nilainya ditahan di akun **Penampung Retur Pembelian**, lalu
  **Keputusan Retur Pembelian** menentukan hasilnya: **Ganti Uang**, **Ganti Barang** atau
  **Dikembalikan** (supplier menolak klaim, barang yang sama kembali ke kita).

| | Retur penjualan (sudah ada) | Retur pembelian (plan ini) |
| --- | --- | --- |
| Permintaan | Sales Return | Purchase Return (sudah ada) |
| Barang bergerak | Receipt Note `sales_return` (masuk) | Delivery Note `purchase_return` (keluar, sudah ada) |
| Nilai ditahan di | Penampung Retur Penjualan (kewajiban) | **Penampung Retur Pembelian (aset)** |
| Keputusan | Keputusan Retur `KRT/…` | **Keputusan Retur Pembelian `KRB/…`** |
| Ganti Uang | Credit Note Penjualan | Credit Note Pembelian (sudah ada, sumbernya berubah) |
| Ganti Barang, Dikembalikan | Delivery Note `return_redelivery` | **Receipt Note `return_redelivery`** |

**Perubahan terbesar dari yang berjalan sekarang:** Delivery Note retur **tidak lagi
menerbitkan Credit Note otomatis** (membatalkan PD2 / bagian P393). Hutang baru turun saat
Credit Note dibuat dari keputusan, sama seperti piutang di penjualan.

## 2. Pohon keputusan dan jurnal

```
Purchase Return disetujui → Delivery Note purchase_return   (dinilai per baris saat posting)
│
├─ SEBELUM INVOICE ................................................ [B1]  sudah ada
│    ├─ Invoice menagih qty terima − retur ........................ [B2]  sudah ada
│    └─ tetap butuh barang → Purchase Order BARU
│
└─ SESUDAH INVOICE ................................................ [B3]
     │   saldo = qty dikirim, menunggu keputusan
     │
     └─ KEPUTUSAN RETUR PEMBELIAN (bertahap) ....................... tanpa jurnal
          │
          ├─ Dibatalkan / Ditolak → qty kembali ke saldo
          │
          └─ Disetujui (Open), per baris:
               ├─ GANTI UANG → Credit Note Pembelian ............... [B4]
               │      └─ kredit supplier terbuka (pemakaiannya ditunda, B5 / B6)
               ├─ GANTI BARANG → Receipt Note, No. Stok baru ....... [B7]
               ├─ DIKEMBALIKAN → Receipt Note, No. Stok yang sama .. [B8]
               └─ Tutup → qty yang belum dijalankan kembali ke saldo
```

| Kode | Kejadian | Debit | Kredit |
| --- | --- | --- | --- |
| B1 | Kirim retur, belum ditagih | Barang Diterima Belum Ditagih ± Selisih Retur Pembelian | Persediaan |
| B2 | Invoice atas sisanya | Barang Diterima Belum Ditagih · PPN Masukan | Hutang Usaha |
| B3 | Kirim retur, sudah ditagih | **Penampung Retur Pembelian** ± Selisih Retur Pembelian | Persediaan |
| B4 | Credit Note Pembelian | Hutang Usaha (· Hutang PPh) | **Penampung Retur Pembelian** · PPN Masukan |
| B5 (ditunda) | Penerapan Kredit | tanpa jurnal (valas: selisih kurs) | |
| B6 (ditunda) | Pengembalian Dana Supplier | Kas & Bank | Hutang Usaha |
| B7, B8 | Barang pengganti / dikembalikan diterima | Persediaan | **Penampung Retur Pembelian** |

**Nilai yang ditahan adalah nilai saat barang diterima** (harga PO), bukan rata-rata gudang.
Selisih dengan rata-rata langsung ke *Selisih Retur Pembelian* saat barang keluar, seperti B1
hari ini. Karena itu Credit Note dan barang pengganti menutup Penampung tanpa selisih baru.
Pengganti masuk stok senilai barang yang digantikannya.

### 2.1 Contoh sesudah Invoice

Beli 100 pcs × 10.000, PPN efektif 11 %, sudah ditagih. Diretur **30 pcs**: 15 ganti uang,
10 ganti barang, 5 dikembalikan. Rata-rata gudang saat dikirim 10.200.

| Langkah | Debit | Kredit | Saldo Penampung |
| --- | --- | --- | --- |
| Kirim 30 (B3) | Penampung 300.000 · Selisih 6.000 | Persediaan 306.000 | 300.000 |
| Keputusan 15 / 10 / 5 | – | – | 300.000 |
| Credit Note 15 (B4) | Hutang Usaha 166.500 | Penampung 150.000 · PPN Masukan 16.500 | 150.000 |
| Pengganti 10 (B7) | Persediaan 100.000 | Penampung 100.000 | 50.000 |
| Dikembalikan 5 (B8) | Persediaan 50.000 | Penampung 50.000 | 0 |

### 2.2 Contoh sebelum Invoice (perilaku hari ini, tidak berubah)

| Langkah | Debit | Kredit | Saldo Barang Diterima Belum Ditagih |
| --- | --- | --- | --- |
| Terima 100 | Persediaan 1.000.000 | Barang Diterima Belum Ditagih 1.000.000 | 1.000.000 |
| Kirim retur 30 (B1) | Barang Diterima Belum Ditagih 300.000 · Selisih 6.000 | Persediaan 306.000 | 700.000 |
| Invoice 70 (B2) | Barang Diterima Belum Ditagih 700.000 · PPN Masukan 77.000 | Hutang Usaha 777.000 | 0 |

## 3. Aturan

| # | Aturan | Cermin |
| --- | --- | --- |
| BR1 | **Sudah atau belum ditagih dinilai per baris saat Delivery Note diposting.** Invoice Draft belum dianggap menagih. | SR35 |
| BR2 | **Sebelum Invoice** tidak ada keputusan; barang yang tetap dibutuhkan dibeli lewat Purchase Order baru. | SR36 |
| BR3 | **Sesudah Invoice** nilai terima ditahan di *Penampung Retur Pembelian*, per supplier. Tidak ada Credit Note otomatis. | SR37 |
| BR4 | **Keputusan Retur Pembelian** (`KRB/YYYY/MM/NNNN`, satu seri, Pembelian › Retur) mengambil dari **satu Delivery Note** `purchase_return` yang sudah diposting. **Tidak memposting apa pun.** | SR38 |
| BR5 | **Qty yang dikirim adalah saldo**, diputuskan bertahap dalam satuan dasar; keputusan hidup tidak pernah melebihinya. Dibatalkan dan Ditolak melepas semuanya, Ditutup hanya memegang yang sudah dijalankan. | SR39 |
| BR6 | Draft → *Ajukan* → *Setujui* → Open → Ditutup (otomatis, atau *Tutup* dengan alasan). *Tutup* ditolak selama ada Credit Note atau Receipt Note Draft atasnya. | SR40 |
| BR7 | **Hasil: Ganti Uang, Ganti Barang, Dikembalikan.** *Tidak Diganti* (klaim direlakan) ditunda seperti di penjualan. | SR45, SR46 |
| BR8 | **Credit Note Pembelian hanya dari keputusan Open**, **dibuat manual**, satu per Invoice, baris Ganti Uang utuh dan qty terkunci. Harga, PPN dan PPh tetap bagian kumulatif baris Invoice (P393). Selisih pembulatan ke Penampung masuk *Selisih Retur Pembelian*. | SR41 |
| BR9 | **Ganti Barang:** Receipt Note `return_redelivery`, item sama, boleh bertahap, **No. Stok baru**; gudang dan lokasi dipilih di sana. | SR42 |
| BR10 | **Dikembalikan:** purpose yang sama, tetapi **hanya No. Stok yang dulu dikirim** Delivery Note itu. Status stok dimulai dari status saat keluar dan boleh diubah. | SR47 |
| BR11 | **Receipt Note ini bukan penerimaan PO:** qty diterima PO tidak bertambah dan barangnya tidak bisa ditagih. Barangnya juga tidak bisa diretur lagi untuk sementara. | SR43 |
| BR12 | **Purchase Return mendapat tab *Posisi Retur*:** Dikirim · Sebelum Invoice · Belum Diputuskan · tiap hasil dijalankan / diputuskan. | SR48 |

Status stok *Karantina* tetap ada dan Delivery Note retur tetap boleh mengambil status apa
pun. Yang ditunda hanya buku dan akun karantina tersendiri (P417).

## 4. Skema

Tabel kembaran, bukan satu tabel bersama: sisi beli dan jual di aplikasi ini selalu bercermin
di tabel sendiri (P58). Enum `ReturnOutcome` dan `ReturnDecisionStatus` dipakai bersama.

| Tabel | Perubahan | Kembaran di penjualan |
| --- | --- | --- |
| `pur_return_decision` (baru) | `decision_no`, `decision_date`, `status`, `delivery_note_id` (lemah), `purchase_order_id`, `supplier_id`, `note`, `status_reason` | `sal_return_decision`, tanpa `address_id` karena barang masuk ke gudang kita |
| `pur_return_decision_line` (baru) | `delivery_note_line_id` (lemah), `outcome`, `item_id`, `base_qty`, `settled_qty`; CHECK dan kunci unik sama | `sal_return_decision_line` |
| `log_delivery_note_line` | `is_invoiced`, `base_held_amount` (null bila tidak pernah ditahan) | kolom bernama sama di `log_receipt_note_line` |
| `log_receipt_note_line` | `billed_qty`, ditulis Invoice Pembelian saat posting, karena modul gudang tidak membaca tabel Finance | `log_delivery_note_line.billed_qty` |
| `fin_ap_credit_note(_line)` | `return_decision_id`, `return_decision_line_id` (lemah) | sama di `fin_ar_credit_note(_line)` |
| Account Mapping | `purchase_return_holding_account`, *Penampung Retur Pembelian*: aset, Control, per supplier, di starter chart | `return_holding_account` |

`pur_return(_line)` dan akun *Selisih Retur Pembelian* tidak berubah. Izin baru
`PURCHASE_RETURN_DECISION_VIEW / _CREATE / _EDIT / _SUBMIT / _APPROVE / _CANCEL / _CLOSE`,
diberikan ke pemegang `PURCHASE_RETURN_*` yang sepadan.

**Data yang ada (dihitung 27/12/2026, hanya baca):** lokal dan Neon sama-sama **0** Purchase
Return, Delivery Note retur, Credit Note Pembelian dan AP item Retur. Jadi tidak ada data lama
yang perlu diperlakukan khusus. Migrasi hanya mengisi `billed_qty` (Neon: 3 baris Invoice
Pembelian), dan menolak database yang ternyata sudah punya dokumen retur pembelian. Hitung
ulang tepat sebelum langkah 7.

## 5. Langkah build

Nomor melanjutkan `Purchase-Return-Plan.md` §9. Masing-masing berhenti untuk review di Neon.

### Langkah 7 — Keputusan dan Ganti Uang (BR1–BR8)

Satu langkah, karena Penampung harus punya pelepas sejak pertama diisi.

- [x] Migrasi §4, izin, tipe dokumen di akhir seed, akun di Account Mapping dan starter chart.
- [x] Invoice Pembelian menulis `billed_qty`.
- [x] Delivery Note `purchase_return`: isi `is_invoiced` dan `base_held_amount`; jurnal B1 atau B3 per baris; hook `creditReturn` dan `creditPurchaseReturnedGoods` dihapus.
- [x] Modul, workflow, register dan form Keputusan Retur Pembelian (`/purchasing/return-decision`), dengan *Bagi*.
- [x] Credit Note Pembelian bersumber dari keputusan, jurnal B4, menulis `settled_qty`.
- [x] Ubin *Retur Menunggu Keputusan* dan *Ganti Uang, Belum Dibuat Credit Note*.
- [x] `db:reconcile`: Penampung = Σ `base_held_amount` per supplier; Barang Diterima Belum Ditagih tidak lagi memuat Credit Note; keputusan hidup ≤ qty dikirim; `settled_qty` = dokumen diposting.
- **Selesai bila** B1–B4 cocok dengan §2.1 dan §2.2 sampai rupiah, termasuk baris yang ditimbang, PPh dan USD.

### Langkah 8 — Ganti Barang, Dikembalikan, Posisi Retur (BR9–BR12)

- [x] Purpose `return_redelivery` di katalog Receipt Note; cara lot mengikuti hasil barisnya, diperiksa di server; jurnal B7 / B8; keputusan menutup sendiri.
- [x] Ketiga hasil bisa dipilih di keputusan; ubin *Keputusan Retur, Belum Diterima*; tab *Posisi Retur* dan *Dokumen Terkait*.
- [x] `db:reconcile`: lot Dikembalikan adalah lot Delivery Note-nya; Receipt Note ini tidak menambah qty PO dan tidak ditagih.
- **Selesai bila** contoh §2.1 berakhir dengan Penampung 0 dan lot lain ditolak untuk Dikembalikan.

### Ditunda (user, 27/12/2026)

- **Penerapan Kredit Pembelian** dan **Pengembalian Dana Supplier** (langkah 5–6 lama, PD4 tetap). Kredit dari Ganti Uang tampil sebagai item *Retur* terbuka di laporan Hutang sampai keduanya dibangun. **Pengembalian Dana Supplier dibangun 29/12/2026** (P431): Penerimaan › *Pengembalian Dana dari Supplier*.

**Setiap langkah juga:** `DBML/erp.dbml.md` dan `npm run db:map`, test, `Claude-ERP.md` §12,
centang di sini, `Script Penjelasan/Purchasing/`, migrasi dan seed Neon setelah push.

## 6. Keputusan user 27/12/2026

| # | Keputusan |
| --- | --- |
| QB1 | Credit Note Pembelian **manual dari keputusan**, konsepnya sama dengan retur penjualan. Credit Note otomatis (PD2) dihapus. |
| QB2 | Nilai yang ditahan memakai **nilai PO** dulu. Kendala yang muncul saat build atau pemakaian disampaikan ke user dan dibahas, tidak diputuskan sendiri. |
| QB3 | Penerapan Kredit Pembelian dan Pengembalian Dana Supplier **ditunda**. |
| QB4 | Hasil akhirnya **setara dengan retur penjualan yang sudah ada**: dokumen, siklus, form, ubin, Posisi Retur dan cek reconcile. |

## 7. Catatan build (P424)

- **Nilai PO (QB2):** contoh §2.1, pembelian per box dengan PPh, dan USD semuanya berakhir dengan Penampung 0. Belum ditemukan kendala.
- Qty Credit Note mengikuti satuan Invoice: qty dasar keputusan dibagi rasio Receipt Note, dan bagian terakhir mengambil sisanya.
- Receipt Note `return_redelivery` memakai seri `RN/…` biasa, apa pun PPN PO-nya.
- Barang pengganti wajib No. Stok baru; nomor yang sudah ada ditolak saat Posting.

## 8. Di luar plan ini

- Karantina dengan nilai sendiri dan pengganti yang datang sebelum barang dikirim (P417).
- Klaim yang direlakan (*Tidak Diganti*). Sementara itu qty-nya tetap belum diputuskan dan nilainya tetap di Penampung.
- Retur jasa, barang tanpa Kelola Stok dan bonus; Nota Retur di modul Pajak.
