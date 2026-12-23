# Keputusan Retur Penjualan — Plan

> **Disepakati 23/12/2026 (P413, P418). Langkah 15–18 dibangun 23/12/2026 (P419–P422); plan ini selesai.** Menggantikan §15
> `Sales-Return-Plan.md`, yang isinya dipindah ke sini. Nomor keputusan (SR33–SR48) dan
> nomor langkah (15–18) melanjutkan plan itu. Tandai setiap langkah di sini saat selesai.

## 1. Ringkasan

Retur bercabang pertama kali pada satu pertanyaan: **barangnya sudah ditagih atau belum?**

- **Belum ditagih:** qty yang akan ditagih berkurang. Selesai, tanpa Dokumen Keputusan.
- **Sudah ditagih:** nilainya ditahan di akun *Retur*, lalu **Dokumen Keputusan** menentukan
  hasilnya: **Ganti Uang**, **Ganti Barang**, atau **Dikembalikan** (klaim ditolak).

Dokumen Keputusan tidak menjurnal. Jurnal lahir dari dokumen yang menjalankannya.

*Nota Kredit* di plan ini adalah **Credit Note Penjualan** (`CNS/…`); *Surat Jalan* adalah **Delivery Note** (`SJ/…`).

## 2. Pohon keputusan dan jurnal

Kode **[S…]** merujuk ke tabel jurnal §2.1.

```
Sales Return disetujui → Receipt Note sales_return   (dinilai per baris saat posting)
│
├─ SEBELUM INVOICE ................................................ [S1]
│    ├─ kembali sebagian    → Invoice menagih qty kirim − retur ... [S2]
│    ├─ kembali seluruhnya  → tidak ada yang ditagih
│    └─ customer tetap minta barang → PO Customer BARU, alur penjualan biasa
│
└─ SESUDAH INVOICE ................................................ [S3]
     │   saldo = qty diterima, menunggu keputusan
     │
     └─ DOKUMEN KEPUTUSAN (bertahap) ............................... tanpa jurnal
          │
          ├─ Dibatalkan / Ditolak → qty kembali ke saldo ........... tanpa jurnal
          │
          └─ Disetujui (Open), per baris:
               │
               ├─ GANTI UANG
               │    └─ Nota Kredit, satu per Invoice ............... [S4]
               │         ├─ Penerapan Kredit ke Invoice lain ....... [S5]
               │         └─ Pengembalian Dana Customer ............. [S6]
               │
               ├─ GANTI BARANG
               │    └─ Surat Jalan: lot baru yang Tersedia ......... [S7]
               │
               ├─ DIKEMBALIKAN (klaim ditolak)
               │    └─ Surat Jalan: lot yang diretur itu sendiri ... [S8]
               │
               └─ Tutup → qty yang belum dijalankan kembali ke saldo, tanpa jurnal
```

Satu keputusan boleh memuat ketiga hasil sekaligus.

### 2.1 Jurnal per cabang

| Kode | Kejadian | Debit | Kredit |
| --- | --- | --- | --- |
| S1 | Terima retur, belum ditagih | Persediaan | Barang Terkirim Belum Ditagih |
| S2 | Invoice atas sisanya | Piutang | Penjualan · PPN Keluaran |
| | | HPP | Barang Terkirim Belum Ditagih |
| S3 | Terima retur, sudah ditagih | Persediaan | Retur |
| S4 | Nota Kredit | Retur | HPP |
| | | Retur Penjualan · PPN Keluaran | Piutang (kredit terbuka customer) |
| S5 | Penerapan Kredit | tanpa jurnal (valas: selisih kurs, P332) | |
| S6 | Pengembalian Dana Customer | Piutang | Kas & Bank |
| S7 | Surat Jalan pengganti | Retur ± Selisih Retur Penjualan | Persediaan |
| S8 | Surat Jalan barang dikembalikan | Retur ± Selisih Retur Penjualan | Persediaan |

- **S7 dan S8 sama jurnalnya, beda barangnya.** Di keduanya Invoice, Penjualan dan HPP asal
  tetap, karena customer akhirnya tetap memegang barang yang ia beli.
