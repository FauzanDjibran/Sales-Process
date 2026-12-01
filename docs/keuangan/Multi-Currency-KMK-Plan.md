# Kurs KMK per Dokumen — Analisa dan Persiapan

> Status: **analisa, belum diputuskan, belum dibangun** (01/12/2026).
> Acuan: `Multi-Currency-Plan.md` (MC1–MC19, OD-1–OD-16, P270–P273),
> `knowledge/multi_currency_concept.md` (KB `accounting/multi-currency` 1.1, *core*),
> `knowledge/tax_concept.md` §8, P37, P113, P117, P118, B29a, B31.
> Lingkup analisa: dua alur pembelian. Penjualan disinggung di §7.

---

## 1. Usulan

Hari ini **satu kurs mengikuti komitmen**: kurs Purchase Order dipakai Receipt Note dan
Invoice Pembelian (MC7, konsep §3.2). Usulannya: **setiap dokumen memakai Kurs KMK
mingguan pada tanggalnya sendiri**, sehingga Receipt Note, Invoice dan pembayaran bisa
membawa kurs yang berbeda.

Yang berubah hanya **kurs di masing-masing dokumen**. Yang tetap:

- nominal valas (harga PO, pembagian kumulatif P112, Invoice selalu harga PO B29a);
- Kas & Bank valas: uang keluar pada rata-rata bank (P37), uang masuk pada kurs yang diketik;
- pelepasan saldo (Hutang, Uang Muka) pada rata-rata itemnya, bedanya selisih kurs (MC10, MC13);
- satu akun Selisih Kurs (OD-8).

## 2. Kurs per dokumen: sekarang dan usulan

| Dokumen | Sekarang | Usulan KMK |
| --- | --- | --- |
| Purchase Order | Kurs Transaksi, diusulkan dari menu Kurs, bisa diubah; **jadi dasar semua turunan** | KMK minggu tanggal PO, **hanya estimasi** (setara IDR di layar); tidak diwarisi siapa pun |
| Receipt Note | Mewarisi dasar PO (tanpa kurs sendiri) | **KMK minggu Tanggal Terima**; nilai stok dan *Barang Diterima Belum Ditagih* pada kurs ini |
| Uang Muka Pembelian (tagihan) | Tidak punya kurs (MC9) | Tetap tidak punya kurs |
| Pengeluaran uang muka | Bank keluar pada rata-rata; PPN dan PPh pada kurs efektif bank | Bank tetap rata-rata; **PPN dan PPh pada KMK tanggal bayar**; Uang Muka = sisanya |
| Invoice Pembelian | Mewarisi kurs PO untuk semua komponen | **KMK minggu tanggal Invoice** (§6 Q3): Hutang, PPN, PPh, selisih tagihan; *Barang Diterima Belum Ditagih* tetap dilepas pada nilai Receipt Note |
| Pengeluaran invoice | Hutang dilepas rata-rata item, bank rata-rata, beda = selisih kurs | **Tidak berubah** |

**Pembayaran tidak bisa memakai KMK untuk uang tunai**: bank USD mengeluarkan dolar pada
rata-ratanya, dan memaksakan KMK di sana merusak buku Kas & Bank (P37). KMK di pembayaran
hanya untuk komponen pajak (PPN dan PPh uang muka).

## 3. Alur A — PO → Receipt Note → Invoice → Pembayaran

Contoh: PO 10.000 USD DPP, PPN 1.100 USD (12 % × 11/12), tanpa PPh barang.
KMK: tanggal PO 15.800, Tanggal Terima 16.000, tanggal Invoice 16.200. Bank USD rata-rata 16.100.

**Receipt Note** (KMK 16.000)

| Akun | Debit | Kredit |
| --- | ---: | ---: |
| Persediaan | 160.000.000 | |
| Barang Diterima Belum Ditagih | | 160.000.000 |

**Invoice Pembelian** (KMK 16.200): Hutang lahir pada kurs Invoice; *Barang Diterima Belum
Ditagih* dilepas pada nilai Receipt Note, sehingga akun itu tetap habis persis per supplier.

| Akun | Debit | Kredit |
| --- | ---: | ---: |
| Barang Diterima Belum Ditagih | 160.000.000 | |
| PPN Masukan (1.100 × 16.200) | 17.820.000 | |
| Selisih Kurs (10.000 × (16.200 − 16.000)) | 2.000.000 | |
| Hutang Usaha (11.100 × 16.200) | | 179.820.000 |

**Pengeluaran** 11.100 USD dari bank USD (rata-rata 16.100)

| Akun | Debit | Kredit |
| --- | ---: | ---: |
| Hutang Usaha | 179.820.000 | |
| Kas & Bank USD | | 178.710.000 |
| Selisih Kurs | | 1.110.000 |

Uji: Persediaan 160.000.000 + PPN 17.820.000 + selisih kurs bersih 890.000 = 178.710.000 = kas keluar.

**Bandingkan konsep sekarang** (semua pada kurs PO 15.800): Persediaan 158.000.000,
PPN Masukan 17.380.000, selisih kurs saat bayar 3.330.000. **PPN Masukan di buku berbeda
Rp 440.000 dari Faktur Pajak supplier** (yang wajib memakai KMK) — inilah alasan utama usulan ini.

