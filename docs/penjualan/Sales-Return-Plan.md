# Sales Return — Plan & Outline Implementasi

> Status: **disetujui 19/11/2026 (P287), semua rekomendasi SR1–SR10.** Langkah 1–7 dibangun
> (P288–P295); revisi §12 (P298): langkah 8 dan 9 dibangun (P329–P331). §14 (P402, retur setelah Invoice) disepakati 17/12/2026; langkah 11–14 dibangun (P404–P407).
> **§15 (P413, Dokumen Keputusan dan akun perantara) disepakati 23/12/2026, belum dibangun**; mengganti sebagian §14.
> Setiap titik keputusan diberi nomor **SR1…** dan pertanyaan terbuka **QR1…**.
> Setelah disetujui, keputusan masuk `Claude-ERP.md` §12 sebagai P2xx dan
> langkah build dicatat satu per satu saat selesai.

---

## 1. Ringkasan

User ingin **Sales Return menjadi dokumen sendiri** yang:

1. merujuk ke **satu Customer Order**,
2. lalu ke **Delivery Note** (yang sudah diposting) di dalam Customer Order itu,
3. dan menjadi **dasar Receipt Note purpose `sales_return`** — dokumen yang
   memasukkan barang kembali ke gudang.

Usulan plan ini memakai pola mainstream ERP (SAP: *Returns Order → Returns
Delivery → Credit Memo*; Odoo: *Return picking → Credit Note*) yang juga
cocok dengan aturan proyek yang sudah ada:

| Langkah | Dokumen | Modul | Posting |
| --- | --- | --- | --- |
| 1 | **Sales Return** (`SR/…`) | Penjualan | **tidak ada** — dokumen perintah / persetujuan, seperti Customer Order dan Delivery Order |
| 2 | **Receipt Note** purpose `sales_return` (`RN/…`) | Persediaan | stock masuk kembali + **Dr Persediaan / Cr HPP** di nilai saat barang keluar |
| 3 | **Credit Note Penjualan** (`CNS/…`) — hanya bila barangnya **sudah ditagih** | Finance › Invoice | **Dr Retur Penjualan · Dr PPN Keluaran / Cr Piutang Usaha**, AR item *Retur*, dan (nanti) catatan Nota Retur di modul Pajak |

Alasan dipisah tiga (bukan Sales Return atau Receipt Note yang memposting
semuanya):

- **P106** — dokumen logistik hanya mengurus kuantitas dan nilai stock, tidak
  pernah harga jual atau pajak. Jadi Receipt Note tidak boleh memposting
  pendapatan / PPN / piutang.
- **P107** — modul Penjualan hanya memegang order; yang menagih atau
  menyelesaikan uang adalah Finance. Jadi Sales Return tidak memposting
  piutang. Credit Note adalah cermin Invoice Penjualan di Finance.
- Retur barang yang **belum ditagih** tidak punya piutang, pendapatan, atau
  PPN untuk dikoreksi — cukup langkah 1 dan 2, dan Invoice nantinya menagih
  kuantitas bersih.

---

## 2. Analisa akuntansi

### 2.1 Dua kasus yang perlakuannya berbeda

**Kasus A — barang sudah dikirim (Delivery Note posted) tetapi belum
ditagih.** Saat pengiriman yang tercatat hanya Dr HPP / Cr Persediaan (P94).
Belum ada pendapatan, PPN, atau piutang. Maka retur hanya membalik sisi
persediaan:

```
Receipt Note (sales_return)
  Dr Persediaan (kategori item)      nilai saat keluar
     Cr HPP (kategori item)               nilai saat keluar
```

Tidak ada Credit Note dan tidak ada dokumen pajak. Invoice Penjualan yang
dibuat kemudian menagih **qty Delivery Note − qty yang sudah diretur**.

**Kasus B — barang sudah ditagih (Invoice Penjualan posted).** Pendapatan,
PPN Keluaran dan piutang sudah diakui. Maka selain jurnal persediaan di atas,
Credit Note membalik sisi penjualan:

```
Credit Note Penjualan
  Dr Retur Penjualan (kontra pendapatan)   DPP bagian yang diretur
  Dr PPN Keluaran                          PPN bagian yang diretur
     Cr Piutang Usaha (nama customer)          DPP + PPN
```

### 2.2 Nilai persediaan yang kembali

Sesuai **P114**: *retur penjualan kembali di nilai saat ia keluar* — yaitu
nilai yang disimpan di baris tracking Delivery Note (`cost_amount`, P268),
**bukan** rata-rata saat ini. Untuk retur sebagian, nilainya adalah
*cumulative share* dari `cost_amount` baris tracking itu (P112, §7.5): retur
sebelumnya + retur ini dikurangi retur sebelumnya, sehingga retur penuh
mendarat persis di nilai yang keluar dan HPP terbalik tanpa selisih.

Barang kembali dengan **No. Stok / lot yang sama** (`receiveStock` menerima
nomor yang sudah ada, P217), ke gudang dan lokasi yang dipilih, dengan status
yang dipilih (Tersedia / Karantina / Diblokir, `sys_stock_status`) — barang
rusak tidak harus langsung bisa dijual lagi.

### 2.3 Akun Retur Penjualan (SR1)

Rekomendasi: akun kontra-pendapatan **Retur Penjualan** (kelompok 4, saldo
normal debit) di Account Mapping kartu *Invoice Penjualan*, bukan langsung
mendebit akun Penjualan. Praktik umum SAK/akuntansi Indonesia (akun *Retur dan
Potongan Penjualan*) dan Laba Rugi tetap memperlihatkan penjualan bruto dan
returnya. `db:seed-accounts` menambah akun dan mapping-nya.

### 2.4 Bagian piutang yang sudah dibayar (SR2) — keputusan penting

Bila Invoice sudah dibayar (atau ditutup Uang Muka) sebagian / seluruhnya,
nilai retur bisa **lebih besar dari sisa piutang Invoice**. Ke mana
selisihnya?

`Claude-ERP.md` §10.2 aturan 12 menyatakan konsep *Kredit Pelanggan*
**diabaikan kecuali user menyatakan lain** — jadi ini perlu keputusan user.

| Opsi | Isi | Catatan |
| --- | --- | --- |
| **A (rekomendasi)** | Credit Note selalu melahirkan **satu AR item tipe *Retur*** (arah Decrease, seperti Uang Muka), lalu **langsung diterapkan** ke AR item Invoice-nya sebatas saldonya. Sisanya tetap terbuka sebagai **kredit customer**, dikembalikan lewat Pengeluaran (*Pengembalian Dana Customer*) atau dipakai Invoice berikutnya dari Customer Order yang sama | Mengikuti *one document, one item* (P214) dan pola Uang Muka diterapkan (P117). Pola yang sama dipakai SAP / Odoo (credit memo → rekonsiliasi) |
| B | Credit Note ditolak bila melebihi sisa piutang Invoice | Paling sederhana, tetapi retur barang yang sudah lunas jadi tidak bisa dicatat |

Pada opsi A, **seluruh kredit tetap di akun Piutang Usaha** (nama customer),
sehingga per customer: Piutang Usaha di GL = Σ item Invoice − Σ item Retur.
Customer yang kreditnya lebih besar dari tagihannya terlihat bersaldo kredit
di Piutang Usaha — reklasifikasi ke *Utang kepada Customer* untuk penyajian
Neraca bisa dibuat nanti (QR4), tidak diperlukan untuk pembukuan.

### 2.5 Retur atas Invoice yang memakai Uang Muka

Karena ERP ini memakai **PPN pelunasan = PPN penuh − PPN uang muka** (P113)
dan Invoice item lahir di nilai **face** (P117), setiap baris Invoice
menyimpan **DPP penuh dan PPN penuh**. Maka retur cukup mengkredit **DPP dan
PPN penuh bagian yang diretur** dari baris Invoice; uang muka yang sudah
diterapkan tidak dikembalikan ke item Uang Muka (ia sudah terpakai). Bila sisa
piutang Invoice tidak cukup, sisanya menjadi kredit customer (SR2-A). Tidak
ada perhitungan ulang uang muka.

### 2.6 Harga & angka retur

Dari baris Invoice Penjualan yang menagih baris Delivery Note tersebut, dengan
*cumulative share* (P112, `tax_concept.md` §7.5) atas kuantitas baris
Invoice: bruto, diskon, DPP, DPP Nilai Lain dan PPN. Jadi:

- retur penuh = persis angka baris Invoice;
- jumlah semua retur atas satu baris tidak pernah melebihi baris itu;
- tidak ada pembulatan bertumpuk antar retur sebagian.

### 2.7 Multi-currency

Credit Note mengikuti mata uang dan kurs **Invoice** (kurs order yang terbawa,
MC8). AR item Retur lahir di kurs itu; diterapkan ke Invoice item yang
bernilai di kurs yang sama → tidak ada selisih kurs. Selisih kurs baru timbul
bila kredit sisa dikembalikan tunai (seperti pembayaran biasa, P273).

---

## 3. Analisa perpajakan Indonesia

### 3.1 PPN — Nota Retur