- **Selisih Retur** ada karena barang keluar pada rata-rata gudang hari itu, sedangkan akun
  *Retur* menahan nilai saat barang diterima. Bila rata-rata turun, selisihnya di Kredit.
- **Barang Jadi Makloon:** hanya baris Piutang, Penjualan, Retur Penjualan dan PPN yang ada.
  Semua baris Persediaan, Retur, HPP dan perantara tidak ada (P390, P398).
- Pengiriman penjualan sebelum semua ini: Dr Barang Terkirim Belum Ditagih / Cr Persediaan.

### 2.2 Contoh sesudah Invoice

Jual 100 pcs, harga pokok 6.000, harga jual 10.000, PPN efektif 11 %. Sudah ditagih. Diretur
**30 pcs**: 15 ganti uang, 10 ganti barang, 5 dikembalikan. Rata-rata saat dikirim 6.200.

| Langkah | Debit | Kredit | Saldo Retur |
| --- | --- | --- | --- |
| Terima 30 (S3) | Persediaan 180.000 | Retur 180.000 | 180.000 |
| Keputusan 15 / 10 / 5 | – | – | 180.000 |
| Nota Kredit 15 (S4) | Retur 90.000 | HPP 90.000 | 90.000 |
| | Retur Penjualan 150.000 · PPN Keluaran 16.500 | Piutang 166.500 | |
| Pengganti 10 (S7) | Retur 60.000 · Selisih Retur 2.000 | Persediaan 62.000 | 30.000 |
| Dikembalikan 5 (S8) | Retur 30.000 · Selisih Retur 1.000 | Persediaan 31.000 | 0 |

Akhir: HPP 600.000 − 90.000 = 510.000, Selisih Retur 3.000, Persediaan berkurang 513.000.

### 2.3 Contoh sebelum Invoice

Penjualan yang sama, 30 pcs kembali **sebelum** ditagih.

| Langkah | Debit | Kredit | Saldo perantara |
| --- | --- | --- | --- |
| Kirim 100 | Barang Terkirim Belum Ditagih 600.000 | Persediaan 600.000 | 600.000 |
| Terima 30 (S1) | Persediaan 180.000 | Barang Terkirim Belum Ditagih 180.000 | 420.000 |
| Invoice 70 (S2) | Piutang 777.000 | Penjualan 700.000 · PPN Keluaran 77.000 | |
| | HPP 420.000 | Barang Terkirim Belum Ditagih 420.000 | 0 |

## 3. Keputusan

### 3.1 Akun perantara dan cabang awal

| # | Keputusan |
| --- | --- |
| SR33 | **Delivery Note `sales_delivery` melawankan Persediaan dengan *Barang Terkirim Belum Ditagih***, bukan HPP. HPP dibukukan oleh Invoice. Cermin *Barang Diterima Belum Ditagih* di pembelian. |
| SR34 | **Barang Jadi Makloon tanpa jurnal stok apa pun**, termasuk akun perantara. HPP-nya tetap dari Penutupan HPP Makloon (P390, P403). P399 dan SR31 batal. |
| SR35 | **Sudah atau belum ditagih dinilai per baris saat Receipt Note diposting.** Satu Receipt Note boleh memuat keduanya. Invoice Draft belum dianggap menagih. |
| SR36 | **Sebelum Invoice:** nilai kembali ke *Barang Terkirim Belum Ditagih* dan qty yang ditagih berkurang (P291). Tidak ada Dokumen Keputusan. Barang yang tetap diminta customer, atau yang returnya kita tolak, dijual lewat **PO Customer baru**. |
| SR37 | **Sesudah Invoice:** nilai ditahan di akun *Retur*, sehingga HPP dan Piutang tidak bergerak saat barang diterima. |

### 3.2 Dokumen Keputusan