## 4. Alur B — PO → Uang Muka → Pembayaran (lalu dipakai Invoice)

Contoh lanjutan: Uang Muka 30 %: DPP 3.000 USD, PPN 330 USD, total 3.330 USD.
KMK tanggal bayar 15.900; bank USD rata-rata 16.050.

**Pengeluaran uang muka**: bank keluar pada rata-rata, PPN pada KMK, Uang Muka = sisanya
(MC9: nilai dasar uang muka lahir dari kas, tanpa selisih kurs).

| Akun | Debit | Kredit |
| --- | ---: | ---: |
| Uang Muka Pembelian (53.446.500 − 5.247.000) | 48.199.500 | |
| PPN Masukan (330 × 15.900) | 5.247.000 | |
| Kas & Bank USD (3.330 × 16.050) | | 53.446.500 |

Item AP Uang Muka: 3.000 USD / Rp 48.199.500 (rata-rata 16.066,5). Bila ada PPh: Hutang PPh
pada KMK yang sama, ikut dikurangkan dari dasar Uang Muka.

**Invoice memakai Uang Muka** (Invoice KMK 16.200, jurnal §3 ditambah):

| Akun | Debit | Kredit |
| --- | ---: | ---: |
| Hutang Usaha (3.330 × 16.200, rata-rata item Invoice) | 53.946.000 | |
| Uang Muka Pembelian (rata-rata item, habis) | | 48.199.500 |
| PPN Masukan (330 × 16.200) | | 5.346.000 |
| Selisih Kurs | | 400.500 |

**PPN Masukan di General Ledger kini sama persis dengan Faktur Pajak:**
5.247.000 + 17.820.000 − 5.346.000 = **17.721.000** =
faktur uang muka (330 × 15.900 = 5.247.000) + faktur pelunasan (770 × 16.200 = 12.474.000).
Syaratnya: PPN uang muka yang dikurangkan Invoice dibalik **pada KMK Invoice**, bukan pada
rata-rata item uang muka seperti OD-4 sekarang (`ap-invoice.ts` baris 387 dan 788).

Sisa Hutang 7.770 USD = Rp 125.874.000, dibayar dari bank USD rata-rata 16.100 =
Rp 125.097.000, laba selisih kurs 777.000 — sama seperti sekarang.

## 5. Persiapan teknis (bila disetujui)

| # | Bagian | Perubahan |
| --- | --- | --- |
| K1 | Master Kurs | Enum `ExchangeRateType` mendapat **`Kmk`**; satu baris per minggu (tanggal berlaku Rabu). Pencarian: KMK terakhir pada atau sebelum tanggal dokumen, sehingga Rabu–Selasa tertutup otomatis. Tanpa KMK untuk minggu itu, Posting ditolak (*Kurs KMK minggu … belum diisi*) |
| K2 | Purchase Order | Kurs diusulkan dari KMK (bukan Transaksi). `base_` tetap disimpan tapi hanya estimasi; tidak ada dokumen yang mewarisinya |
| K3 | Receipt Note | Kolom baru `log_receipt_note.exchange_rate` (KMK Tanggal Terima, dikunci, diambil ulang saat Posting). `base_cost_amount` baris = `roundBase(cost_amount × kurs)`; lot dibagi kumulatif dari dasar baris (sama seperti sekarang). Ganti `cumulativeShare(po.baseDpp, …)` di `receipt-note.ts:653` |
| K4 | Invoice Pembelian | Kolom baru `fin_ap_invoice.exchange_rate`. Baris: `base_` pada kurs Invoice; kolom baru `base_receipt_amount` (nilai Receipt Note yang dilepas dari *Barang Diterima Belum Ditagih*) dan `fx_difference`. Jurnal mendapat satu baris Selisih Kurs bersih. `withBaseOf(l, …, c.order.exchangeRate)` di `ap-invoice.ts:33, 523` memakai kurs Invoice |
| K5 | Uang Muka dipakai Invoice | `base_ppn_used` = PPN dipakai × kurs Invoice (menggantikan OD-4, `ap-invoice.ts:387, 788`); Uang Muka tetap dilepas pada rata-rata itemnya; beda ke `fx_difference` seperti sekarang |
| K6 | Pengeluaran uang muka | PPN dan PPh pada KMK tanggal bayar, bukan kurs efektif (`cash-payment.ts` ±626–722); kolom baru `fin_cash_bank_tx.tax_exchange_rate` menyimpan KMK yang dipakai. Pembayaran Invoice tidak berubah |
| K7 | Toleransi selisih tagihan | Dibandingkan dalam rupiah pada kurs Invoice (OD-7 tetap) |
| K8 | `db:reconcile` | *Barang Diterima Belum Ditagih* = Receipt Note − `base_receipt_amount` Invoice, per supplier; `fx_difference` baris Invoice = dasar DPP pada kurs Invoice − `base_receipt_amount`; dokumen IDR tetap kurs 1 |
| K9 | Data lama | Migrasi: `exchange_rate` Receipt Note dan Invoice = kurs PO-nya, `base_receipt_amount` = dasar yang ada, `fx_difference` 0. Tidak ada angka yang berubah |
| K10 | Tes | `tests/multi-currency-flow.test.ts` diperluas dengan tiga KMK berbeda (contoh §3–§4 sebagai angka tangan), termasuk PPN Masukan GL = Σ faktur |
| K11 | Layar | Receipt Note dan Invoice menampilkan *Kurs KMK* (terkunci) dan setara IDR; konfirmasi Posting Invoice menampilkan baris Selisih Kurs (dry run, P103) |
| K12 | Dokumen | `Multi-Currency-Plan.md` (MC6, MC7, MC16, OD-3, OD-4), `Claude-ERP.md` §12, `KNOWLEDGE.md`, `Script Penjelasan` |

