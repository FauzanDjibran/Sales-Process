# Proforma Invoice — Rencana

> Status: **disetujui dan dibangun 02/12/2026 (P361).** Cek `db:reconcile`
> untuk tagihan Ditutup (§3.2) tidak dibuat: aturan *dibayar ≤ total* sudah
> diperiksa untuk setiap tagihan, dan Penerimaan tidak lagi menawarkan tagihan
> Ditutup.

## 1. Tujuan

Customer CBD (Cash Before Delivery), atau customer yang membayar sisa nilai
sebelum barang dikirim, meminta dokumen berjudul **Proforma Invoice**, bukan
Uang Muka. Secara proses keduanya sama: tagihan sebelum penyerahan, tanpa
jurnal, dibayar lewat Penerimaan dari Customer, lalu dipotong oleh Invoice
Penjualan setelah Surat Jalan.

Kasus acuan:

| # | Dokumen | Yang terjadi |
| --- | --- | --- |
| 1 | PO Customer | – |
| 2 | Uang Muka 30 % (`ARA/…`) | tagihan, tanpa jurnal |
| 3 | Penerimaan | item Uang Muka + Faktur Pajak Uang Muka |
| 4–6 | Sales Order → produksi → Delivery Order | – |
| 7 | **Proforma Invoice 70 %** (`PFI/…`) | tagihan, tanpa jurnal |
| 8 | Penerimaan | item Uang Muka + Faktur Pajak Uang Muka |
| 9 | Delivery Note | Dr HPP / Cr Persediaan |
| 10 | Invoice Penjualan | memotong kedua item; sisa tagihan 0; tanpa faktur pajak baru (Q10) |

## 2. Keputusan yang diusulkan

| # | Keputusan |
| --- | --- |
| PF1 | **Proforma Invoice adalah satu jenis Uang Muka Penjualan**, bukan dokumen baru. Tabel `fin_ar_advance` mendapat kolom **`advance_type`** (enum `ArAdvanceType`: `Advance` · `Proforma`), dipilih saat membuat dan terkunci setelah disimpan. |
| PF2 | **Prosesnya tidak berubah.** Hitungan (`computeAdvance`), batas nilai PO Customer (P57), siklus Draft → Terbitkan → Diterbitkan, pembayaran, AR item (satu per tagihan, P133, P214), Faktur Pajak Uang Muka, dan pemotongan di Invoice (P113, P117, P118) sama untuk kedua jenis. |
| PF3 | **Nomor:** Uang Muka tetap `ARA/YYYY/MM/NNNN` / `ARA-NP/…`; Proforma memakai seri sendiri **`PFI/YYYY/MM/NNNN`** / **`PFI-NP/…`** (P109). |
| PF4 | **Tampilan:** menu tetap *Finance › Uang Muka › Uang Muka Penjualan*. Register mendapat kolom dan filter **Jenis**; tombol *Buat* tetap satu, dan jenisnya dipilih di form sebagai field **Jenis Tagihan** (*Uang Muka* | *Proforma Invoice*), terkunci setelah disimpan (user, 02/12/2026). Judul form, breadcrumb, konfirmasi, Riwayat dan cetakan (nanti) mengikuti jenisnya. Di Pilih Tagihan Penerimaan dan Pilih Uang Muka Invoice, nomornya sudah membedakan jenisnya. |
| PF5 | **Proforma baru langsung terisi sisa nilai PO Customer** (Nominal = sisa), seperti Uang Muka Perizinan; user boleh mengubahnya. Uang Muka tetap mulai kosong. |
| PF6 | **Tutup manual** untuk kedua jenis. Tagihan Diterbitkan yang tidak akan dibayar penuh, misalnya karena sisa nilainya sudah ditagih lewat Invoice, ditutup user dengan alasan: **Diterbitkan → *Tutup* → Ditutup**. Tagihan yang sudah dibayar sebagian boleh ditutup (Batalkan tetap ditolak). Penutupan tidak menulis jurnal karena tagihan tidak pernah dijurnal (P84). Bagian yang sudah dibayar tetap menjadi item Uang Muka dan tetap dipotong Invoice. Tagihan Ditutup tidak lagi muncul di Pilih Tagihan Penerimaan. |
| PF7 | **Tagihan Ditutup tetap memegang seluruh nilainya** pada batas nilai PO Customer, jadi hitungan sisa tidak berubah. (Alternatif di §4 Q2.) |
| PF8 | **Belum otomatis.** Invoice tidak menolak dan tidak menutup tagihan yang belum lunas; user menjaganya dengan *Tutup* (PF6). Konsep otomatisnya dibahas nanti (§4 Q1). |