| # | Keputusan |
| --- | --- |
| SR38 | ***Keputusan Retur*** (`KRT/YYYY/MM/NNNN`, satu seri, Penjualan › Retur) mengambil dari **satu Receipt Note** `sales_return`. Baris: baris Receipt Note, hasil, qty di satuan dasar. **Tidak memposting apa pun.** |
| SR39 | **Qty yang diterima adalah saldo**, boleh diputuskan bertahap. Keputusan hidup atas satu baris tidak pernah melebihi qty diterima. Dibatalkan dan Ditolak melepas semuanya; Ditutup hanya memegang yang sudah dijalankan. Qty yang sudah dikredit Nota Kredit lama tanpa keputusan ikut mengurangi saldo. |
| SR40 | **Persetujuan ada di sini:** Draft → *Ajukan* → Diajukan → *Setujui* → Open → Ditutup (otomatis saat semua baris dijalankan, atau *Tutup* dengan alasan). *Batalkan* (Draft) dan *Tolak* (Diajukan) final dengan alasan. *Tutup* ditolak selama ada Nota Kredit atau Delivery Note Draft atas keputusan itu. |
| SR45 | **Hasil ada tiga: Ganti Uang, Ganti Barang, Dikembalikan** (P418). *Ditolak* adalah status dokumen (persetujuannya ditolak); *Dikembalikan* adalah hasil (klaim customer ditolak, barangnya dikirim balik). Keduanya tidak boleh tertukar di layar. |
| SR46 | **Tidak Diganti ditunda** (user): barang kita simpan dan customer tidak mendapat apa-apa. Kasus ini belum punya dokumen yang menjurnal, jadi qty-nya tetap belum diputuskan dan nilainya tetap di akun *Retur*. |

### 3.3 Dokumen yang menjalankan

| # | Keputusan |
| --- | --- |
| SR41 | **Nota Kredit dibuat manual dari satu keputusan Open**, satu per Invoice. Barisnya baris Ganti Uang yang ditagih Invoice itu, **qty terkunci dan diambil utuh**. Tanpa keputusan tidak bisa dibuat. Harga, DPP dan PPN tetap bagian kumulatif baris Invoice (P112). |
| SR42 | **Ganti Barang: Delivery Note `return_redelivery` langsung dari keputusan.** Item sama, qty tidak melebihi sisa baris, boleh bertahap; gudang dan lot dipilih di Delivery Note, hanya stok *Tersedia*. **Pengajuan Pengiriman Kembali dihapus** (P406). |
| SR47 | **Dikembalikan memakai purpose yang sama**, dengan dua beda: lotnya **hanya lot yang diterima baris Receipt Note itu**, dan statusnya boleh **Tersedia, Karantina atau Diblokir**. Gudangnya dimulai dari gudang Receipt Note. Stoknya tidak dicadangkan: bila lotnya sudah terpakai, Delivery Note ditolak dan sisanya diputuskan ulang lewat *Tutup*. |
| SR43 | **Barang yang dikirim lewat keputusan tidak punya alur retur**; dianggap selesai (sementara). Berlaku untuk pengganti dan yang dikembalikan. |
| SR44 | **Beda nilai ke *Selisih Retur Penjualan***, untuk Ganti Barang dan Dikembalikan. |

Alamat kirim ada di keputusan, wajib bila ada baris Ganti Barang atau Dikembalikan, dan
dimulai dari alamat Sales Return.

### 3.4 Posisi retur

| # | Keputusan |
| --- | --- |
| SR48 | **Halaman Sales Return punya tab *Posisi Retur***, satu baris per barang: Diterima · Sebelum Invoice · Belum Diputuskan · lalu per hasil *dijalankan / diputuskan*. Hanya baca, dihitung dari Receipt Note dan keputusan, tanpa kolom baru. |

Contoh §2.2 saat Nota Kredit sudah diposting dan barang belum dikirim:

| Barang | Diterima | Sebelum Invoice | Belum Diputuskan | Ganti Uang | Ganti Barang | Dikembalikan |
| --- | --- | --- | --- | --- | --- | --- |
| Serum 30 ml | 30 | – | – | 15 / 15 | 0 / 10 | 0 / 5 |

## 4. Skema dan akun

