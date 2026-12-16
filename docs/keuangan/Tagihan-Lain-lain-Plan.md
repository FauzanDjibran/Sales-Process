# Tagihan Lain-lain Penjualan & Pembelian — Plan

> Status: **disetujui user 16/12/2026** (semua rekomendasi Q1–Q9; PPN dan PPh di
> header seperti Perizinan). **Dibangun 16/12/2026 (P396)**, rupiah saja dulu.
> Permintaan user 16/12/2026: di Finance › Invoice ada **Tagihan Lain-lain
> Penjualan** dan **Tagihan Lain-lain Pembelian**, untuk ongkir, tagihan
> tambahan dan sejenisnya, dengan **master jenis** (nama, untuk penjualan atau
> pembelian, dan akun CoA lawannya).
> Menggantikan draf `penjualan/Tagihan-Lain-Plan.md` (14/12/2026, sisi penjualan
> saja); isinya dilebur ke sini, dan draf itu boleh dihapus.

---

## 1. Kenapa perlu

- **Invoice Penjualan hanya menagih baris Delivery Note** (P97), dan PO
  Customer hanya Barang (P49). Kesepakatan user 14/12/2026: PO Customer dan
  Invoice Penjualan **murni barang**. Ongkir, biaya dokumen ekspor, handling,
  asuransi dan biaya tambahan lain tidak punya tempat.
- **Invoice Pembelian hanya menagih baris Receipt Note dengan harga PO**
  (B29a: tidak ada invoice tanpa receipt). Tagihan kurir, ekspedisi, EMKL, sewa,
  listrik dan biaya yang tidak lewat PO tidak bisa dicatat sebagai hutang.
- Pengeluaran Lain-lain (bayar langsung tanpa tagihan, C3) belum ada, dan itu
  memang hal lain: **tagihan** membuat piutang / hutang yang dibayar nanti;
  pembayaran langsung tidak.

**Sifatnya (user 16/12/2026):** benar-benar **tagihan terpisah**, langsung
menjadi **pendapatan atau biaya**. Tidak ada kaitan dengan alur penjualan dan
pembelian: tidak merujuk PO Customer, Purchase Order, Receipt Note atau Invoice,
dan **tidak mengubah nilai barang atau persediaan apa pun**. Ini bukan
pengecualian dari B29a ("tidak ada invoice tanpa receipt"); B29a mengatur
Invoice Pembelian atas barang / jasa yang dipesan, dan tetap berlaku utuh.
Tagihan Lain-lain adalah kasus lain.

## 2. Pembanding ERP mainstream

| ERP | Master "jenis biaya" | Dokumen | Ke mana akunnya |
| --- | --- | --- | --- |
| **Dynamics 365 F&O** | **Charges codes** (Misc. charges): kode, nama, *untuk customer atau vendor*, debit / kredit ke akun buku besar | **Free Text Invoice** (penjualan tanpa item, baris → akun pendapatan); vendor: **Invoice journal / non-PO invoice**. Charge juga bisa ditempel di SO / PO / invoice | Dari charge code |
| **Business Central** | Baris tipe *G/L Account*; **Item Charge** untuk biaya yang dibebankan ke barang (landed cost) | Sales / Purchase Invoice tanpa order, baris G/L Account atau Item Charge | G/L langsung, atau Item Charge → nilai persediaan barang yang ditunjuk |
| **SAP S/4HANA** | *Condition type* ongkir (pricing); G/L account | Penjualan: *Debit Memo Request* → billing tanpa delivery, atau **FB70**. Pembelian: **FB60** (vendor invoice tanpa PO); *planned / unplanned delivery cost* di MIRO | G/L per baris; delivery cost bisa ke persediaan |
| **NetSuite** | Item tipe **Other Charge** (dijual dan / atau dibeli, dengan akun pendapatan dan akun beban) | Invoice / Vendor Bill berdiri sendiri; Vendor Bill juga punya *Expenses* tab langsung ke akun | Dari item, atau akun di baris expense |
| **Odoo** | Produk tipe *Service* / *Consumable* dengan akun pendapatan & beban per produk atau kategori | Customer Invoice / Vendor Bill manual tanpa SO / PO; *Landed Cost* terpisah | Dari produk, bisa ditimpa per baris |
| **ERPNext** | Item non-stok dengan *Income / Expense Account*; *Sales/Purchase Taxes and Charges* | Sales / Purchase Invoice tanpa order; **Landed Cost Voucher** | Dari item; LCV menambah nilai stok |
| **Accurate / Jurnal.id** | Barang & Jasa tipe **Non Persediaan / Jasa** dengan akun; field *Biaya Lain* / *Ongkos Kirim* di faktur | Faktur Penjualan / Pembelian dengan item jasa, atau *Biaya Lain-lain* | Dari item, atau akun yang dipilih |