- **Nota Retur** mengurangi **DPP dan PPN Keluaran pada masa pajak saat nota
  retur dibuat**, bukan masa faktur aslinya (`tax_concept.md` §5.3, ketentuan
  PPN atas pengembalian BKP — PMK 18/2021 jo. PMK 81/2024 / Coretax).
- Hanya untuk **BKP (barang)**. Untuk jasa yang batal, instrumennya **Nota
  Pembatalan**, bukan retur — di luar plan ini (Perizinan / jasa).
- Nota Retur **merujuk ke faktur pajak** (NSFP) Invoice yang barangnya
  diretur, dan tidak boleh melebihi faktur itu.
- Nota Retur **dibuat oleh pembeli PKP** (di Coretax). Penjual mencatat nomor
  dan tanggal Nota Retur pembeli → Sales Return menyimpan **No. Nota Retur
  Customer** dan tanggalnya (opsional saat Draft, lihat SR6).
- Pembeli **non-PKP**: perlakuannya ditunda (`tax_concept.md` Q15) — dicatat
  di sini sebagai QR1.
- **DPP Nilai Lain 11/12**: PPN retur mengikuti rantai yang sama dengan
  fakturnya (12 % × 11/12 × DPP), dihitung lewat cumulative share PPN baris
  Invoice, bukan rumus terpisah — sehingga tidak mungkin melebihi PPN faktur.
- **Kasus A (belum ditagih)**: belum ada faktur pajak, jadi **tidak ada Nota
  Retur**; Invoice nanti menagih kuantitas bersih dan fakturnya langsung
  bernilai bersih.

### 3.2 PPh 22 / 23

- Retur selalu barang, jadi yang relevan **PPh 22** (customer pemungut).
- **Invoice belum dibayar**: dasar PPh pada penerimaan = DPP bersih Invoice
  setelah uang muka **dan setelah retur** (P119). Penerimaan yang membaca
  Invoice harus memakai DPP yang sudah dikurangi Credit Note.
- **Invoice sudah dibayar dan PPh sudah dipotong**: bukti potong customer
  harus dibetulkan oleh customer → status *Perlu Pembetulan* di Bukti Potong
  (`tax_concept.md` §6.2). Modul Pajak sedang disembunyikan (P270, MC19), jadi
  ini **dicatat, belum dibangun** (QR2).

### 3.3 Modul Pajak

Modul Pajak disembunyikan selama multi-currency (MC19). Usulan: Credit Note
**menyimpan semua angka pajaknya** (DPP, DPP Nilai Lain, PPN per baris, NSFP
faktur yang dikoreksi, No. Nota Retur customer) sejak awal, dan catatan *Nota
Retur* di `tax_faktur` (kind `Return`, `tax_concept.md` §5.4) dibuat lewat hook
`afterPost` ketika modul Pajak dibuka lagi — sama seperti Invoice. Backfill
bisa dijalankan seperti `db:tax-backfill` (P100).

---

## 4. Dokumen 1 — Sales Return

**Tabel** `sal_return(_line)`, nomor `SR/YYYY/MM/NNNN` dan `SR-NP/…` untuk
Customer Order tanpa PPN (P109). Menu **Penjualan › Sales Return**
(`/sales/return`).

### 4.1 Header

| Field | Isi |
| --- | --- |
| Customer Order | dipilih sekali lalu terkunci; Open **atau** Ditutup (barang dari order yang sudah tertutup tetap boleh kembali) |
| Customer, Alamat | dari Customer Order; alamat boleh alamat customer mana pun (alamat jemput), mulai dari alamat CO |
| Tanggal | tanggal dokumen |
| Alasan Retur (SR3) | pilihan tetap di kode: *Rusak*, *Salah Kirim*, *Kadaluarsa*, *Tidak Sesuai Pesanan*, *Lainnya* + keterangan |
| No. / Tgl Nota Retur Customer | opsional; wajib sebelum Credit Note diposting bila customer PKP dan barang sudah ditagih (SR6) |
| Catatan | bebas |

### 4.2 Baris

Dipilih dari **baris Delivery Note posted** (purpose `sales_delivery`) milik
Customer Order itu, di dialog *Pilih Delivery Note* (pola P81): No. SJ,
Tanggal Kirim, Barang, Qty Kirim, *Sudah Diretur*, *Sisa*, dan **Ditagih**
(No. Invoice bila sudah ditagih — hanya informasi, P82).

Per baris: barang (baca), **qty retur dalam satuan dasar** (P108), batasnya
sebagai petunjuk. **Lot tidak dipilih di sini** — lot urusan logistik dan
dipilih di Receipt Note, seperti Delivery Order (qty) → Delivery Note (lot).

Aturan: total Sales Return yang hidup (semua kecuali Dibatalkan / Ditolak)
atas satu baris Delivery Note ≤ `base_qty` baris itu; dicek saat simpan dan
saat Ajukan dengan baris Customer Order terkunci.

### 4.3 Siklus (SR4)

```
Draft ─Ajukan─► Diajukan ─Setujui─► Open ─(diterima penuh)─► Ditutup
  └─Batalkan (alasan)       └─Tolak (alasan)     └─Tutup (alasan) ─► Ditutup
```

- Rekomendasi **dengan persetujuan** (retur menyentuh pendapatan dan stock).
  Bila user tidak mau persetujuan: Draft → *Terbitkan* → Open, seperti
  Delivery Order.
- **Open** = boleh dibuatkan Receipt Note.
- Menutup sendiri saat semua baris diterima penuh (*Ditutup — seluruhnya
  diterima*); *Tutup* manual melepas kuantitas yang tidak pernah datang.
- Tutup manual ditolak selama ada Receipt Note Draft atas Sales Return ini.
- **Tidak memposting apa pun.**

Izin: `SALES_RETURN_VIEW / _CREATE / _EDIT / _SUBMIT / _APPROVE / _CANCEL / _CLOSE`.

### 4.4 Yang ditulis balik

- `received_qty` di `sal_return_line` — ditulis oleh Receipt Note lewat fungsi
  modul Sales Return (`recordSalesReturnReceived`, §3.1).
- `returned_qty` di `log_delivery_note_line` — ditulis oleh posting Receipt
  Note lewat `recordDeliveryNoteReturned` milik modul Delivery Note. Inilah
  yang dibaca Invoice untuk menagih qty bersih (Kasus A) dan oleh Credit Note.

### 4.5 Penggantian barang (SR5)

Apakah retur **membuka kembali kuantitas Customer Order** supaya barang bisa
dikirim ulang (tukar barang)?

- **Rekomendasi tahap pertama: tidak.** Sales Return hanya retur untuk kredit.
  Penggantian dibuat sebagai Customer Order / Sales Order baru. `delivered_qty`
  Customer Order tidak diturunkan.
- Opsi lanjut: Tindak Lanjut *Ganti Barang* yang menurunkan `delivered_qty`
  baris SO / CO sehingga sisa bisa dikirim lagi lewat DO / DN — ini menyentuh
  penutupan otomatis CO (P97) dan pembagian kumulatif Invoice (P112), jadi
  disarankan sebagai fase terpisah.

---

## 5. Dokumen 2 — Receipt Note purpose `sales_return`

Receipt Note sudah standalone dengan purpose (P106, P125). Tambah purpose
kedua.

| Hal | `purchase_receipt` (ada) | `sales_return` (baru) |
| --- | --- | --- |
| Sumber | Purchase Order Open | **Sales Return Open** |
| Partner | Supplier | Customer |
| Nomor | `RN/…`, `RN-NP/…` mengikuti PO | `RN/…`, `RN-NP/…` mengikuti Sales Return (atau seri sendiri `RNR/…`, SR7) |
| Gudang | Gudang Tujuan PO | default gudang Delivery Note asal; boleh diganti |
| Lot | dibuat di sini | **dipilih dari baris tracking Delivery Note asal** — hanya lot yang keluar di baris itu, masing-masing ≤ keluar − sudah kembali |
| Lokasi / status | lokasi; status Tersedia | lokasi (P267) **dan status** Tersedia / Karantina / Diblokir |
| Nilai | cumulative share DPP PO | **cumulative share `cost_amount` baris tracking DN** (P114) |
| Jurnal | Dr Persediaan / Beban, Cr Barang Diterima Belum Ditagih | **Dr Persediaan / Cr HPP** (akun kategori item, fallback Account Mapping *Pengiriman Barang* — persis kebalikan DN) |
| Tulis balik | `received_qty` PO | `received_qty` Sales Return, `returned_qty` baris DN |

Lainnya sama: Draft → Posting → Posted, Batalkan Draft dengan alasan, preview
jurnal dry run (P103), satu transaksi di bawah kunci Sales Return, tidak boleh
melebihi sisa Sales Return.

Kode: `receipt-note.ts` saat ini memegang `PURCHASE_RECEIPT` sebagai konstanta.
Ikuti pola P268 di Delivery Note: buat `receipt-note-purposes.ts` (katalog) dan
pisahkan posting per purpose (`PURPOSE_POSTING`) — bagian bersama
(`receiveStock` per tracking row, jumlah baris & header) tetap satu.