| Tabel | Perubahan |
| --- | --- |
| `log_delivery_note_line` | `base_unbilled_amount`: nilai yang masih di Barang Terkirim Belum Ditagih. **0 untuk Delivery Note lama dan Barang Jadi Makloon.** `billed_qty`: qty yang sudah ditagih, ditulis Invoice lewat modul Delivery Note, karena modul gudang tidak membaca tabel Finance. |
| `log_receipt_note_line` | `is_invoiced`: ditagih atau belum saat diposting (null selain `sales_return`). `base_held_amount`: nilai yang masih di akun Retur; **null** bila tidak pernah ditahan (pembelian, belum ditagih, atau diterima sebelum langkah 17). |
| `sal_return_decision` | `decision_no`, `decision_date`, `status`, `receipt_note_id` (lemah), `customer_order_id`, `customer_id`, `address_id`, `note`, `status_reason` |
| `sal_return_decision_line` | `receipt_note_line_id` (lemah), `outcome` (`Refund` / `Replacement` / `SentBack`), `item_id`, `base_qty`, `settled_qty`; CHECK 0 ≤ settled ≤ qty; unik per keputusan, baris Receipt Note dan hasil |
| `fin_ar_credit_note(_line)` | `return_decision_id`, `return_decision_line_id` (lemah) |
| `sal_return_redelivery(_line)` | **dihapus** |

- **Dua kolom nilai adalah saldo berjalan.** Yang dilepas = round(nilai × qty ÷ qty tersisa),
  pelepasan terakhir mengambil semuanya (P114). Σ-nya harus sama dengan General Ledger.
- **Invoice hanya memindahkan isi `base_unbilled_amount`**, jadi Delivery Note lama yang sudah
  menulis HPP tidak dibukukan dua kali. Retur atas baris lama itu tetap Cr HPP.
- **Retur sudah ditagih yang diterima sebelum langkah 17 sudah mengurangi HPP**, jadi nilai
  tertahannya null (bukan 0, yang berarti ditahan tanpa nilai: Barang Jadi Makloon): Nota Kreditnya tidak menulis Dr Retur / Cr HPP lagi, dan barang yang dikirim
  atasnya Dr HPP / Cr Persediaan seperti sekarang, bukan ke Selisih Retur.

| Kunci Account Mapping | Nama | Sifat |
| --- | --- | --- |
| `goods_delivered_account` | Barang Terkirim Belum Ditagih | Aset, Control, per customer |
| `return_holding_account` | Penampung Retur Penjualan (di papan dan plan ini: *Retur*) | Kewajiban, Control, per customer |
| `sales_return_difference_account` | Selisih Retur Penjualan | Beban, tanpa partner |

## 5. Persiapan sebelum langkah 15

### 5.1 Data yang ada (dihitung 23/12/2026, hanya baca)

| Data | Lokal | Neon | Perlakuan |
| --- | --- | --- | --- |
| Baris Delivery Note penjualan diposting, bernilai, belum ditagih | 0 | 6 | Saldo perantara 0; Invoice-nya tidak menulis HPP lagi |
| Receipt Note retur diposting | 0 | 9 | `is_invoiced` diisi migrasi, nilai tertahan 0 |
| – sudah ditagih, belum dikredit penuh | 0 | RN/2026/12/0017–0019: 720 pcs kembali, 250 dikredit | 470 pcs bisa diputuskan; nilainya 0, jadi tanpa jurnal stok |
| Credit Note Draft | 0 | 1 (CNS/2026/12/0003, 20 pcs) | Dibuat tanpa keputusan: sesudah langkah 17 hanya bisa **dibatalkan**, lalu barangnya diputuskan |
| Credit Note tanpa Receipt Note | 0 | 2 (CNS/2026/12/0001, 0002) | Migrasi mengisi Receipt Note-nya; masing-masing hanya punya satu |
| Pengajuan Pengiriman Kembali | 1 (PPK/2026/12/0001, Ditutup) | 0 | Migrasi langkah 18 menolak database lokal itu sampai dokumennya dihapus atau databasenya direset |

