# Update 3.0 — Rencana

> Status: **disetujui user 17/12/2026** (P401); **tahap D dibangun 29/12/2026** (P431), lainnya belum. Hanya tahap B
> yang masih perlu dibahas ulang sebelum dibangun.
> Asal: kartu-kartu papan user 17/12/2026 dan jawaban user atas daftar kartu.
> Rencana ini mengumpulkan enam perubahan dalam satu urutan bangun. Tiap tahap
> mendapat nomor P sendiri saat dibangun, dan dicentang di §9.

| # | Kartu | Tahap |
|---|---|---|
| 1 | Master: Limit Desimal di Satuan | A |
| 2 | Finance: Invoice ada kurs sendiri | B — **paling akhir, dibahas ulang dulu** |
| 3 | Finance: Penerimaan / Pengeluaran dollar pakai rupiah | C |
| 4 | Finance: Refund UM & Credit | D |
| 5 | Sales: Pengajuan Barang Customer | E |
| 6 | Logistik: Assembly / Disassembly | F |
| — | Finance: UM beda kena PPN dari PO | **Ditunda** (user) |
| — | TAX: UM Pembelian Include error | **Ditunda** (user) |
| — | TAX: PPh pembelian menambah / memotong | Sudah berjalan sebagai memotong (P128); tidak ada di rencana ini |

---

## 1. Urutan bangun dan alasannya

1. **A — Desimal per satuan** dulu. Aturan ini menyentuh setiap qty yang diketik.
   Kalau dibangun di awal, dokumen baru di tahap E dan F langsung memakainya,
   tidak perlu dibongkar lagi.
2. **C — Pelunasan lintas currency.** Mesin kurs per baris dipakai lagi oleh D.
3. **D — Refund** sebagai tujuan Kas & Bank, memakai C untuk refund valas dari
   bank rupiah.
4. **E — Pengajuan Barang Customer** dan purpose Receipt Note-nya.
5. **F — Assembly / Disassembly.**
6. **B — Kurs Invoice** **paling akhir** (user 17/12/2026). Sebelum dikerjakan,
   rancangannya dicek silang dan dibahas ulang dengan user, termasuk deviation
   check di §3.3. C dan D tetap jalan tanpa B: selisih kurs dihitung terhadap
   nilai dasar Invoice seperti sekarang (kurs order).

E dan F tidak bergantung pada C dan D, jadi bisa dikerjakan di sesi terpisah
bila perlu.

---

## 2. Tahap A — Desimal per Satuan

### 2.1 Masalah sekarang

Semua satuan boleh diketik sampai 4 desimal (P359), dan stok PCS bisa jadi
pecahan, misalnya 57,324 PCS (`Purchase-UOM-Plan.md`, desimal per satuan
ditunda). Padahal PCS, BOX dan KRT seharusnya bilangan bulat, sedangkan KG dan
L memang butuh desimal.

### 2.2 Rancangan

- **Master Satuan** (`ref_uom`) mendapat kolom **`qty_decimals`**: bilangan
  bulat 0–4, wajib, default 4 supaya data lama tidak rusak. Kolom ini tampil di
  form Satuan sebagai *Desimal Qty*.
- **Seed** mengisi satuan awal (P62) hanya bila nilainya masih default:
  **satuan unit / pieces → 0** (PCS, UNIT, SET, PAK, BOX, LSN, KRT, BTL);
  **satuan berat dan isi → 4** (GR, KG, ML, L) (user 17/12/2026).
- **Satu aturan client-safe**, misalnya `qtyProblem(value, uom)` di modul
  kuantitas yang sudah ada. Form dan Server Action memakai aturan yang sama:
  qty yang diketik dalam satuan X ditolak bila desimalnya lebih dari
  `X.qty_decimals`. Bunyi pesannya: *"PCS tidak boleh berdesimal"* atau
  *"KG maksimal 2 desimal"*.
- **Input** (`MoneyInput` versi qty) membatasi ketikan sesuai satuannya,
  seperti `PercentInput` membatasi maksimal 100.