Tabel: `log_receipt_note_line.source_doc_line_id` menunjuk baris Sales Return;
`log_receipt_note_tracking` mendapat `stock_status_id` dan, untuk retur,
`source_tracking_id` (baris tracking DN asalnya, weak) supaya cumulative share
nilainya bisa dihitung dan dicek.

---

## 6. Dokumen 3 — Credit Note Penjualan

Hanya untuk barang yang **sudah ditagih**. Penamaan (SR8): **Credit Note
Penjualan** (`fin_ar_credit_note(_line)`, `CNS/…` dan `CNS-NP/…`, Finance ›
Invoice › *Credit Note Penjualan*). Sengaja **bukan** "Nota Retur" — di
Indonesia Nota Retur adalah dokumen pajak buatan pembeli; sama seperti P99
memisahkan *Invoice* dari *Faktur*.

### 6.1 Isi

- Satu **Sales Return** (sumber) dan satu **Invoice Penjualan** yang dikoreksi
  (SR9: satu Credit Note per Invoice; bila barang retur tersebar di dua
  Invoice, dibuat dua Credit Note).
- Baris = **baris Receipt Note `sales_return` yang posted**, yang baris DN-nya
  ditagih Invoice posted tersebut; masing-masing dikredit paling banyak sekali
  oleh Credit Note yang hidup (pola P97).
- Angka per baris dari baris Invoice dengan cumulative share (§2.6); header =
  jumlah baris. Disimpan: bruto, diskon, DPP, DPP Nilai Lain, PPN, kurs dan
  `base_` (P271).
- Tanggal = tanggal jurnal, tidak sebelum Receipt Note. Referensi: NSFP faktur
  Invoice (dibaca dari modul Pajak), No. Nota Retur customer (dari Sales
  Return).

> **Sebagaimana dibangun (P292):** baris Credit Note adalah **baris Invoice**,
> bukan baris Receipt Note: ruangnya = yang kembali setelah ditagih (`returned_qty`
> DN di atas yang sudah ditagih bersih, P291) dikurangi Credit Note hidup lain.
> Credit Note tidak merujuk Sales Return; No. Nota Retur customer diketik di
> Credit Note. Hasil akuntansinya sama, dan satu Invoice bisa dikredit beberapa kali.

### 6.2 Posting

Satu transaksi, di bawah kunci Customer Order (seperti Invoice):

1. Jurnal: **Dr Retur Penjualan** (DPP) · **Dr PPN Keluaran** (PPN) /
   **Cr Piutang Usaha** (DPP + PPN, nama customer).
2. AR item **tipe `Return`** (tampil *Retur*, arah Decrease), sumber = Credit
   Note, scope = Customer Order (P140), lahir di total Credit Note.
3. Diterapkan ke AR item Invoice sebatas saldonya — dua event, cermin P117:
   `ReturnApplied` di item Invoice (turun), `ReturnUsed` di item Retur (turun).
4. Sisa item Retur tetap terbuka = kredit customer (SR2-A).
5. `afterPost` hook untuk Nota Retur di modul Pajak — kosong selama modul
   Pajak disembunyikan (§3.3).

Lifecycle: Draft → Posting → Posted (final), Batalkan Draft. Izin
`SALES_CREDIT_NOTE_VIEW / _CREATE / _EDIT / _POST / _CANCEL`. Konfirmasi
Posting memperlihatkan jurnal lewat dry run (P103).

### 6.3 Dampak ke dokumen lain

- **Penerimaan dari Customer**: sisa Invoice = saldo item Invoice (sudah
  turun oleh `ReturnApplied`). Basis positional share PPh memakai total
  Invoice **dikurangi** Credit Note (§3.2) — perlu dicek di
  `settleBillFromCash` / pembacaan `before`.
- **Invoice Penjualan** (Kasus A): baris Invoice menagih `base_qty −
  returned_qty` baris DN; baris yang sudah diretur penuh tidak bisa dipilih.
- **Laporan**: Buku Piutang dan Saldo Piutang menampilkan item Retur di buku
  Piutang Usaha; Umur Piutang menampilkan kredit Retur seperti kolom Uang Muka
  (tidak di-aging).

---

## 7. Kredit customer sisa (fase lanjut)

Di luar build pertama, tetapi perlu disepakati arahnya (SR10):

- **Pengeluaran purpose `customer_refund`** (*Pengembalian Dana Customer*):
  membayar item Retur terbuka — Dr Piutang Usaha / Cr Kas & Bank, event
  `Payment` di item Retur. Mesin yang sama bisa dipakai untuk *Pengembalian
  Uang Muka* yang juga belum dibangun (§17).
- **Dipakai Invoice berikutnya** dari Customer Order yang sama: picker *Pilih
  Uang Muka* di Invoice ikut menampilkan item Retur (tanpa PPN — PPN-nya sudah
  dibalik di Credit Note).

---

## 8. Skema (ringkas)

| Tabel / kolom | Baru / ubah |
| --- | --- |
| `sal_return` (header §4.1, status, `status_reason`, nomor) | baru |
| `sal_return_line` (`delivery_note_id`, `delivery_note_line_id` weak, item, `base_qty`, `received_qty`) | baru |
| `log_delivery_note_line.returned_qty` | baru, default 0, CHECK ≤ `base_qty` |
| `log_receipt_note_tracking.stock_status_id`, `source_tracking_id` | baru |
| `fin_ar_credit_note(_line)` (angka + `base_`, `invoice_id`, `sales_return_id`, `journal_id`) | baru |
| enum `ArItemType` + `Return`; enum `ArEvent` + `ReturnApplied`, `ReturnUsed` | ubah |
| `ReturnStatus`, `CreditNoteStatus` | baru |
| `sys_doc_type`: Sales Return, Credit Note Penjualan | seed |
| Account Mapping: *Account Retur Penjualan* | seed / mapping |

`DBML/erp.dbml.md` diperbarui di commit yang sama dengan migrasinya (§9).
`tests/module-boundaries.test.ts`: `sal_return` milik modul Penjualan, dibaca
Receipt Note dan Credit Note lewat fungsi bernama; Credit Note membaca DN dan
Invoice lewat fungsi modulnya.

---

## 9. Langkah build

Masing-masing satu commit, berhenti untuk review (memory: *phase review gate*).

| # | Langkah | Selesai bila |
| --- | --- | --- |
| 0 | Keputusan SR1–SR10 dicatat di `Claude-ERP.md` §12 — **selesai 19/11/2026 (P287)** | user setuju |
| 1 | **Sales Return** — skema, modul, workflow, form + dialog pilih DN, list, izin, menu — **selesai 19/11/2026 (P288)** | buat → ajukan → setujui di browser; batas qty dicek |
| 2 | **Receipt Note `sales_return`** — **selesai 19/11/2026 (P289)** — katalog purpose, posting per purpose, pilih lot dari tracking DN, status stock, `returned_qty` DN, `received_qty` SR, tutup otomatis SR | stock kembali di lot yang sama; jurnal Dr Persediaan / Cr HPP = nilai keluar; Kartu Stok & Nilai Persediaan benar |
| 3 | **Invoice menagih qty bersih** (Kasus A) — **selesai 19/11/2026 (P291)** | DN yang diretur sebagian ditagih sisanya; diretur penuh tidak bisa dipilih |
| 4 | **Credit Note Penjualan** — skema, AR item `Return`, event, posting, preview, list — **selesai 19/11/2026 (P292)**; baris per baris Invoice (lihat §6.1) | jurnal dan AR item benar untuk: belum dibayar, dibayar sebagian, lunas (kredit sisa), Invoice ber-uang-muka, USD |
| 5 | **Penerimaan & laporan** — basis PPh setelah retur, Buku/Saldo/Umur Piutang — **selesai 19/11/2026 (P293)** | penerimaan atas Invoice yang diretur sebagian benar |
| 6 | **`db:reconcile`** — **selesai 19/11/2026 (P294)** — Piutang Usaha = item Invoice − item Retur per customer; HPP dibalik = nilai keluar; retur ≤ kirim; Credit Note ≤ baris Invoice; `returned_qty` = Σ Receipt Note retur posted | semua cek hijau |
| 7 | (lanjut) Pengembalian Dana Customer, kredit dipakai Invoice berikutnya — **selesai 19/11/2026 (P295)**; Nota Retur di modul Pajak dan Perlu Pembetulan bukti potong menunggu modul Pajak dibuka | sesuai keputusan saat itu |

Tes: satu suite end-to-end `tests/sales-return-flow.test.ts` (Kasus A, Kasus
B lunas & belum lunas, uang muka, retur sebagian dua kali → retur penuh tepat
di angka Invoice, USD).

---

## 10. Titik keputusan untuk user