**Pola yang sama di semua:**

1. **Satu master jenis**, yang berdiri di samping master barang, punya
   **sisi** (jual / beli / keduanya) dan **akun lawan**. Ini yang paling dekat
   dengan permintaan user adalah **Charges codes D365** dan **Other Charge
   NetSuite**.
2. **Dokumen tagihan lepas**, tanpa order dan tanpa pengiriman / penerimaan,
   barisnya jenis biaya → akun. Piutang / hutangnya biasa, dibayar lewat
   penerimaan / pembayaran yang sama dengan invoice barang.
3. **Pajak tetap per transaksi**, bukan dari master: PPN dan PPh dihitung oleh
   mesin pajak yang sama.
4. **Biaya pembelian yang menjadi harga pokok barang** adalah fitur lain,
   *landed cost* (BC Item Charge, Odoo Landed Cost, ERPNext LCV, SAP delivery
   cost). **Tidak diambil**: Tagihan Lain-lain tidak pernah menyentuh nilai
   persediaan (keputusan user).

## 3. Master **Jenis Tagihan Lain-lain** (`ref_charge_type`)

Finance › Master atau Master › Referensi (lihat Q7), registry entity, kode
`chg.NNNN`.

| Field | Isi |
| --- | --- |
| Label, Nama | mis. `ONGKIR` *Ongkos Kirim* |
| **Penggunaan** | *Penjualan* atau *Pembelian*, dipilih saat dibuat dan **terkunci** (pola Jenis PPh, P122: satu record tidak melayani dua sisi, karena akunnya beda sifat) |
| **Akun** | Penjualan: akun **pendapatan** (mis. *Pendapatan Ongkos Kirim*, atau Cr *Beban Pengiriman* bila ongkir hanya diganti). Pembelian: akun **beban** (mis. *Beban Angkut*, *Beban Sewa*). Postable, aktif, daun, **bukan Control Account** dan **tidak memerlukan Partner** (partner ada di baris Piutang / Hutang). Terkunci setelah dipakai dokumen yang diposting; akun yang dipakai tidak bisa dinonaktifkan |
| Uraian Default | Mengisi Uraian baris baru |
| Catatan, Status | Aktif / Nonaktif; tidak pernah dihapus |

**Tidak di master** (P48): Kena PPN dan Jenis PPh. Keduanya keputusan
dokumen / baris. *(Draf 14/12 mengusulkan default PPN di master; dibuang supaya
sama dengan Item.)*

Seed contoh (dengan `db:seed-accounts`, dicocokkan per label): Penjualan —
Ongkos Kirim, Biaya Dokumen Ekspor, Handling / THC, Asuransi Pengiriman, Biaya
Lain-lain. Pembelian — Ongkos Kirim Pembelian, Jasa Ekspedisi / EMKL, Sewa,
Listrik & Air, Biaya Lain-lain. Akun baru ditambah ke starter chart bila belum
ada.

## 4. Dokumen

Dua dokumen, **dua tabel**, mirror satu sama lain seperti AR / AP advance
(P58): sama mesin dan layout, kata-kata sisi masing-masing.

| | Tagihan Lain-lain Penjualan | Tagihan Lain-lain Pembelian |
| --- | --- | --- |
| Tabel | `fin_ar_charge(_line)` | `fin_ap_charge(_line)` |
| Nomor | `TLJ/YYYY/MM/NNNN`, `TLJ-NP/…` (P109) | `TLB/…`, `TLB-NP/…` |
| Menu | Finance › Invoice › *Tagihan Lain-lain Penjualan* | Finance › Invoice › *Tagihan Lain-lain Pembelian* |
| Partner | Customer | Supplier (termasuk kurir / ekspedisi) |
| Izin | `SALES_CHARGE_VIEW / _CREATE / _EDIT / _POST / _CANCEL` | `PURCHASE_CHARGE_VIEW / …` |