- **Tampilan:** `formatQty` tetap tanpa nol di belakang (P359), jadi tidak ada
  perubahan.

### 2.3 Qty hasil hitungan

P359 tetap berlaku: qty hasil hitungan boleh 6 desimal. **Pembulatan memakai
round normal (half up): angka 5 ke atas dibulatkan naik, di bawah 5 turun**
(user 17/12/2026). Ada dua tempat qty hitungan bertemu satuan yang lebih ketat:

| Kasus | Aturan |
|---|---|
| Qty komersial yang diketik (mis. 0,5 BOX) dikonversi ke satuan dasar | Qty dasar dibulatkan half up ke desimal satuan dasar. 0,5 BOX × 12 = 6 PCS; 0,3 BOX × 12 = 3,6 → **4 PCS**. Qty komersial tetap seperti diketik (P320), dan form menampilkan `= 4 PCS` supaya user melihat hasil pembulatannya |
| Hasil timbangan (P321) | Dibulatkan **half up** ke desimal satuan dasar, bukan lagi ke bawah di 4 desimal (**mengubah P321**). Bonus dibulatkan dengan cara yang sama |
| Lot yang mengambil sisa baris (P338, P359) | Tetap boleh lebih dari desimal satuan, karena angkanya warisan dari baris |
| Produksi, qty per No. Stok (P377) | Aturan sama untuk qty yang diketik (ambil sebagian, output grading, Packing) |

Qty dasar yang hasil pembulatannya 0 (mis. 0,01 BOX → 0 PCS) ditolak, karena
baris itu tidak membawa barang apa pun.

### 2.4 Mengubah desimal sebuah satuan

- **Menaikkan** desimal selalu boleh.
- **Menurunkan** desimal ditolak bila ada saldo stok atau baris dokumen Draft
  dalam satuan itu yang melanggar batas baru. Pesannya menyebut contohnya.
  Dokumen yang sudah diposting tidak dibaca ulang.

### 2.5 Semua titik qty yang terkena

Penjualan: PO Customer, Sales Order, Delivery Order, Sales Return, Pengajuan
Barang Customer (E). Pembelian: Purchase Request, Purchase Order, Purchase
Return. Persediaan: Receipt Note (baris, timbangan, lot), Delivery Note (lot),
Stock Issue, Stock Receipt (Penerimaan Lain-lain), Transfer Kirim / Terima,
Stock Adjustment (Qty Baru), QC Inspection, Assembly (F). Finance: Credit Note
Penjualan / Pembelian (qty baris). Makloon: Penerimaan Barang Jadi, Pemakaian
Bahan. Produksi: No. Grading, Assign, Cabut, Mixing, Job Order, Packing, Push /
BSTB dan Production Issue (ambil sebagian). Invoice tidak terkena karena qty-nya
diwarisi.

Satu tes menyusuri semua action yang menerima qty, supaya tidak ada yang
terlewat. Polanya seperti `tests/design-system.test.ts`.

### 2.6 Skema

`ref_uom.qty_decimals SmallInt NOT NULL DEFAULT 4 CHECK (0..4)`, plus salinannya
di `connect_ref_uom` (P343) supaya Produksi bisa membacanya.

---

## 3. Tahap B — Invoice dengan kurs sendiri

> **Dikerjakan paling akhir.** Isi bagian ini adalah analisa awal. Sebelum
> dibangun, rancangannya dicek silang dan dibahas ulang dengan user (user
> 17/12/2026). Deviation check di §3.3 belum dijawab.

### 3.1 Yang diminta

Invoice mengisi kursnya sendiri, sehingga Uang Muka yang dipakai menghasilkan
selisih kurs terhadap kurs Invoice.

### 3.2 Keadaan sekarang

- **Invoice Penjualan** mewarisi nilai dasar baris PO Customer, tanpa kurs
  sendiri (MC8, OD-1 dijawab A: ikuti konsep).
- **Invoice Pembelian** mewarisi nilai dasar Receipt Note untuk DPP, supaya
  Barang Diterima Belum Ditagih tutup tepat (MC7). PPN, PPh dan selisih tagihan
  memakai kurs PO.