| # | Pertanyaan | Rekomendasi |
| --- | --- | --- |
| SR1 | Tiga dokumen (Sales Return → Receipt Note → Credit Note) | Ya — mengikuti P106 / P107 dan SAP / Odoo |
| SR2 | Bagian yang sudah dibayar → kredit customer sebagai AR item *Retur* | Opsi A (ubah §10.2 aturan 12: Kredit Pelanggan kini dimodelkan) |
| SR3 | Alasan retur: daftar tetap di kode + keterangan | Ya |
| SR4 | Sales Return dengan persetujuan (Ajukan → Setujui) | Ya |
| SR5 | Penggantian barang di fase pertama | Tidak; pakai order baru |
| SR6 | No. Nota Retur customer wajib sebelum Credit Note diposting (customer PKP) | Ya, tapi tunggu modul Pajak dibuka; sementara opsional |
| SR7 | Receipt Note retur pakai seri `RN/…` yang sama atau `RNR/…` | Seri yang sama (P106: satu seri per dokumen) |
| SR8 | Nama *Credit Note Penjualan*, prefix `CNS` | Ya |
| SR9 | Satu Credit Note per Invoice | Ya |
| SR10 | Kredit sisa: refund lewat Pengeluaran dan/atau dipakai Invoice berikutnya | Keduanya, fase 7 |

## 11. Pertanyaan terbuka (verifikasi konsultan pajak)

| # | Hal |
| --- | --- |
| QR1 | Nota Retur untuk pembeli non-PKP di Coretax (siapa yang membuat, `tax_concept.md` Q15) |
| QR2 | Batas waktu pembuatan Nota Retur dan pembetulan bukti potong PPh 22 |
| QR3 | Retur atas faktur yang belum diberi NSFP (Invoice posted tapi faktur belum diupload) — cukup koreksi di sumber? (`tax_concept.md` §5.3 baris kedua) |
| QR4 | Penyajian saldo kredit customer di Neraca (reklasifikasi ke liabilitas) |

---

## 12. Revisi: Credit Note sebagai kredit terbuka, lalu Penerapan Kredit (P298)

> Disepakati user 20/11/2026 setelah membandingkan ERP mainstream. **Langkah
> 8 dan 9 dibangun 25/11/2026 (P329–P332).** Menggantikan penerapan otomatis di §6.2 (SR2 tetap: kredit tetap
> AR item *Retur*) dan isian *Kredit Retur Dipakai* di Invoice (P295 bagian 2).

### 12.1 Pembanding

| ERP | Credit memo saat diposting | Memotong invoice | Refund |
| --- | --- | --- | --- |
| SAP S/4HANA | Open item kredit di akun customer, boleh menyebut referensi invoice | Langkah terpisah: clearing (F-32) atau saat pembayaran masuk | Pembayaran keluar atas open item kredit |
| Business Central | Diterapkan ke invoice bila *Applies-to Doc. No.* diisi; selain itu terbuka | Belakangan lewat *Apply Entries*, ke entri terbuka mana pun milik customer | Refund atas kredit terbuka |
| NetSuite | Tab *Apply* boleh kosong (*unapplied*) | Belakangan lewat Customer Payment atau dari Credit Memo | *Customer Refund* |
| Odoo | *Full refund* langsung direkonsiliasi; *partial* tetap terbuka | *Outstanding credits* di invoice terbuka mana pun milik customer | Register Payment atas credit note |
| Accurate / Jurnal | Retur memilih: kurangi piutang faktur atau kembalikan uang | Saat retur | Saat retur |

Polanya: **kredit terbuka dulu**; penerapan langsung ke invoice asal hanya
pintasan opsional; penerapan berikutnya ke invoice terbuka mana pun dari
customer dan currency yang sama, tidak dibatasi per order; refund adalah
transaksi kas atas kredit terbuka. Ini juga konsep open item di knowledge
base (`ar_ap_open_item_concept.md`: alokasi antar item partner dan currency
yang sama).

### 12.2 Keputusan

| # | Keputusan |
| --- | --- |
| SR11 | **Credit Note posted = kredit terbuka.** Posting tetap menulis Dr Retur Penjualan · Dr PPN Keluaran / Cr Piutang Usaha dan item *Retur* sebesar totalnya, tetapi **tidak lagi otomatis** memotong Invoice asal. |
| SR12 | **Tidak ada potong otomatis** (P330, user 25/11/2026; menggantikan opsi *Langsung potong Invoice asal*). Credit Note tidak pernah memotong Invoice; kredit hanya dipotongkan lewat menu Penerapan Kredit. |
| SR13 | **Dokumen Penerapan Kredit** (`fin_ar_credit_application(_line)`, `PKR/YYYY/MM/NNNN`, Finance › Invoice): satu customer dan satu currency; tiap baris = satu Credit Note (item Retur terbuka) → satu Invoice Penjualan terbuka, dengan nilai. Draft menahan nilainya; Posting menulis *Retur Dipakai Invoice* / *Retur Diterapkan* pada kedua item, saling menyebut. **Rupiah: tanpa jurnal**; valas: dua kaki Piutang pada base masing-masing + selisih kurs. Batalkan Draft dengan alasan; posted final. Izin `SALES_CREDIT_APPLICATION_VIEW / _CREATE / _EDIT / _POST / _CANCEL`. |
| SR14 | **Lintas Customer Order boleh**, customer dan currency sama. Item Retur tetap ber-scope order asalnya (untuk laporan); penerapan tidak memeriksa scope. |
| SR15 | **Isian *Kredit Retur Dipakai* di Invoice (P295) dihapus**, bersama `fin_ar_invoice.credit_used_amount` dan `fin_ar_invoice_credit_use`; satu jalan memotong invoice = Penerapan Kredit. Migrasi menolak bila ada data yang memakainya. |
| SR16 | **Basis PPh** Invoice asal turun saat Credit Note diposting, apa pun penggunaannya (P293 tetap). Kredit dari Credit Note lain yang diterapkan ke sebuah Invoice mengurangi tagihannya tetapi tidak basis PPh-nya. |
| SR17 | **Refund** tetap Pengeluaran *Pengembalian Dana Customer* (P295 bagian 1). |
| SR18 | **Fase lanjut:** kredit sebagai sumber dana di Penerimaan dari Customer (pola NetSuite / Odoo), dan **Debit Note Pembelian** untuk retur pembelian dengan mesin yang sama di AP (item AP *Retur*, diterapkan ke Invoice Pembelian mana pun dari supplier yang sama atau dikembalikan lewat Penerimaan). Istilah *Debit Note* mengikuti praktik Indonesia (nota dari pembeli ke supplier, mengurangi hutang), bukan arti Odoo (tagihan tambahan). |

### 12.3 Efek

| Hal | Efek |
| --- | --- |
| Penjualan, PPN Keluaran | Turun saat Credit Note diposting, di periode retur — tidak bergantung pada penerapan |
| Piutang Usaha GL | Turun saat Credit Note diposting (item Retur di akun yang sama); per customer = item Invoice − item Retur |
| Invoice asal | Saldo penuh sampai kredit diterapkan; Umur Piutang tetap meng-aging-nya, kolom *Kredit Retur* mengurangi Posisi Bersih |
| Penerimaan | Sisa Invoice = total − dibayar − retur diterapkan (P293, tidak berubah) |
| Penerapan Kredit | Hanya AR item bergerak dalam rupiah; reconcile memeriksa baris penerapan = entri buku |

### 12.4 Langkah build

Disusun ulang 20/11/2026 supaya lebih hemat: kode P295 yang akan dihapus
tidak di-refactor dulu, langkah 10 dilebur ke 8, dan reconcile serta test ikut
di setiap langkah, bukan langkah sendiri. Dua commit, masing-masing berhenti
untuk review.

**Syarat sebelum langkah 8:** hitung baris `fin_ar_invoice.credit_used_amount > 0`
dan `fin_ar_invoice_credit_use` di lokal dan Neon. Bila ada, migrasi menolak
(SR15), dan datanya direset dulu dengan persetujuan user, seperti P262.

