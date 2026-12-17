# Tagihan Lain-lain Penjualan — Plan

> Status: **usulan, menunggu keputusan user** (belum ada nomor P, belum dibangun).
> Dasar: kesepakatan user 14/12/2026 — **PO Customer dan Invoice Penjualan murni
> untuk barang**. Biaya kirim, biaya exim (dokumen ekspor, handling, THC,
> asuransi, legalisasi) dan biaya lain ditagih lewat alur terpisah.

---

## 1. Yang sudah benar hari ini (tidak berubah)

- PO Customer hanya Barang Dapat Dijual (P49), satuan dasar (P108).
- Invoice Penjualan hanya menagih baris Delivery Note posted (P97) — tidak ada
  baris biaya. Jadi kesepakatan ini **tidak mengubah dokumen yang ada**; yang
  kurang hanya tempat menagih biaya di luar barang.

## 2. Pembanding ERP mainstream

| ERP | Cara menagih biaya di luar barang |
| --- | --- |
| SAP S/4HANA | *Freight condition* di billing, **atau** *Debit Memo Request* → billing tanpa delivery untuk tagihan terpisah |
| Dynamics 365 F&O | **Free Text Invoice**: invoice customer tanpa item, tiap baris ke akun pendapatan, dengan pajak |
| NetSuite | Invoice berdiri sendiri dengan item *Other Charge / Service* |
| Odoo | *Delivery cost* sebagai baris produk jasa di SO, atau Customer Invoice manual tanpa SO; *re-invoice expenses* dari tagihan vendor |
| Accurate / Jurnal | Faktur penjualan berisi item jasa / "Biaya Lain" |

Polanya: **satu invoice "lepas" (tanpa order dan tanpa pengiriman) yang
barisnya jenis biaya → akun pendapatan**, dibayar lewat penerimaan biasa.
D365 Free Text Invoice paling dekat dengan keputusan user (barang dan biaya
dipisah dokumen).

## 3. Alur yang diusulkan

```
Master Jenis Tagihan  ─┐
                       ▼
(opsional) Invoice Pembelian Jasa ekspedisi/EMKL ──► ditandai "Tagihkan ke Customer"
                       ▼
Invoice Lain-lain (Finance › Invoice, INL/…)   ← merujuk PO Customer / Invoice Penjualan (info saja)
   Posting: Dr Piutang Usaha / Cr Pendapatan per Jenis Tagihan · Cr PPN Keluaran
            + AR item Invoice
                       ▼
Penerimaan dari Customer (jenis dokumen ke-5)  ← bisa satu transfer bersama Invoice barang
                       ▼
Buku / Saldo / Umur Piutang (otomatis, karena AR item Invoice)
```

### 3.1 Master **Jenis Tagihan** (`ref_charge_type`, Master › Referensi)
Label, Nama, Kelompok (*Pengiriman · Ekspor-Impor · Lain-lain*),
**Akun Pendapatan** (postable), Kena PPN default (Ya/Tidak), Jenis PPh default
(penjualan, opsional — mis. PPh 23 bila customer memotong atas jasa). Seed
contoh: Ongkos Kirim, Biaya Dokumen Ekspor, THC/Handling, Asuransi Kirim,
Biaya Lain-lain. Mirip Jenis Perizinan (P138) dan Jenis Biaya (P201).

### 3.2 Dokumen **Invoice Lain-lain** (`fin_ar_charge_invoice(_line)`, `INL/…` / `INL-NP/…`)
- **Header:** Customer, alamat penagihan, Tanggal, Termin → Jatuh Tempo,
  Currency + Kurs (USD wajar untuk biaya ekspor; pola P273), Kena PPN + Mode
  Harga (keputusan dokumen, P52), Rekening Pembayaran, **Referensi opsional**:
  PO Customer dan/atau Invoice Penjualan (pasangan id lemah, §3.1 — untuk
  laporan "biaya per PO", tidak mengubah angka dokumen itu).