- Selisih kurs Uang Muka **sudah ada**: Uang Muka dilepas pada kurs bawaannya
  (kurs penerimaan), sedangkan item Invoice pada kursnya sendiri (P273). Yang
  berubah adalah kurs mana yang menjadi "kurs Invoice".

### 3.3 ⚠️ Deviation check — `accounting/multi-currency` §3.2

> *"A document that draws in amounts from an upstream document takes the
> upstream base values unchanged."*
> *"Invoice: Originates for its own new amounts; inherits for matched amounts."*

**Deviasinya:** untuk penjualan, OD-1 membaca PO Customer sebagai dokumen hulu,
sehingga Invoice mewarisi kurs order. Invoice dengan kurs sendiri tidak lagi
mewarisi kurs itu.

**Pembelaan untuk aturan yang ada:** kurs mengikuti komitmen. Piutang dan
pendapatan tidak bergerak hanya karena tanggal tagih bergeser, dan penjualan
mencerminkan pembelian.

**Mengapa permintaan ini masuk akal:** PO Customer adalah komitmen, bukan
saldo yang dibukukan. Delivery Note tidak membawa nilai jual. Jadi tidak ada
*nilai dasar yang sudah dibukukan* yang bisa diwarisi Invoice Penjualan.
Pendapatan dan Piutang lahir pertama kali di Invoice, dan itu persis kategori
*"amounts the invoice originates"*. SAP, D365, NetSuite dan Odoo semuanya
mentranslasikan invoice penjualan pada kurs tanggal invoice. Untuk pembelian,
GR/IR memang sudah dibukukan dari Receipt Note, sehingga pewarisan DPP tetap
benar.

**Pilihan untuk user (U-B1):**

- **A** — ikuti konsep apa adanya: Invoice tetap mewarisi kurs order.
- **B** (usulan) — perbaiki konsep untuk semua proyek: *yang diwarisi hanya
  nilai dasar yang sudah dibukukan; komitmen (order) hanya mengusulkan kurs*.
  Hasilnya: Invoice Penjualan berkurs sendiri untuk seluruh barisnya, dan
  Invoice Pembelian berkurs sendiri hanya untuk yang ia lahirkan (PPN, PPh,
  selisih tagihan), DPP tetap mewarisi Receipt Note.
- **C** — buat konsep kedua (opsi), dan proyek ini memakai opsi kurs Invoice.
- **D** — pengecualian lokal untuk proyek ini saja.

### 3.4 Rancangan (bila B atau D)

- `fin_ar_invoice.exchange_rate` dan `fin_ap_invoice.exchange_rate`,
  `Decimal(18,6)`, default 1. Rupiah selalu 1 dan terkunci.
- **Usulan kurs** di form: kurs Transaksi terakhir dari master Kurs pada atau
  sebelum Tanggal Invoice; bila tidak ada, kurs order. User bisa mengubahnya.
  Ini mengikuti cara PO Customer memakai master Kurs (OD-2).
- **Invoice Penjualan:** `base_` setiap baris = baris × kurs Invoice (gross,
  diskon, DPP, PPN). Piutang, Penjualan dan PPN Keluaran pakai kurs itu. Tidak
  ada selisih kurs di Invoice sendiri, kecuali Uang Muka yang dipakai.
- **Invoice Pembelian:** DPP tetap dasar Receipt Note. PPN Masukan, Hutang PPh
  dan selisih tagihan pada kurs Invoice. Hutang Usaha = DPP dasar + PPN dasar +
  selisih − PPh.
- **Uang Muka dipakai:** dilepas pada kurs bawaannya, item Invoice turun pada
  kurs Invoice, dan bedanya ke Selisih Kurs per deduction (`fx_difference`
  sudah ada).
- **PPN valas:** tetap satu kurs per dokumen (MC16), yaitu kurs Invoice.
- **Data lama:** Invoice yang sudah diposting tidak berubah. Kolom baru diisi
  kurs order lama, dan untuk rupiah diisi 1.
- `db:reconcile`: `base_` baris = round(angka × kurs Invoice) untuk Invoice
  Penjualan dalam valas.