| # | Langkah | Isi | Selesai bila |
| --- | --- | --- | --- |
| 8 ✓ P329, centang dihapus P330 | **Credit Note jadi kredit terbuka + hapus isian kredit di Invoice** (gabungan 8 lama dan 10) | **Satu migrasi:** `fin_ar_credit_note.apply_to_invoice boolean default false`; drop `fin_ar_invoice.credit_used_amount` (beserta CHECK-nya) dan `fin_ar_invoice_credit_use`. **Helper baru di `ar-item.ts`:** `applyReturnCredit(tx, { returnItemId, invoiceItemId, amount, date, doc, notes })`, yaitu dua `settleArItem` (`ReturnApplied` di item Invoice, `ReturnUsed` di item Retur), dan mengembalikan `{ returnBase, invoiceBase, fx }`. Diambil dari `ar-credit-note.ts` sekitar baris 430 dan dipakai di sana hanya bila `apply_to_invoice`. **Invoice:** hapus `credit_used` dari validasi, simpan, posting (blok `returnItemsForInvoice` sekitar baris 993–1012, `bases.credits` di `buildPosting`) dan `invoice-form.tsx`. `returnItemsForInvoice` dihapus, atau dibiarkan bila langkah 9 memakainya. **Form Credit Note:** centang *Langsung potong Invoice asal* di header, dan preview dry run membaca centang itu. **Reconcile:** buang cek *kredit dipakai = baris credit-use*; cek P292/P295 lain tetap jalan. DBML, `truncate-transactions.ts`, dicatat di `Claude-ERP.md` | Tanpa centang: item Retur terbuka penuh dan Invoice tidak berubah. Dengan centang: angkanya sama dengan P292. Form Invoice tanpa isian kredit. `npm test`, lint, build dan `db:reconcile` hijau |
| 9 ✓ P332, dicoba di layar dan tab Penggunaan Kredit P335 | **Penerapan Kredit** (SR13, SR14) | **Skema:** `fin_ar_credit_application` (`PKR/…`, customer, currency, tanggal, status, `status_reason`, `journal_id`) dan `_line` (`credit_note_id`, `return_item_id`, `invoice_id`, `invoice_item_id`, `amount`, `base_return_amount`, `base_invoice_amount`, `fx_difference`). Enum status, tipe dokumen di **akhir** seed, izin `SALES_CREDIT_APPLICATION_*` yang diberikan migrasi ke role pemegang `SALES_CREDIT_NOTE_*`. **Modul:** salin kerangka Credit Note (workflow Draft → Posted, Batalkan dengan alasan, actions, list, `DocumentHeader`). Pilihan baris memakai yang sudah ada: kredit = item Retur terbuka per customer dan currency (`returnItemsForInvoice` diubah menyaring partner dan currency, bukan scope); Invoice = `settlementInvoices` / `unpaidSalesInvoiceIds`. **Penahanan:** sisa bebas = saldo item − Draft Penerapan lain − Draft Pengembalian Dana Customer, di kedua arah (`refundableCreditNotes` ikut mengurangi Draft Penerapan). **Posting:** `lockArItems`, lalu `applyReturnCredit` per baris. Rupiah tanpa jurnal; valas dua kaki Piutang pada base masing-masing + Selisih Kurs (pola `bases.credits` dari Invoice lama). Preview dry run (P103). **Menu** Finance › Invoice › *Penerapan Kredit*. **Reconcile:** baris posted = entri buku yang ditulisnya; item Retur `asal − ReturnUsed − refund = saldo`. **Test:** `tests/credit-application.test.ts`, yaitu kredit order A melunasi Invoice order B, Draft menahan, rupiah tanpa jurnal, dan satu kasus USD. Dicatat di `Claude-ERP.md` | Alur lintas order jalan di browser; semua cek hijau |
| 10 | (lanjut, SR18) Kredit sebagai sumber dana di Penerimaan; Debit Note Pembelian bersama retur pembelian | | Sesuai keputusan saat itu |

## 13. Credit Note terbit otomatis saat retur diterima (P381)

> **Diputuskan dan dibangun 09/12/2026** (user). Mengubah SR8 dan P292 tentang cara
> Credit Note dibuat; SR2, SR11, SR12 dan Penerapan Kredit tidak berubah.

**Masalahnya.** Bila barang yang sudah ditagih kembali, Receipt Note membalik HPP,
sedangkan penjualan, PPN dan piutang baru dibalik saat seseorang membuat Credit Note.
Di antara keduanya laba kotor salah, dan Credit Note bisa terlupa.

**Keputusan.** Barang dianggap kembali **bersama Credit Note-nya**. Credit Note itulah
yang diperlakukan sebagai nota retur. Menu Nota Retur untuk pajak dikembangkan nanti
bersama modul Pajak.

| # | Aturan |
| --- | --- |
| SR19 | **Posting Receipt Note `sales_return` menerbitkan dan memposting Credit Note Penjualan dalam transaksi yang sama.** Dibuat satu per Invoice Penjualan posted yang menagih baris Delivery Note yang kembali (SR9). Isinya seluruh yang kembali **sesudah** ditagih dan belum dipegang Credit Note hidup lain, dengan angka bagian kumulatif baris Invoice (P112). Barang yang belum ditagih tidak dikredit; Invoice berikutnya menagih qty setelah retur (P291). |
| SR20 | Tanggalnya Tanggal Terima, atau tanggal Invoice bila Invoice lebih baru. No. Nota Retur diambil dari Sales Return, dan catatannya menyebut Sales Return serta Receipt Note. |
| SR21 | Kreditnya terbuka seperti SR11: dipotongkan lewat Penerapan Kredit atau dikembalikan lewat Pengembalian Dana Customer. Credit Note manual tetap ada, tetapi ruangnya biasanya sudah habis. |
| SR22 | Konfirmasi Posting Receipt Note menampilkan kedua journal dengan dry run: Persediaan / HPP, lalu Retur Penjualan · PPN Keluaran / Piutang. Bila Credit Note tidak bisa dibuat (misalnya Account Mapping kosong atau periodenya terkunci), Receipt Note ikut ditolak dengan pesannya. |

**Dependensi.** Receipt Note (Persediaan) tidak memanggil modul Finance secara
langsung. Server Action mengisi hook `creditReturn` dengan `creditReturnedGoods`
dari `ar-credit-note.ts`, sama seperti hook pajak (P100). Receipt Note yang
diposting lewat script tanpa hook tidak membuat Credit Note.

## 14. Retur setelah Invoice: ganti uang atau ganti barang (P402)

> **Disepakati 17/12/2026 (user), dibangun (P404–P407).** SR24, SR27–SR29 dan SR31 **diganti §15**. Membalik §13 (SR19–SR22, P381)
> dan mengubah cara Credit Note dibuat (P292). Retur **sebelum** Invoice tidak berubah:
> Invoice tetap menagih qty kirim − retur (P291), tanpa Credit Note.

**Masalahnya.** Ada kesepakatan dengan customer bahwa barang yang kembali tidak selalu
dianggap retur: barang itu dikerjakan ulang lalu dikirim lagi. Credit Note otomatis
(P381) membalik penjualan dan PPN untuk barang yang nanti dikirim ulang.

### 14.1 Alur

```
Sales Return ──► Receipt Note sales_return        (alur retur selesai di sini)
                         │
         ┌───────────────┴────────────────┐
   ganti uang                        ganti barang
   Credit Note Penjualan             (proses ulang — di luar sistem)
   dari Receipt Note retur           Pengajuan Pengiriman Kembali  ── dokumen sendiri,
   │                                 │                                hanya menyebut retur
   ├─ Penerapan Kredit (potong Inv.) └─ Delivery Note purpose return_redelivery
   └─ Pengembalian Dana Customer
```

### 14.2 Keputusan

| # | Keputusan |
| --- | --- |
| SR23 | **Receipt Note `sales_return` tidak lagi membuat Credit Note.** Hook `creditReturn` dilepas dari posting Receipt Note retur; posting hanya memasukkan stok (Dr Persediaan / Cr HPP, §5). Menggantikan SR19–SR22. **Sales Return tetap Ditutup saat barangnya sudah diterima seluruhnya** (P289, tidak berubah). |
| SR24 | **Ganti uang = Credit Note Penjualan yang mengambil dari Receipt Note retur.** User memilih satu Receipt Note `sales_return` yang diposting, lalu memilih baris dan **qty** yang dikredit. Satu baris Receipt Note dapat dikredit beberapa kali, totalnya tidak melebihi qty yang diterima. Hanya bagian yang kembali **setelah ditagih** yang boleh dikredit (aturan ruang P292 tetap di tingkat baris Delivery Note). Harga, DPP, PPN dan PPh tetap bagian kumulatif baris Invoice yang menagih baris Delivery Note itu (P112). Credit Note manual yang memilih baris Invoice langsung diganti cara ini. |
| SR25 | **Satu Credit Note = satu Receipt Note retur dan satu Invoice** (SR9 tetap). Bila barang di satu Receipt Note ditagih dua Invoice, dibuat dua Credit Note. Penggunaan kreditnya tidak berubah: Penerapan Kredit atau Pengembalian Dana Customer (SR11–SR17). |
| SR26 | **Ganti barang tidak membuat Credit Note.** Penjualan, PPN dan piutang Invoice asal tetap. Proses ulang barang tidak dimodelkan. |
| SR27 | **Pengajuan Pengiriman Kembali** (`sal_return_redelivery(_line)`, `PPK/YYYY/MM/NNNN`, Penjualan › Sales Return): dokumen Penjualan **dengan siklus sendiri**, **tidak merujuk Receipt Note atau Sales Return**. Retur hanya **disebut** di kolom teks *Referensi Retur*, tanpa pemeriksaan. Header: customer, alamat kirim, Tanggal Kirim, Referensi Retur, Catatan. Baris: Barang (Kelola Stok) dan qty di satuan dasar; **tanpa harga dan pajak**. |
| SR28 | **Pengajuan pakai persetujuan:** Draft → *Ajukan* → Diajukan → *Setujui* → Open → Ditutup (otomatis saat terkirim seluruhnya, atau *Tutup* dengan alasan); *Batalkan* (Draft) dan *Tolak* (Diajukan) final dengan alasan. Tidak memposting apa pun. Izin `SALES_REDELIVERY_VIEW / _CREATE / _EDIT / _SUBMIT / _APPROVE / _CANCEL / _CLOSE`. |
| SR29 | **Delivery Note purpose `return_redelivery`** (*Pengiriman Kembali Retur*, seri `SJ/…`): sumber satu Pengajuan Open, langsung tanpa Delivery Order. Gudang dipilih di Delivery Note; lot apa pun yang Tersedia di gudang itu (FEFO, P95). Posting mengeluarkan stok dan **diperlakukan sama dengan Delivery Note `sales_delivery`** (SR31): untuk barang jadi tidak ada jurnal, HPP-nya dibentuk di closing. Tidak ada Invoice dan tidak ada faktur. Menulis `delivered_qty` ke baris Pengajuan. |
| SR30 | **Penutupan HPP membaca `return_redelivery` sebagai barang keluar ke customer** (direvisi 17/12/2026; menggantikan "tidak dibaca closing"). Qty terjual bersih = Delivery Note `sales_delivery` + `return_redelivery` − Receipt Note `sales_return` yang diposting. Tanpa ini, barang yang kembali lalu diganti mengurangi HPP secara permanen padahal barangnya tetap keluar ke customer. |
| SR31 | **Tidak ada barang makloon dan non-makloon, yang ada barang jadi** (user 17/12/2026, menegaskan P399). Makloon dan non-makloon hanya kategori. Semua barang jadi yang keluar lewat Delivery Note penjualan, kembali lewat Receipt Note retur, atau dikirim ulang lewat `return_redelivery` mendapat perlakuan yang sama: hanya qty yang bergerak, tanpa jurnal stok, dan HPP dibentuk di closing dari qty terjual bersih. |
| SR32 | **Piutang dipotong oleh Credit Note, bukan saat barang diterima**, sesuai pola mainstream (SAP Returns / Advanced Returns Management, Business Central, NetSuite, Odoo, D365: penerimaan retur hanya menyentuh stok, dokumen kredit terpisah memotong piutang). Credit Note selalu menulis jurnal **dan** AR item *Retur* sekaligus; AR item adalah rincian akun Piutang Usaha, bukan catatan terpisah dari neraca. |