## 3. Perubahan

### 3.1 Skema (satu migrasi `ar_advance_type`)

- `enum ArAdvanceType { Advance, Proforma }` dan `fin_ar_advance.advance_type ArAdvanceType @default(Advance)`. Baris lama menjadi `Advance`.
- `AdvanceStatus` mendapat **`Closed`**. Enum ini dipakai bersama oleh `fin_ar_advance`, `fin_ap_advance` dan `fin_ar_permit_advance`; untuk saat ini hanya penjualan yang memakai `Closed`.
- `fin_ar_advance.cancel_reason` diganti nama menjadi **`status_reason`**, karena sekarang menampung alasan Batalkan dan Tutup (sama dengan P63 dan P342).
- Izin **`SALES_ADVANCE_CLOSE`**, diberikan migrasi ke setiap role yang memegang `SALES_ADVANCE_CANCEL`.
- `DBML/erp.dbml.md` diperbarui dalam perubahan yang sama.

### 3.2 Kode

| Berkas | Perubahan |
| --- | --- |
| `lib/erp/ar-advance.ts` | `advance_type` disimpan saat dibuat dan tidak berubah; prefiks nomor dari jenis (`ARA` / `PFI`); aksi `close` (kunci tagihan, alasan wajib, status Diterbitkan → Ditutup, audit *Ditutup*); pembacaan list dan detail mengembalikan `advance_type` |
| `lib/erp/ar-advance-workflow.ts` | transisi `close` (*Tutup*, dari Diterbitkan, `SALES_ADVANCE_CLOSE`); label status *Ditutup*; kata per jenis (*Uang Muka* / *Proforma Invoice*) |
| `lib/erp/audit-events.ts` | event *Ditutup* untuk tagihan uang muka |
| `app/actions/ar-advance.ts` | `advance_type` dari form; aksi Tutup |
| `components/finance/advance-form.tsx`, `advance-list.tsx`, header | pilihan jenis, judul, kolom dan filter Jenis, tombol Tutup dengan dialog alasan, isian awal sisa untuk Proforma |
| `scripts/reconcile` | tagihan Ditutup: dibayar ≤ total (cek yang sudah ada) dan tidak ada pembayaran yang diposting setelah ditutup |
| `tests/` | Proforma bernomor `PFI`; Tutup tagihan yang dibayar sebagian; tagihan Ditutup hilang dari Pilih Tagihan; Invoice memotong item Proforma seperti item Uang Muka |

### 3.3 Yang tidak berubah

AP advance dan Uang Muka Perizinan; jurnal; AR item dan Buku Piutang (sumber
item tetap tagihannya, jadi laporan menampilkan nomor `PFI/…`); faktur pajak
(tetap *Faktur Uang Muka*, karena pembayaran sebelum penyerahan); Invoice
Penjualan.

## 4. Pertanyaan terbuka

| # | Pertanyaan | Usulan |
| --- | --- | --- |
| Q1 | Otomatisasi saat Invoice diposting padahal tagihan di PO Customer yang sama belum lunas: tolak, atau tutup otomatis | Dibahas nanti (user, 02/12/2026) |
| Q2 | Apakah tagihan Ditutup melepas bagian yang belum dibayar dari batas nilai PO Customer, supaya bisa ditagih ulang dengan tagihan baru | Tidak dulu (PF7); perlu konversi dibayar (DPP + PPN) ke nilai mode harga |
| Q3 | Cetakan Proforma Invoice | Menunggu cetakan tagihan uang muka (§17: identitas perusahaan, nomor rekening bank) |
| Q4 | Apakah sisi pembelian butuh hal yang sama (Proforma dari supplier) | Tidak; supplier yang menerbitkan dokumennya, cukup dicatat di *No. Tagihan Supplier* |

## 5. Langkah

1. Migrasi, enum, izin, DBML.
2. `ar-advance.ts` dan workflow: jenis, nomor, Tutup.
3. Layar: form, register, header, dialog Tutup.
4. Reconcile dan test; `npm run build`, `lint`, `test`; dicoba di browser.
5. Keputusan P361 di `Claude-ERP.md` §12, §1.5, dan skrip penjelasan.