---

## 4. Tahap C — Pelunasan tagihan valas dari Kas & Bank rupiah

### 4.1 Yang diminta

Tagihan valas boleh dilunasi dari Kas & Bank rupiah. Setiap baris mengecek
currency tagihannya. Bila tagihan valas dan bank rupiah, baris meminta **Kurs
Transaksi**, dan uang yang keluar atau masuk di bank = Dilunasi × kurs.

### 4.2 Kesesuaian dengan konsep

Kasus ini **sudah ada di konsep** (§5.2): *"Foreign document, base-currency
account — movement rate entered, the actual bank rate."* Jalurnya juga sudah
ada di kode (`CROSS_TO_BASE = false` di `currency.ts`), hanya dimatikan oleh
keputusan user sendiri (MC14, OD-5). Jadi **tidak perlu deviation check KB**.
Yang dibalik hanya MC14 dan OD-5 di §12.

### 4.3 Rancangan

- **Kombinasi yang dibolehkan:**

  | Bank | Tagihan | Kurs per baris |
  |---|---|---|
  | IDR | IDR | 1, terkunci |
  | IDR | USD | **wajib diketik** (kurs bank sebenarnya; tidak boleh diusulkan dari master Kurs, §5.2) |
  | USD | USD | 1 terkunci; header *Kurs Terima* tetap seperti P273 |
  | USD | IDR | ditolak (di luar lingkup) |
  | USD | EUR | ditolak (kurs silang di luar lingkup) |

- **Satu transaksi bank rupiah boleh berisi tagihan IDR dan USD sekaligus**,
  karena kurs ada di baris. *(Usulan; U-C1.)*
- **Kolom baru di `fin_cash_bank_tx_line`:**
  - `movement_rate` `Decimal(18,6)` (1 bila satu currency);
  - `bank_amount`, yaitu uang di bank dalam currency bank =
    round((Dilunasi − PPh) × kurs). Biaya bank tetap di header.
- **Nilai dasar:** `transaction_base` = round(foreign × movement_rate).
  - **Uang Muka:** membuat nilai dasar (tanpa selisih kurs, MC9).
  - **Invoice:** dilepas pada kurs bawaannya; selisihnya ke Selisih Kurs **per
    baris**, sesuai konsep §5.6. Jurnal tetap satu baris Selisih Kurs bersih.
- **PPh dan PPN Uang Muka** dalam valas memakai kurs baris itu (MC16 untuk
  pembayaran, seperti P273).
- **Pilih Tagihan:** bank rupiah menampilkan tagihan semua currency dengan
  lencana currency; bank valas hanya currency-nya sendiri.
- **Form:** kolom *Kurs* hanya muncul pada baris yang currency-nya berbeda dari
  bank, dan di bawah Dilunasi tampil *= Rp …*. Kotak total dan *Dampak
  Transaksi* dalam currency bank.
- Selisih kurs di sini dihitung terhadap nilai dasar Invoice seperti sekarang
  (kurs order). Bila tahap B nanti dibangun, nilai dasar itu menjadi kurs
  Invoice, dan mesin di tahap ini tidak berubah.
- `db:reconcile`: `bank_amount` = round((settled − pph) × rate), dan Σ
  `bank_amount` + biaya = gerakan Kas & Bank.

---

## 5. Tahap D — Refund sebagai tujuan Kas & Bank

### 5.1 Yang diminta

Refund menjadi tujuan sendiri di Pengeluaran dan Penerimaan. Isinya menarik
**item Uang Muka dan item Retur (Credit Note) yang masih bersaldo** di
`fin_ar_item` / `fin_ap_item`.

### 5.2 Keadaan sekarang

- `customer_refund` (*Pengembalian Dana Customer*) hanya membayar kredit Credit
  Note Penjualan (P295).
- Refund Uang Muka belum ada (C3, §10.2 aturan 9, ditunda di P397 agar menjadi
  satu proses untuk semua uang muka).
- Refund dari supplier belum ada (Purchase Return langkah 6, PD4).

### 5.3 Rancangan