### 14.2a Jurnal per langkah (barang jadi)

Contoh: barang ditagih Rp 1.000.000 + PPN 110.000.

| Langkah | Jurnal | AR item |
| --- | --- | --- |
| Receipt Note `sales_return` | **Tidak ada**; hanya qty stok bertambah | Tidak ada |
| Credit Note (ganti uang) | Dr Retur Penjualan 1.000.000 · Dr PPN Keluaran 110.000 / Cr Piutang Usaha 1.110.000 | Item *Retur* 1.110.000, kredit terbuka |
| Penerapan Kredit / refund | Rupiah: tanpa jurnal / Dr Piutang · Cr Kas & Bank | *Retur Dipakai Invoice* / *Pembayaran* |
| Delivery Note `return_redelivery` (ganti barang) | **Tidak ada**; hanya qty stok berkurang | Tidak ada |
| Closing HPP | HPP dari qty terjual bersih (SR30) | — |

> Sampai P399 dibangun, kode yang berlaku baru memperlakukan Barang Jadi Makloon seperti ini (P390, P398); barang jadi lain masih menulis Persediaan / HPP di Delivery Note dan Receipt Note. Langkah 14 mengikuti aturan yang berlaku saat dibangun.

### 14.3 Efek yang perlu diketahui

| Hal | Efek |
| --- | --- |
| Laba kotor | Penerimaan retur tidak menulis jurnal, jadi tidak ada celah di buku sampai closing. Celah hanya muncul bila closing jatuh di antara penerimaan dan keputusan ganti uang / ganti barang: qty retur sudah mengurangi HPP, Credit Note atau pengiriman ulangnya belum. Sama dengan mainstream, dan diterima. |
| Retur yang belum diputuskan | Karena Pengajuan tidak merujuk penerimaan, sistem **tidak tahu** barang retur mana yang sudah diganti. Yang bisa dilacak hanya bagian yang belum dikredit; ubin *Retur Belum Dikredit* hanya informasi, bukan tugas. |
| Barang yang dikirim ulang | Tidak menyentuh `delivered_qty` Customer Order, Sales Order atau Delivery Order, dan tidak ditagih. |
| Pajak | Ganti barang: tidak ada nota retur, tidak ada faktur baru. Ganti uang: Credit Note tetap diperlakukan sebagai nota retur sampai modul Pajak dibuka (QR5). |

### 14.4 Langkah build

Empat commit, masing-masing berhenti untuk review di Neon. Urutan 11 → 12 → 13 → 14:
11 dan 12 menyelesaikan cabang ganti uang dan dapat dipakai sendiri; 13 dan 14 cabang
ganti barang. Retur pembelian tidak disentuh: Delivery Note `purchase_return` tetap
menerbitkan Credit Note Pembelian sendiri (P393), lihat QR7.

**Langkah 11 ✓ P404 — Lepas Credit Note otomatis (SR23).** Tanpa migrasi.
- `src/app/actions/receipt-note.ts`: Posting dan preview tidak lagi mengirim `creditReturn`.
- `receipt-note.ts`: hapus `ReturnCreditHook`, opsi `creditReturn` dan cabang dry run gandanya (sekitar baris 1117); konfirmasi Posting kembali satu journal.
- `ar-credit-note.ts`: hapus `creditReturnedGoods`.
- `tests/sales-return.test.ts`: kasus P381 diganti dengan "barang sudah ditagih diterima, tidak ada Credit Note, Piutang tetap".
- *Selesai bila:* Receipt Note retur hanya memposting stok; `npm test`, lint, build, `db:reconcile` hijau.

**Langkah 12 ✓ P405 — Credit Note dari Receipt Note retur (SR24, SR25, SR32).** Kolom *Dikredit* di halaman Receipt Note belum dibuat.
- Migrasi: `fin_ar_credit_note.receipt_note_id` dan `fin_ar_credit_note_line.receipt_note_line_id`, keduanya `Int?` tanpa FK (modul lain, §3.1); Credit Note lama tetap kosong. `invoice_line_id` tetap, diturunkan dari baris Delivery Note → baris Invoice. DBML diperbarui.
- `receipt-note.ts`: `creditableReturnLines(filter)` — baris Receipt Note `sales_return` yang diposting: qty diterima, baris Delivery Note sumber, item, No. Stok, customer.
- `ar-credit-note.ts`: sumber form = Receipt Note retur yang masih punya ruang. Ruang satu baris = diterima − Credit Note hidup pada baris itu, dibatasi aturan P292 (hanya yang kembali setelah ditagih, per baris Delivery Note). Satu Credit Note = satu Receipt Note + satu Invoice; angka tetap bagian kumulatif baris Invoice (P112). Pilih baris Invoice langsung dihapus.
- Form: pilih Receipt Note retur → bila barangnya ditagih lebih dari satu Invoice, pilih Invoice → baris terisi sisa, qty bisa diturunkan. No. Nota Retur dari Sales Return.
- Register Credit Note: ubin *Retur Diterima, Belum Dikredit* (P369, informasi).
- Halaman Receipt Note retur: kolom *Dikredit* per baris (disusun halaman dari modul Credit Note).
- `db:reconcile`: Σ qty Credit Note hidup per baris Receipt Note ≤ diterima. Test: kredit sebagian dua kali, ditolak bila melebihi, barang yang belum ditagih tidak bisa dikredit.
- *Selesai bila:* ganti uang jalan dari layar sampai Penerapan Kredit dan refund.

**Langkah 13 ✓ P406 — Pengajuan Pengiriman Kembali (SR27, SR28).** Menunya sejajar Sales Return di Penjualan › Dokumen.
- Migrasi: `sal_return_redelivery` (`redelivery_no` `PPK/YYYY/MM/NNNN` satu seri, tanggal, Tanggal Kirim, customer, alamat, `return_ref` teks, status dengan enum sendiri, `status_reason`, catatan) dan `_line` (item, satuan dasar, `base_qty`, `delivered_qty`, CHECK terkirim ≤ qty). Izin `SALES_REDELIVERY_VIEW / _CREATE / _EDIT / _SUBMIT / _APPROVE / _CANCEL / _CLOSE`, diberikan ke pemegang `SALES_RETURN_*` sepadan. Tipe dokumen di akhir seed.
- Modul `sales-redelivery.ts` + workflow (salinan pola Sales Return: Draft → Ajukan → Setujui → Open → Tutup / otomatis Ditutup; Batalkan, Tolak). Baris: Barang Kelola Stok, Dapat Dijual.
- Layar: Penjualan › Sales Return › *Pengajuan Pengiriman Kembali*, register `DocumentRegister`, form header → tab Barang → Riwayat. Alamat yang dipakai dilindungi (P53).
- *Selesai bila:* Draft → Open lewat Setujui; tidak memposting apa pun.