**Header** (sama untuk keduanya kecuali disebut):
Partner, Tanggal, Termin → Jatuh Tempo (default dari Termin partner, P51 /
P122), Currency + Kurs (default Currency partner, P270 / P273), Kena PPN →
Mode Harga (P52; pembelian hanya bila supplier PKP, seperti PO), Catatan.
- Penjualan: alamat penagihan, Rekening Pembayaran (bank dalam currency
  dokumen).
- Pembelian: **No. Tagihan Supplier** (wajib, satu dokumen hidup per supplier +
  nomor, pengaman duplikat seperti Invoice Pembelian P128), Tanggal Tagihan
  Supplier (dasar Jatuh Tempo), No. Faktur Pajak Supplier (opsional).
- **Tanpa referensi ke dokumen jual / beli.** AR / AP item-nya tanpa `scope`
  (kolomnya sudah nullable), jadi tidak bisa memakai Uang Muka order mana pun.
  Keterangan bebas cukup di Catatan / Uraian.

**Pajak di header, seperti Perizinan** (user 16/12/2026): Kena PPN → Mode
Harga, dan **satu Jenis PPh per dokumen** (kosong = Tanpa PPh; hanya Jenis PPh
penggunaan sisinya, P122; pembelian dilipat dua tanpa NPWP, B12). PPN dihitung
**sekali atas total** (`computePermitTotals` di `sales-tax.ts`, ditambah skala
currency P273), PPh = round(DPP × tarif).

**Baris** (tab *Tagihan*, P308): hanya **Jenis Tagihan** (penggunaan sisinya),
**Nominal** (dalam Mode Harga dokumen) dan **Keterangan**. Tanpa Qty, Harga,
Diskon, Item, satuan atau stok. Totals box dan *Estimasi Penerimaan /
Pembayaran* seperti Invoice Perizinan.

**Lifecycle**: Draft → *Posting* → Diposting (final); *Batalkan* hanya Draft,
dengan alasan. Tanpa approval (Q5). `SaveButtons` *Simpan Draft* / *Simpan &
Posting* (P309); register `DocumentRegister`.

### 4.1 Layar tanpa teks bantu yang sudah jelas (percobaan pertama)

User 16/12/2026: menu ini yang **pertama** tidak memakai teks kecil di bawah
atau di samping field yang hanya mengulang hal yang sudah jelas, misalnya
*Termin dan mode harga mengikuti supplier* di bawah field Supplier. Bila
berhasil di sini, aturan ini diterapkan ke menu lain.

- **Dibuang:** teks bantu yang menjelaskan default, asal isian, atau cara
  memakai field (*mengikuti partner*, *diisi otomatis*, *pilih … untuk …*).
- **Tetap:** informasi yang dibutuhkan untuk bertindak dan tidak terlihat di
  tempat lain, seperti **Sisa**, batas yang ditolak server, dan peringatan
  (*Lewat jatuh tempo*, nomor supplier sudah dipakai).
- Pesan error validasi tetap tampil di bawah field.
- Placeholder picker (*Pilih Supplier…*) tetap, karena itu isi field kosong,
  bukan teks bantu.

## 5. Posting

Satu transaksi, periode ditahan (P222), preview dry run (P103), base twin per
kurs dokumen (P271).

**Penjualan**
```
Dr Piutang Usaha (customer)          total
   Cr Akun Jenis Tagihan (per baris)    DPP
   Cr PPN Keluaran                      PPN
```
AR item tipe **Invoice**, sumber = dokumen ini (P214). PPh tidak dibukukan di
sini; customer memotongnya saat Penerimaan (P302).

**Pembelian**
```
Dr Akun Jenis Tagihan (per baris)    DPP
Dr PPN Masukan                       PPN
   Cr Hutang Usaha (supplier)           total − PPh
   Cr Hutang PPh (per Jenis PPh)        PPh
```
AP item tipe **Invoice**; PPh perusahaan dibukukan di tagihan (B31,
`tax_concept.md` §4.3b), pembayaran tunai saja.