| Tujuan | Arah | Partner | Menarik |
|---|---|---|---|
| `customer_refund` *Pengembalian Dana Customer* (diperluas) | Pengeluaran | Customer | `fin_ar_item` bertipe **Uang Muka** (Uang Muka Penjualan, Proforma, Uang Muka Perizinan) dan **Retur**, dengan saldo > 0 |
| `supplier_refund` *Pengembalian Dana dari Supplier* (baru) | Penerimaan | Supplier | `fin_ap_item` bertipe **Uang Muka** dan **Retur**, dengan saldo > 0 |

- **Pilih Tagihan** membaca item, bukan dokumen. Baris tetap menyebut dokumen
  sumbernya, sesuai pola *satu dokumen, satu item* (P214): nomor Uang Muka atau
  Credit Note, lencana jenis, dan sisa.
- **Refund boleh sebagian.** Tidak boleh melebihi sisa item, dan draft refund
  menahan jumlahnya terhadap Penerapan Kredit (aturan yang sudah ada di P332).
- **Bisa dari bank valas atau rupiah**, memakai tahap C. Sampai tahap C dibangun,
  refund hanya dari bank dengan currency yang sama (P431).

### 5.4 Jurnal per jenis item

**Retur (tetap seperti P295):** Dr Piutang Usaha / Cr Kas & Bank. Tanpa pajak,
karena PPN sudah dibalik oleh Credit Note. Untuk sisi supplier: Dr Kas & Bank /
Cr Hutang Usaha.

**Uang Muka (baru).** Saldo item Uang Muka adalah **DPP** yang belum dipakai
(P73, P116). Uang yang dulu diterima mencakup DPP + PPN − PPh. Usulan
(U-D1), memakai pembagian posisional yang sama dengan pelunasan (§7.5):

- **Customer:** Dr Uang Muka Penjualan (DPP) · Dr PPN Keluaran (PPN bagian itu)
  / Cr Kas & Bank (DPP + PPN − PPh) · Cr PPh Dibayar Dimuka (PPh bagian itu).
- **Supplier (cermin):** Dr Kas & Bank · Dr Hutang PPh / Cr Uang Muka Pembelian
  · Cr PPN Masukan.
- Input baris = **Dikembalikan**, yaitu bagian Uang Muka dalam angka bruto
  (DPP + PPN), seperti Dilunasi (P302). PPh dan uang yang keluar dihitung.
- **Item Uang Muka** turun dengan event baru **`Refunded`** (*Dikembalikan*);
  `paid_amount` dokumen tidak berubah.
- **Refund hanya mengembalikan saldo yang ada dan tidak menyentuh lifecycle**
  (user 17/12/2026): status tagihan Uang Muka tidak berubah, refund penuh pun
  tidak menutupnya. Menutup tagihan tetap tugas pemiliknya lewat *Tutup*
  (P84, P361).

**Pajak:** Faktur Pajak Uang Muka perlu pembatalan atau pengganti, dan bukti
potong customer perlu dibetulkan. Dua-duanya menunggu modul Pajak dibuka
(MC19). Sementara ini dicatat sebagai *Belum ditindaklanjuti*, seperti QR2.
**Perlu dicek ke konsultan pajak** (U-D3).

### 5.5 Skema

- Enum `ArEvent` mendapat nilai `Refunded`.
- Tujuan `supplier_refund` di `cash-bank-purposes.ts`.
- Tidak ada tabel baru: baris memakai `fin_cash_bank_tx_line(_wht)` yang sudah
  ada.

`db:reconcile`: saldo item = entrinya (cek yang sudah ada), refund posted = Σ
event `Refunded` + Pembayaran Retur, dan akun Uang Muka tetap sama dengan item
per partner.

---

## 6. Tahap E — Pengajuan Barang Customer

### 6.1 Yang diminta

User sales membuat pengajuan barang yang akan dikirim **oleh customer kepada
perusahaan**. Receipt Note lalu menerima barang itu. Tidak ada harga, dan
nilainya selalu 0.

### 6.2 Rancangan