**Langkah 14 ✓ P407 — Delivery Note `return_redelivery` (SR29, SR30, SR31).** Tidak ada tombol terpisah di register: Tujuan *Pengiriman Kembali Retur* dipilih di form Delivery Note baru.
- `delivery-note-purposes.ts`: purpose `return_redelivery` (*Pengiriman Kembali Retur*), sumber `sal_return_redelivery`, partner Customer, status Tersedia. Gudang dipilih di Delivery Note (tidak ada Delivery Order).
- `delivery-note.ts`: `PURPOSE_POSTING` sendiri. Mengeluarkan stok seperti `sales_delivery` dan **memakai perlakuan barang jadi yang sama**: hari ini Barang Jadi Makloon bernilai 0 tanpa jurnal, barang lain Dr HPP / Cr Persediaan sampai P399. Menulis `delivered_qty` lewat fungsi modul Pengajuan; Pengajuan Ditutup sendiri saat terkirim penuh; Tutup Pengajuan ditolak selama ada Delivery Note Draft.
- Closing: `deliveredQtyByItems`, `salesDeliveriesOfItems` dan pengecek Draft di `makloon-close.ts` membaca `sales_delivery` **dan** `return_redelivery` (SR30). Laporan closing menyebut pengiriman kembali sebagai dokumennya.
- Form Delivery Note: *Buat Pengiriman Kembali* di register, `?purpose=return_redelivery&source=`.
- `db:reconcile`: terkirim = Delivery Note posted per baris Pengajuan. Test: retur diterima, Pengajuan, kirim ulang, qty terjual bersih di closing tidak turun.
- *Selesai bila:* barang dikirim ulang, ikut qty terjual di closing, Pengajuan Ditutup.

**Setiap langkah juga:** DBML bila ada migrasi, `docs/Claude-ERP.md` (§12 baris P baru, §1.5), centang langkah di sini, `Script Penjelasan/Sales Return/`, migrasi dan seed Neon setelah push.

### 14.5 Pertanyaan terbuka

- **QR5** — Konsultan pajak: pengiriman barang pengganti atas barang yang sudah difaktur, tanpa nota retur dan tanpa faktur baru.
- **QR6** — Pengajuan tidak merujuk retur; apakah customer pada Pengajuan bebas, atau harus customer yang punya Sales Return? Rekomendasi: bebas, sesuai "siklus sendiri".
- **QR7** — Retur pembelian (P393) tetap menerbitkan Credit Note Pembelian otomatis saat barang dikirim ke supplier. Apakah perlu diseragamkan dengan SR23? Rekomendasi: biarkan, karena di sisi pembelian tidak ada jalur ganti barang.

---

## 15. Dokumen Keputusan Retur dan akun perantara di penjualan (P413)

> **Disepakati 23/12/2026 (user, dari papan tulis), belum dibangun.** Mengubah §14:
> SR24 (qty kredit dipilih user), SR27–SR29 (Pengajuan Pengiriman Kembali) dan SR31
> (barang jadi tanpa jurnal) diganti di sini. SR23, SR25, SR26 dan SR32 tetap.

**Masalahnya.** Setelah retur diterima, tidak ada yang mencatat apakah barangnya diganti
uang atau diganti barang. Pembuat Nota Kredit dan pembuat pengiriman masing-masing
menentukan qty sendiri, sehingga barang yang sama bisa dikredit **dan** dikirim ulang.

**Prinsipnya.** Penjualan mengikuti pembelian: saat barang keluar atau masuk, Persediaan
dilawankan dengan **akun perantara** dulu. HPP dan piutang baru bergerak saat Invoice,
Nota Kredit atau pengiriman penggantinya diposting.

*Nota Kredit* di bagian ini adalah dokumen **Credit Note Penjualan** yang sudah ada (`CNS/…`).

### 15.1 Pohon proses

```
PO Customer → Delivery Note penjualan
│
├─ Sales Return  (Draft → Diajukan → Open; Ditolak / Dibatalkan / Ditutup)
│    └─ Receipt Note sales_return   (bisa bertahap; dinilai per baris saat posting)
│         ├─ A. baris BELUM ditagih
│         │    ├─ kembali sebagian   → Invoice menagih qty kirim − retur
│         │    ├─ kembali seluruhnya → tidak ada yang ditagih
│         │    └─ minta ganti barang → PO Customer BARU, alur penjualan biasa
│         └─ B. baris SUDAH ditagih  → saldo menunggu keputusan
│              └─ Dokumen Keputusan  (bertahap, tidak menjurnal)
│                   ├─ Ditolak / Dibatalkan → saldo kembali
│                   ├─ GANTI UANG   → Nota Kredit, dibuat manual, satu per Invoice
│                   │                  ├─ Penerapan Kredit ke Invoice lain
│                   │                  └─ Pengembalian Dana Customer
│                   ├─ GANTI BARANG → Delivery Note return_redelivery (bisa bertahap)
│                   │                  └─ selesai; pengganti tidak bisa diretur
│                   └─ Tutup        → sisa yang belum dijalankan kembali ke saldo
└─ Invoice Penjualan
```

### 15.2 Keputusan

| # | Keputusan |
| --- | --- |
| SR33 | **Akun perantara di penjualan.** Delivery Note `sales_delivery` melawankan Persediaan dengan *Barang Terkirim Belum Ditagih*, bukan HPP. **HPP dibukukan oleh Invoice.** Cermin *Barang Diterima Belum Ditagih* di pembelian. |
| SR34 | **Barang Jadi Makloon tidak berubah:** tanpa jurnal stok apa pun, termasuk akun perantara, karena perantara hanya penampung HPP. HPP-nya tetap dari Penutupan HPP Makloon (P390, P403). Hanya barang ini yang tanpa jurnal; **P399 dan SR31 (semua barang jadi tanpa jurnal) batal.** |
| SR35 | **Sudah atau belum ditagih dinilai per baris saat Receipt Note diposting**, bukan saat Sales Return dibuat. Satu Receipt Note boleh memuat keduanya. Invoice Draft belum dianggap menagih. |
| SR36 | **Retur sebelum Invoice** mengembalikan nilai ke *Barang Terkirim Belum Ditagih* dan mengurangi qty yang ditagih (P291). Tidak ada Dokumen Keputusan. Bila customer minta ganti barang, dibuat **PO Customer baru**; PO lama tidak dibuka lagi. |
| SR37 | **Retur sesudah Invoice** menahan nilainya di akun *Retur* (penampung), sehingga HPP dan piutang tidak terpotong saat barang diterima. |
| SR38 | **Dokumen Keputusan** (*Keputusan Retur*, `KRT/YYYY/MM/NNNN`, satu seri, Penjualan › Retur) mengambil dari **satu Receipt Note** `sales_return`, sehingga otomatis satu Sales Return dan satu PO Customer. Baris: baris Receipt Note, hasil **Ganti Uang** atau **Ganti Barang**, dan qty di satuan dasar. **Tidak memposting apa pun.** |
| SR39 | **Qty yang diterima adalah saldo.** Boleh diputuskan bertahap: terima 100, putuskan 60 ganti uang, 40 menyusul. Keputusan yang hidup atas satu baris tidak pernah melebihi qty diterima; Dibatalkan dan Ditolak melepas semuanya, Ditutup hanya memegang yang sudah dijalankan. |
| SR40 | **Persetujuan ada di Dokumen Keputusan:** Draft → *Ajukan* → Diajukan → *Setujui* → Open → Ditutup (otomatis saat semua baris dijalankan, atau *Tutup* dengan alasan). *Batalkan* (Draft) dan *Tolak* (Diajukan) final dengan alasan. *Tutup* ditolak selama ada Nota Kredit atau Delivery Note Draft atas keputusan itu. Membatalkan keputusan Open yang belum dijalankan juga lewat *Tutup*. |
| SR41 | **Nota Kredit dibuat manual dan mereferensi satu keputusan Open.** Tidak ada yang terbuat otomatis. Barisnya adalah baris Ganti Uang yang ditagih satu Invoice, **qty terkunci dan diambil utuh**. Keputusan yang mengenai dua Invoice menghasilkan dua Nota Kredit. Nota Kredit tanpa keputusan tidak bisa dibuat. Harga, DPP dan PPN tetap bagian kumulatif baris Invoice (P112). |
| SR42 | **Ganti barang: Delivery Note `return_redelivery` langsung mereferensi keputusan.** Item harus sama; qty tidak melebihi sisa baris Ganti Barang; boleh dikirim bertahap; gudang dan lot dipilih di Delivery Note. **Pengajuan Pengiriman Kembali dihapus** (P406). Alamat kirim ada di keputusan, wajib bila ada baris Ganti Barang, dan dimulai dari alamat Sales Return. |
| SR43 | **Barang pengganti tidak punya alur retur**; setelah dikirim dianggap selesai (sementara). Sales Return tetap hanya membaca Delivery Note `sales_delivery`. |
| SR44 | **Beda nilai ke *Selisih Retur Penjualan*.** Pengganti keluar pada rata-rata saat dikirim, sedangkan akun Retur menahan nilai saat diterima. Selisihnya punya akun sendiri. |

### 15.3 Jurnal

Barang biasa. Contoh: harga pokok 600.000, harga jual 1.000.000, PPN 110.000; pengganti keluar pada 620.000.