Tidak berubah: `fx.ts` (`relieve`, `carryingRate`), buku Kas & Bank, item AP dan bukunya,
buku stok (nilai masuk tetap satu angka rupiah per lot).

## 6. Pertanyaan yang perlu dijawab

| # | Pertanyaan | Rekomendasi |
| --- | --- | --- |
| Q1 | **Cek deviasi konsep** (§8) | Lihat §8 |
| Q2 | Selisih antara nilai Receipt Note dan Invoice masuk ke mana? | **Selisih Kurs.** Nominal valas sama persis (B29a), jadi bedanya murni kurs. Alternatif: masuk nilai persediaan / HPP (cara P114 untuk selisih harga), lebih rumit dan menggerakkan rata-rata stok |
| Q3 | KMK Invoice diambil dari tanggal apa? | **Tanggal Invoice** (tanggal jurnal), dengan peringatan bila tanggal faktur supplier jatuh di minggu KMK lain. Alternatif: tanggal faktur pajak supplier (titik pajak), tepat secara pajak tapi tanggal itu opsional hari ini |
| Q4 | KMK boleh diubah di dokumen? | **Tidak**, diambil dari menu Kurs dan dikunci; kesalahan diperbaiki di menu Kurs sebelum Posting |
| Q5 | Uang Muka: sisa beda kurs bank vs KMK diserap Uang Muka atau jadi selisih kurs saat bayar? | **Diserap Uang Muka** (MC9 tetap); selisihnya muncul saat Uang Muka dipakai Invoice |
| Q6 | Kurs Purchase Order tetap ada? | **Ya, sebagai estimasi** (setara IDR, anggaran); bisa diubah, tidak diwarisi |
| Q7 | Penjualan ikut sekaligus? | **Ya, satu putaran** (lihat §7), supaya PPN Keluaran juga sama dengan faktur |

## 7. Catatan penjualan (cermin, belum dianalisa rinci)

Penjualan lebih sederhana: Delivery Note tidak membawa harga valas (HPP rupiah dari stok),
jadi yang berubah hanya **Invoice Penjualan lahir pada KMK tanggalnya** (membalik OD-1 / MC8)
dan PPN uang muka di Penerimaan pada KMK tanggal terima (Uang Muka = sisanya). Piutang dan
Selisih Kurs saat Penerimaan tidak berubah.

## 8. Cek deviasi konsep (wajib sebelum dibangun)

**Aturan yang diadopsi** (KB `accounting/multi-currency` 1.1, §3.2 dan §7.2):
*"A goods receipt inherits the order's rate — the rate travels with the commitment, it is
not re-quoted at receipt date"* dan *"An invoice matching prior receipts inherits their base
values."* Plan ini juga memutuskan MC7, MC8, MC16 dan OD-1, OD-3, OD-4 di atasnya.

**Deviasi:** Receipt Note dan Invoice masing-masing **melahirkan** nilai dasar pada KMK
tanggalnya sendiri, dan *Barang Diterima Belum Ditagih* menjadi saldo yang dilepas dengan
selisih kurs.

**Alasan aturan yang ada:** satu kurs sepanjang komitmen berarti tidak ada selisih kurs
di antara barang diterima dan ditagih, rekonsiliasi lebih sederhana, dan nilai persediaan
tidak ikut bergerak karena kurs minggu berjalan.

**Alasan usulan:** di Indonesia PPN dan PPh valas wajib dikonversi dengan KMK (`tax_concept.md`
§8), sehingga dengan konsep sekarang buku pajak selalu berbeda dari faktur (contoh §3:
Rp 440.000). ERP umum (SAP, Business Central, Odoo, NetSuite) juga menilai penerimaan barang
pada kurs tanggal terima dan invoice pada kurs tanggal invoice, kecuali kurs PO dikunci.
Konsep sendiri sudah menyediakan parameter *Tax conversion rate* (§10) — tapi itu hanya
memindahkan pajak ke KMK dan meninggalkan beda antara Hutang dan pajaknya.

Pilihan: **A** tetap ikut konsep (hanya pajak ke KMK lewat parameter §10), **B** perbaiki
konsep untuk semua proyek, **C** konsep kedua (varian *rate per document*), **D** pengecualian
lokal ERP ini.