- **Dokumen Penjualan baru: Pengajuan Barang Customer** (`sal_customer_goods`
  dan `_line`, prefiks `PBC/YYYY/MM/NNNN`, menu Penjualan › *Pengajuan Barang
  Customer*).
  - Header: customer, Tanggal, Perkiraan Tanggal Kirim, No. Referensi Customer,
    Gudang Tujuan (opsional), Catatan.
  - Baris: Item (Barang, Kelola Stok), qty dalam satuan dasar (P108), Catatan.
    Tanpa harga, PPN atau PPh.
  - Siklus usulan: Draft → *Terbitkan* → **Open** → *Tutup* (dengan alasan) →
    Ditutup, dan otomatis Ditutup saat diterima penuh; *Batalkan* hanya untuk
    Draft. Tanpa persetujuan, seperti Delivery Order. *(U-E1: atau dengan
    Ajukan → Setujui seperti Sales Return.)*
  - **Tidak memposting apa pun.**
- **Receipt Note purpose baru `customer_goods`** (*Penerimaan Barang Customer*),
  masuk katalog purpose P373 dan memakai form yang sama:
  - sumbernya satu Pengajuan berstatus Open, barisnya dipilih di dialog;
  - **No. Stok baru** saat diterima (W10, RP10), lokasi dan status dipilih;
  - **nilai 0 dan tanpa jurnal**, seperti bonus pembelian (P321);
  - menulis `received_qty` di baris Pengajuan.

### 6.3 Kepemilikan barang (diputuskan user 17/12/2026)

Barang dari customer **masuk stok biasa, tanpa tanda khusus** di Item atau di
stok. Pemisahan milik customer dan milik perusahaan dilakukan lewat **SKU**:
barang customer dibuat sebagai Item tersendiri.

Akibatnya:

- Pool nilai item customer selalu 0 dan tidak tercampur dengan barang yang
  dibeli, **selama SKU-nya memang dipisah**. Bila Item yang sama dipakai untuk
  barang beli dan barang customer, penerimaan bernilai 0 akan menurunkan
  rata-ratanya, seperti bonus pembelian (P321). Ini disiplin master data, bukan
  dijaga sistem.
- Purpose `customer_goods` menerima Item apa saja yang ber-Kelola Stok.
- Keluarnya barang (dipakai di Pemakaian Bahan Makloon dengan nilai 0, atau
  dikembalikan ke customer lewat Delivery Note purpose baru) adalah **langkah
  lanjutan** di luar Update 3.0.

---

## 7. Tahap F — Assembly / Disassembly

### 7.1 Yang diminta

Operasi gudang yang mengubah satu barang menjadi dua atau lebih
(**Disassembly**), atau beberapa barang menjadi satu (**Assembly**).

### 7.2 Rancangan

- **Satu dokumen dengan dua purpose**, mengikuti pola standalone per purpose
  (P106): `log_assembly` dan `_input` / `_output`, menu Persediaan › Operasi
  Gudang › *Assembly / Disassembly*.
  - Prefiks: `ASB/…` untuk Assembly dan `DSB/…` untuk Disassembly.
  - Purpose terkunci setelah disimpan, karena seri nomornya berbeda.
- **Header:** satu Gudang milik user (P301), bukan Gudang Transit; Tanggal;
  Catatan (wajib).
- **Input:** dipilih dari stok Tersedia dengan *Pilih Stok* (lot · lokasi ·
  qty). Assembly berisi banyak input; Disassembly satu input.
- **Output:** item, qty, **No. Stok baru** (W10), kadaluarsa, lokasi.
  Assembly satu output; Disassembly banyak output.
- **Siklus:** Draft → *Posting* → Diposting; *Batalkan* hanya untuk Draft.
  Tanpa persetujuan.

### 7.3 Nilai

- Input dilepas pada moving average (P114).
- **Assembly:** output menerima seluruh nilai input.
- **Disassembly:** nilai input dibagi ke output. Usulannya pakai **porsi biaya
  % per output** yang diketik, dengan default dibagi menurut qty bila semua
  output satu satuan dasar. Total porsi harus 100 %; sisa pembulatan diserap
  baris terbesar. *(U-F1: atau selalu menurut qty, atau dari harga master.)*