| Langkah | Debit | Kredit |
| --- | --- | --- |
| Delivery Note penjualan | Barang Terkirim Belum Ditagih 600.000 | Persediaan 600.000 |
| Invoice | Piutang 1.110.000 | Penjualan 1.000.000 · PPN Keluaran 110.000 |
| | HPP 600.000 | Barang Terkirim Belum Ditagih 600.000 |
| Terima retur, belum ditagih | Persediaan 600.000 | Barang Terkirim Belum Ditagih 600.000 |
| Terima retur, sudah ditagih | Persediaan 600.000 | Retur 600.000 |
| Dokumen Keputusan | tidak ada | tidak ada |
| Nota Kredit (ganti uang) | Retur 600.000 | HPP 600.000 |
| | Retur Penjualan 1.000.000 · PPN Keluaran 110.000 | Piutang 1.110.000 (AR item *Retur*) |
| Pengembalian dana | Piutang 1.110.000 | Kas & Bank 1.110.000 |
| Delivery Note pengganti | Retur 600.000 · Selisih Retur 20.000 | Persediaan 620.000 |

- **Ganti uang** berakhir dengan semua akun kembali nol. **Ganti barang** berakhir dengan
  penjualan dan HPP asal tetap, akun Retur nol, dan stok berkurang.
- **Barang Jadi Makloon:** hanya baris Invoice dan Nota Kredit sisi penjualan
  (Piutang, Penjualan, Retur Penjualan, PPN) yang ada.
- Jurnal Uang Muka di Invoice tidak berubah (P117).

**Akun Account Mapping baru**, ditambahkan juga ke starter chart:

| Kunci | Nama | Sifat |
| --- | --- | --- |
| `goods_delivered_account` | Barang Terkirim Belum Ditagih | Aset, Control, per customer |
| `return_holding_account` | Penampung Retur Penjualan (di papan: *Retur*) | Kewajiban, Control, per customer |
| `sales_return_difference_account` | Selisih Retur Penjualan | Beban, tanpa partner |

### 15.4 Skema

| Tabel | Perubahan |
| --- | --- |
| `log_delivery_note_line` | `base_unbilled_amount`: nilai baris ini yang masih di Barang Terkirim Belum Ditagih. Diisi saat posting, dikurangi retur sebelum Invoice, dihabiskan Invoice. **0 untuk Delivery Note lama dan Barang Jadi Makloon.** |
| `log_receipt_note_line` | `is_invoiced`: ditagih atau belum saat diposting (null selain `sales_return`). `base_held_amount`: nilai baris ini yang masih di akun Retur. |
| `sal_return_decision` | `decision_no`, `decision_date`, `status`, `receipt_note_id` (lemah), `customer_order_id`, `customer_id`, `address_id`, `note`, `status_reason` |
| `sal_return_decision_line` | `receipt_note_line_id` (lemah), `outcome` (*Refund* / *Replacement*), `item_id`, `base_qty`, `settled_qty`; CHECK 0 ≤ settled ≤ qty; unik per baris Receipt Note dan hasil |
| `fin_ar_credit_note(_line)` | `return_decision_id`, `return_decision_line_id` (lemah); kolom Receipt Note P405 tetap |
| `sal_return_redelivery(_line)` | **dihapus** |

- **Dua kolom nilai itu adalah saldo berjalan**, jadi nilai yang dilepas selalu
  round(nilai × qty ÷ qty tersisa) dan pelepasan terakhir mengambil semuanya (aturan P114).
  Tidak ada sisa rupiah, dan Σ-nya harus sama dengan saldo akun di General Ledger.
- **Invoice hanya memindahkan yang ada di `base_unbilled_amount`.** Delivery Note lama yang
  sudah menulis HPP bernilai 0 di sana, sehingga HPP tidak dibukukan dua kali. Retur atas baris
  lama yang belum ditagih tetap Dr Persediaan / Cr HPP.

### 15.5 Efek

| Hal | Efek |
| --- | --- |
| Laba Rugi | HPP jatuh di periode Invoice, bersama penjualannya. Retur yang belum diputuskan tidak mengubah laba. |
| Neraca | Barang terkirim belum ditagih tetap aset. Saldo akun Retur = nilai retur yang belum selesai. |
| Tutup buku | Kedua akun perantara boleh bersaldo saat periode atau tahun ditutup, seperti Barang Diterima Belum Ditagih. |
| Penutupan HPP Makloon | Tidak berubah: qty terjual bersih = `sales_delivery` + `return_redelivery` − retur (SR30). |
| Uang muka | Retur sebelum Invoice dapat menyisakan Uang Muka di PO lama, dan PO baru tidak bisa memakainya. **Dibiarkan**; dikerjakan di lingkup lain (Update 3.0 tahap D). |
| Update 3.0 tahap F | Larangan Assembly atas *barang jadi P399* gugur; larangan atas Barang Jadi Makloon (M19) tetap. |
| Pembelian | Tidak disentuh; Credit Note Pembelian tetap terbit saat barang dikirim ke supplier (P393). |

### 15.6 Langkah build

Berurutan, masing-masing berhenti untuk review di Neon.

**Langkah 15 — Akun perantara (SR33–SR36).**
- Migrasi `base_unbilled_amount`; tiga akun baru di Account Mapping dan starter chart.
- `delivery-note.ts`: `sales_delivery` Dr Barang Terkirim Belum Ditagih (customer) / Cr Persediaan.
- `ar-invoice.ts`: baris Dr HPP (Kategori Item, lalu Account Mapping) / Cr Barang Terkirim Belum Ditagih di jurnal yang sama, dalam rupiah juga untuk Invoice valas; pratinjau ikut (P103).
- `receipt-note.ts`: `is_invoiced` per baris; baris belum ditagih Cr Barang Terkirim Belum Ditagih. Baris sudah ditagih masih Cr HPP sampai langkah 17.
- `db:reconcile`: Σ `base_unbilled_amount` = GL per customer; cek jurnal Delivery Note dan retur disesuaikan.
- *Selesai bila:* kirim, retur sebagian, tagih menghasilkan perantara nol dan HPP = yang ditagih; Makloon tanpa jurnal; Delivery Note lama tidak menjurnal HPP dua kali.

**Langkah 16 — Dokumen Keputusan (SR38–SR40).**
- Migrasi dua tabel, enum status dan hasil, izin `SALES_RETURN_DECISION_VIEW / _CREATE / _EDIT / _SUBMIT / _APPROVE / _CANCEL / _CLOSE` untuk pemegang `SALES_RETURN_*` yang sepadan, tipe dokumen di akhir seed.
- Modul `return-decision.ts`, register dan form (header → tab Barang → Riwayat). Dialog baris menampilkan Diterima · Sudah Diputuskan · Sisa. Hanya baris yang sudah ditagih yang ditawarkan.
- Ubin register: *Retur Menunggu Keputusan*, menggantikan *Retur Diterima, Belum Dikredit* (P405).
- *Selesai bila:* 100 diterima bisa diputuskan 60 lalu 40, dan ditolak pada yang ke-101.

**Langkah 17 — Hilir memakai keputusan (SR37, SR41, SR42, SR44).** Satu langkah, karena akun Retur harus punya pelepasnya sejak pertama diisi.
- `receipt-note.ts`: baris sudah ditagih Cr akun Retur; isi `base_held_amount`.
- `ar-credit-note.ts`: sumber = keputusan Open, lalu Invoice; qty hanya baca; tambah Dr Retur / Cr HPP; tulis `settled_qty`. Ubin *Keputusan Ganti Uang, Belum Dibuat Nota Kredit*.
- `delivery-note.ts`: sumber `return_redelivery` menjadi keputusan; Dr Retur ± Selisih Retur / Cr Persediaan. Ubin *Keputusan Ganti Barang, Belum Dikirim*.
- `db:reconcile`: Σ `base_held_amount` = GL per customer; `settled_qty` = Nota Kredit dan Delivery Note diposting; keputusan hidup ≤ qty diterima.
- *Selesai bila:* kedua contoh §15.3 cocok sampai rupiah, termasuk kirim pengganti bertahap.

**Langkah 18 — Hapus Pengajuan Pengiriman Kembali.**
- Hapus menu, modul, action, izin, tipe dokumen, tabel, test dan cek `sal_return_redelivery`. Migrasi **menolak** bila masih ada dokumennya.
- *Selesai bila:* `npm test`, lint, build dan `db:reconcile` hijau tanpa sisa rujukan.

**Setiap langkah juga:** `DBML/erp.dbml.md` dan `npm run db:map` bila ada migrasi, `Claude-ERP.md` §12, centang di sini, `Script Penjelasan/Sales Return/`, migrasi dan seed Neon setelah push.

### 15.7 Dicek sebelum dibangun

- **Data lama (langkah 17, 18).** Hitung dulu di lokal dan Neon: Receipt Note retur sesudah Invoice yang belum dikredit, Nota Kredit Draft, dan Pengajuan Pengiriman Kembali. Retur lama sudah membalik HPP, jadi nilainya di akun Retur 0 dan Nota Kreditnya tidak membalik HPP lagi. Bila ada Pengajuan, minta keputusan user: reset data atau diselesaikan dulu.
- **QR5** (konsultan pajak, pengganti tanpa faktur baru) tetap terbuka dan tidak menahan build. **QR6** gugur karena Pengajuan dihapus.