- **Baris:** Jenis Tagihan, Uraian (dicetak), Qty (default 1), Harga, Jenis PPh
  per baris. Tanpa Item, tanpa stok.
- **Pajak:** mesin `computeInvoice` / `sales-tax.ts` yang sama — PPN per baris,
  half-up, snapshot tarif (P59, P60).
- **Lifecycle:** Draft → Posting → Diposting; Batalkan hanya Draft (§2 aturan 7).
- **Posting:** Dr Piutang Usaha (customer) / Cr Pendapatan per Jenis Tagihan ·
  Cr PPN Keluaran; AR item tipe **Invoice** (satu dokumen satu item, P214);
  preview dry run (P103). Faktur pajak lewat hook `afterPost` saat modul Pajak
  dibuka lagi (MC19).
- **Izin:** `SALES_CHARGE_INVOICE_VIEW / _CREATE / _EDIT / _POST / _CANCEL`.

### 3.3 Penerimaan
`customer_receipt` belajar jenis dokumen kelima (`fin_ar_charge_invoice`,
lencana *Inv. Lain*), sama seperti Invoice Perizinan (P143): sisa = saldo AR
item, PPh dari barisnya (P302). Satu penerimaan boleh melunasi Invoice barang
dan Invoice Lain-lain sekaligus.

### 3.4 Koreksi
Fase 1: tidak ada (Draft saja yang dibatalkan). Fase lanjut: Credit Note untuk
Invoice Lain-lain, dipakai lewat Penerapan Kredit yang sudah ada (P332).

## 4. Fase 2 (opsional) — tagih ulang biaya vendor
Biaya kirim/EMKL dibeli lewat PO Jasa → Receipt Note Jasa → Invoice Pembelian
(sudah ada). Baris Invoice Pembelian Jasa bisa ditandai **Tagihkan ke
Customer** (customer + PO Customer), lalu Invoice Lain-lain punya *Ambil dari
Biaya Vendor* yang mengisi baris (harga = biaya ± markup, diketik). Pola Odoo
*re-invoice expenses* / SAP *resource-related billing*. Satu baris vendor hanya
ditagih sekali. Ditunda sampai fase 1 dipakai.

## 5. Keputusan yang perlu user

| # | Pertanyaan | Rekomendasi |
| --- | --- | --- |
| Q1 | Satu dokumen untuk semua biaya, atau dokumen per kelompok (Ongkir, Exim)? | **Satu dokumen**, dibedakan Jenis Tagihan |
| Q2 | Referensi PO Customer wajib atau opsional? | **Opsional** (ada biaya yang tidak terkait satu PO) |
| Q3 | Biaya yang murni *reimbursement* (dokumen atas nama customer, tanpa margin) — kena PPN? | Default ikut Jenis Tagihan, user bisa ubah; **verifikasi konsultan pajak** (termasuk DPP Nilai Lain jasa pengiriman PMK 71/2022) |
| Q4 | Perlu Uang Muka untuk biaya ini? | **Tidak** di fase 1 |
| Q5 | Fase 2 (tagih ulang biaya vendor) dibangun sekarang? | **Belum**, setelah fase 1 |
| Q6 | Nama di layar: *Invoice Lain-lain*, *Tagihan Biaya*, atau *Debit Note Penjualan*? | **Invoice Lain-lain** (Debit Note dipakai untuk koreksi harga; Tagihan Biaya sudah dipakai produksi, P202) |

## 6. Urutan bangun (setelah disetujui)
1. Master Jenis Tagihan + seed contoh + akun di starter chart.
2. Invoice Lain-lain (form, posting, AR item, register `DocumentRegister`).
3. Penerimaan dari Customer mengenali jenis dokumen baru; laporan piutang.
4. `db:reconcile`: AR item = dokumen, journal = Σ baris; test alur.
5. (Fase 2) penanda Tagihkan ke Customer di Invoice Pembelian Jasa.