- **Jurnal** hanya bila akun Persediaan Kategori Item input dan output berbeda:
  Dr / Cr bersih per akun, seperti produksi (`executionJournalLines`). Bila
  akunnya sama, tidak ada jurnal. Preview lewat dry run (P103).

### 7.4 Batasan

- Barang Jadi Makloon **ditolak** sebagai input, karena hanya boleh keluar
  lewat penjualan (M19). Barang jadi lain boleh: P399 dibatalkan P413.
- Jasa dan barang tanpa Kelola Stok tidak bisa jadi input maupun output.
- **Tidak ada BoM** di fase ini: baris diketik. Resep tersimpan menjadi U-F2,
  untuk nanti.
- `db:reconcile`: nilai input = nilai output, dan tidak ada stok yang lahir
  tanpa input.

---

## 8. Pertanyaan untuk user

**Sudah dijawab (user 17/12/2026):**

| # | Keputusan |
|---|---|
| — | Pembulatan qty memakai round normal (half up), §2.3 |
| — | Kurs Invoice (tahap B) dikerjakan paling akhir dan dibahas ulang dulu, §3 |
| U-E2 | Barang customer masuk stok biasa; dipisah lewat SKU, §6.3 |
| U-A1 | Satuan unit / pieces 0 desimal; satuan berat dan isi (GR, KG, ML, L) 4 |
| U-A2 | Menurunkan desimal ditolak bila ada saldo stok atau Draft yang melanggar, §2.4 |
| U-C1 | Satu transaksi bank rupiah boleh berisi tagihan IDR dan USD sekaligus |
| U-D1 | Refund Uang Muka membalik PPN dan PPh seperti §5.4 (tetap dicek ke konsultan pajak sebelum dipakai) |
| U-D2 | Refund hanya mengembalikan saldo yang ada dan tidak menyentuh lifecycle tagihan |
| U-D3 | Faktur Pajak Uang Muka dan bukti potong ditindaklanjuti saat modul Pajak dibuka |
| U-E1 | Pengajuan Barang Customer tanpa persetujuan (Terbitkan) |
| U-F1 | Nilai Disassembly dibagi menurut porsi % yang diketik, default menurut qty |
| U-F2 | BoM / resep Assembly di luar Update 3.0 |

**Masih terbuka:**

| # | Pertanyaan | Kapan |
|---|---|---|
| U-B1 | **Deviation check** kurs Invoice (§3.3): A / B / C / D | Langkah B0, sebelum tahap B dibangun |

---

## 9. Langkah bangun

| Langkah | Isi | Status |
|---|---|---|
| A1 | `ref_uom.qty_decimals` dan salinannya, form Satuan, seed, aturan `qtyProblem` | — |
| A2 | Terapkan aturan itu ke semua input qty di §2.5, plus tes yang menyusuri semua action | — |
| A3 | Timbangan dan konversi satuan dibulatkan half up ke desimal satuan dasar | — |
| C1 | `movement_rate` dan `bank_amount` di baris, `maySettle` dibuka untuk bank rupiah, Pilih Tagihan semua currency | — |
| C2 | Selisih kurs per baris, form, Dampak Transaksi, reconcile, tes alur | — |
| D1 | `customer_refund` menarik item Uang Muka dan Retur, event `Refunded`, jurnal Uang Muka | ✓ P431 |
| D2 | `supplier_refund` (Penerimaan), cermin D1 | ✓ P431 |
| E1 | Pengajuan Barang Customer | — |
| E2 | Receipt Note purpose `customer_goods` | — |
| F1 | Assembly / Disassembly: dokumen, posting, reconcile | — |
| B0 | Cek silang dan bahas ulang rancangan kurs Invoice dengan user, jawab U-B1 | — |
| B1 | `exchange_rate` di kedua Invoice, usulan kurs, posting, reconcile | — |

Setiap langkah: migrasi bersama DBML, `npm run build`, `lint`, `test`,
`db:reconcile`, dicek di browser, lalu dicatat sebagai P-nya sendiri di
`Claude-ERP.md`.