Akun Piutang / Hutang / PPN dari Account Mapping yang sudah ada (kartu Invoice
dan Pembelian). Tidak ada akun mapping baru.

## 6. Pembayaran dan laporan

- **Penerimaan dari Customer** mengenal jenis dokumen baru
  `fin_ar_charge` (lencana *Tagihan Lain*), seperti Invoice Perizinan (P143):
  sisa = saldo AR item, PPh dari barisnya. Satu transfer boleh melunasi Invoice
  barang dan Tagihan Lain-lain sekaligus.
- **Pembayaran ke Supplier** mengenal `fin_ap_charge`, tunai saja (PPh sudah
  di tagihan).
- Kartu *Tagihan Menunggu Diterima / Dibayar* (P389) dan *Pilih Tagihan*
  menampilkannya. Buku / Saldo / Umur Piutang & Hutang ikut otomatis karena AR /
  AP item tipe Invoice.
- Faktur pajak keluaran lewat hook `afterPost` saat modul Pajak dibuka lagi
  (MC19); dokumen valas tanpa dokumen pajak, seperti sekarang (MC15).
- `db:reconcile`: item = dokumen − dibayar; journal = Σ baris; nomor supplier
  unik per supplier.

## 7. Fase lanjut (tidak dibangun sekarang)

- **Koreksi**: Credit Note untuk Tagihan Lain-lain, dipakai lewat Penerapan
  Kredit (P332).

**Tidak diambil** (user 16/12/2026, tagihan murni terpisah): landed cost ke
persediaan, tagih ulang biaya vendor ke customer, referensi ke PO / Invoice,
dan biaya yang ditempel di Invoice barang.

## 8. Keputusan yang perlu user

| # | Pertanyaan | Rekomendasi |
| --- | --- | --- |
| Q1 | Satu master dengan **Penggunaan** Penjualan / Pembelian, atau dua master? | **Satu master, penggunaan terkunci** (pola Jenis PPh, P122) |
| Q2 | Akun lawan: satu akun di master, boleh diganti per baris? | **Satu akun di master, tidak diganti di baris** (kontrol; jenis baru bila perlu akun lain) |
| ~~Q3~~ | ~~Pengecualian B29a?~~ | **Diputuskan user 16/12/2026**: bukan pengecualian, kasus terpisah; baris hanya Jenis Tagihan, tanpa Item |
| ~~Q4~~ | ~~Landed cost?~~ | **Diputuskan**: tidak ada; selalu pendapatan / biaya |
| Q5 | Perlu approval sebelum Posting (terutama pembelian)? | **Tidak di fase 1**; izin `_POST` terpisah sudah menjadi kontrol (C30 menunggu) |
| ~~Q6~~ | ~~Referensi PO Customer / PO?~~ | **Diputuskan**: tidak ada referensi ke dokumen jual / beli |
| Q7 | Menu master di mana? | **Master › Referensi › Jenis Tagihan Lain-lain** (seperti Jenis PPh, Jenis Perizinan) |
| Q8 | Reimbursement murni (dokumen atas nama customer, tanpa margin) kena PPN? DPP Nilai Lain jasa pengiriman (PMK 71/2022)? | Keputusan Kena PPN per dokumen; **verifikasi konsultan pajak** |
| Q9 | Nama dan prefix: *Tagihan Lain-lain Penjualan* `TLJ`, *… Pembelian* `TLB` | Ya (nama user; *Tagihan Biaya* sudah dipakai produksi, P202) |

## 9. Urutan bangun (setelah disetujui)

1. Master `ref_charge_type` + izin + seed contoh + akun starter.
2. Tagihan Lain-lain Penjualan: tabel, form, posting, AR item, register.
3. Penerimaan dari Customer mengenal dokumennya; `db:reconcile`; test alur.
4. Tagihan Lain-lain Pembelian: mirror langkah 2, dengan No. Tagihan Supplier
   dan PPh di tagihan.
5. Pembayaran ke Supplier mengenal dokumennya; `db:reconcile`; test alur.
6. DBML, `db:map`, script penjelasan, Claude-ERP.md.