Aturan migrasi `is_invoiced`: *ditagih* bila Invoice diposting menagih seluruh qty kirim baris
Delivery Note itu; *belum* bila tidak ada Invoice yang menagihnya, atau Invoice-nya menagih sisa
sesudah retur. Baris yang diretur sebelum **dan** sesudah Invoice ditolak migrasi untuk diperiksa. Semua baris di Neon saat ini masuk salah satu dari dua kasus pertama.

### 5.2 Daftar persiapan

- [ ] CNS/2026/12/0003 di Neon dibatalkan (user); tidak menahan migrasi.
- [ ] Keputusan atas PPK/2026/12/0001 di database lokal: direset atau dipindah ke keputusan (user).
- [ ] (belum selesai; langkah 15–18 dibangun di worktree terpisah) Perubahan `src/lib/erp/system-defaults.ts` yang belum di-commit diselesaikan pemiliknya; langkah 15 menambah tiga kunci di file yang sama.
- [x] Hitung ulang §5.1 tepat sebelum langkah 15 dan 17.
- [ ] `npm test`, `npm run lint`, `npm run build` dan `npm run db:reconcile` hijau sebagai titik awal.

## 6. Langkah build

Berurutan. Masing-masing berhenti untuk review di Neon.

### Langkah 15 — Akun perantara (SR33–SR36)

- [x] Migrasi `goods_delivered_clearing`: `base_unbilled_amount`, `billed_qty` dan `is_invoiced` dengan pengisian data lama (§5.1); akun *Barang Terkirim Belum Ditagih* di Account Mapping dan starter chart. Dua akun lain menyusul di langkah 17, bersama dokumen yang memakainya (P61).
- [x] `delivery-note.ts`: `sales_delivery` Dr Barang Terkirim Belum Ditagih (customer) / Cr Persediaan.
- [x] `ar-invoice.ts`: Dr HPP (Kategori Item, lalu Account Mapping) / Cr Barang Terkirim Belum Ditagih di jurnal yang sama; Invoice valas menulisnya dalam rupiah; pratinjau ikut (P103).
- [x] `receipt-note.ts`: isi `is_invoiced`; baris belum ditagih Cr Barang Terkirim Belum Ditagih. Baris sudah ditagih masih Cr HPP sampai langkah 17.
- [x] `db:reconcile`: Σ `base_unbilled_amount` = General Ledger per customer; cek jurnal Delivery Note dan retur disesuaikan.
- **Selesai bila** contoh §2.3 cocok sampai rupiah, Makloon tanpa jurnal stok, dan Delivery Note lama tidak menulis HPP dua kali.

### Langkah 16 — Dokumen Keputusan (SR38–SR40, SR45, SR48)

- [x] Migrasi dua tabel, enum status dan hasil; Receipt Note diisi pada Credit Note lama; izin `SALES_RETURN_DECISION_VIEW / _CREATE / _EDIT / _SUBMIT / _APPROVE / _CANCEL / _CLOSE` untuk pemegang `SALES_RETURN_*` yang sepadan; tipe dokumen di akhir seed.
- [x] Modul `return-decision.ts` dan workflow-nya; register; form header → tab Barang → Riwayat (`/sales/return-decision`). Dialog baris: Diterima · Sudah Diputuskan · Sisa; hanya baris yang sudah ditagih.
- [x] Tiap baris memilih hasil; tombol *Bagi* memecah satu barang ke beberapa hasil.
- [x] Ubin register *Retur Menunggu Keputusan*, menggantikan *Retur Diterima, Belum Dikredit* (P405).
- [x] Tab *Posisi Retur* di Sales Return, disusun halaman dari modul pemiliknya.
- **Selesai bila** 30 diterima bisa diputuskan 15 / 10 / 5, juga bertahap, dan yang ke-31 ditolak.

### Langkah 17 — Hilir memakai keputusan (SR37, SR41, SR42, SR44, SR47)

Satu langkah, karena akun *Retur* harus punya pelepasnya sejak pertama diisi.

- [x] Migrasi `return_holding`: `base_held_amount` dan dua kolom keputusan di Credit Note; akun *Penampung Retur Penjualan* dan *Selisih Retur Penjualan* di Account Mapping dan starter chart.
- [x] `receipt-note.ts`: baris sudah ditagih Cr akun Retur (S3).
- [x] `ar-credit-note.ts`: sumber keputusan Open, lalu Invoice; qty hanya baca; tambah Dr Retur / Cr HPP (S4); tulis `settled_qty`. Ubin *Ganti Uang, Belum Dibuat Credit Note*.
- [x] `delivery-note.ts` dan `delivery-note-purposes.ts`: sumber `return_redelivery` menjadi keputusan; Dr Retur ± Selisih / Cr Persediaan (S7, S8); pilihan lot dan status mengikuti hasil barisnya, diperiksa di server. Ubin *Keputusan Retur, Belum Dikirim* menyebut hasilnya per baris.
- [x] Setelah seluruh baris dijalankan, keputusan menutup sendiri; *Tutup* ditolak selama ada Nota Kredit atau Delivery Note Draft atasnya. Tab *Dokumen Terkait* di keputusan menyebut keduanya.
- [x] `db:reconcile`: Σ `base_held_amount` = General Ledger per customer; `settled_qty` = Nota Kredit dan Delivery Note diposting; keputusan hidup ≤ qty diterima; lot baris Dikembalikan adalah lot Receipt Note-nya.
- **Selesai bila** contoh §2.2 cocok sampai rupiah, lot lain ditolak untuk Dikembalikan, lot *Diblokir* ditolak untuk Ganti Barang, dan Makloon hanya menggerakkan qty.

### Langkah 18 — Hapus Pengajuan Pengiriman Kembali

- [x] Migrasi `drop_redelivery`. Hapus menu, modul, action, izin, tipe dokumen, tabel, test dan cek `sal_return_redelivery`. Migrasi **menolak** bila masih ada dokumennya.
- **Selesai bila** test, lint, build dan `db:reconcile` hijau tanpa sisa rujukan.

**Setiap langkah juga:** `DBML/erp.dbml.md` dan `npm run db:map` bila ada migrasi,
`Claude-ERP.md` §12, centang di sini, `Script Penjelasan/Sales Return/`, migrasi dan seed Neon
setelah push.

## 7. Efek yang perlu diketahui

| Hal | Efek |
| --- | --- |
| Laba Rugi | HPP jatuh di periode Invoice, bersama penjualannya. Retur yang belum diputuskan tidak mengubah laba. |
| Tutup buku | Kedua akun perantara boleh bersaldo saat periode atau tahun ditutup. |
| Rata-rata gudang | Barang retur langsung ikut rata-rata gudang, tanpa karantina. Bila rusak lalu dimusnahkan, bebannya memakai rata-rata saat itu. |
| Penutupan HPP Makloon | Qty terjual bersih = `sales_delivery` + `return_redelivery` − retur (SR30). Barang yang dikembalikan terhitung terjual lagi, sehingga hasilnya sama dengan penjualan asal. |
| Uang muka | Retur sebelum Invoice bisa menyisakan Uang Muka di PO lama. Dibiarkan; lingkup lain. |
| Update 3.0 tahap F | Larangan Assembly atas *barang jadi P399* gugur; larangan atas Barang Jadi Makloon (M19) tetap. |

## 8. Di luar plan ini

- **Tidak Diganti** (SR46), menunggu dokumen yang mempostingnya.
- **Memusnahkan barang retur yang *Diblokir*.** Stock Issue › Pemusnahan hanya menerima stok *Tersedia*; ini OD-5 di `QC-Inspection-Plan.md`. Sementara itu statusnya dipindah dulu lewat QC Inspection.
- **Karantina** dengan nilai sendiri (P417) hanya untuk pembelian.
- **Retur atas barang pengganti** (SR43).
- **QR5** (konsultan pajak: pengganti tanpa faktur baru) tetap terbuka dan tidak menahan build.
