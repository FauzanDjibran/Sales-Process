# Persiapan Cetak — Profil Perusahaan dan Tanda Tangan Dokumen

> **Dibangun 18/12/2026 (P411).** Dasar: `Contoh document transaksi/Contoh Invoice Penjualan.xlsx`
> (sheet *Uang Muka Penjualan* dan *Invoice Penjualan*). Tujuan: menu Profil Perusahaan,
> Tanda Tangan Dokumen dan data rekening siap dipakai mencetak kedua format itu. Pembuatan
> cetakannya sendiri adalah langkah terpisah sesudahnya.

## 1. Keputusan user (18/12/2026)

| # | Keputusan |
| --- | --- |
| PS1 | **Footer kontrol dokumen** (No. Dokumen FM-…, Revisi, Tgl Berlaku) **tidak dibuat**. |
| PS2 | **Logo ditunda.** Kop dicetak tanpa logo dulu. |
| PS3 | **Nama penanda tangan disimpan sebagai satu nilai per slot**: pola mainstream *a* (seperti Accurate, Jurnal, Print Format ERPNext). Tidak ada tanggal berlaku dan tidak ada salinan ke dokumen. **Mencetak ulang dokumen lama setelah nama diganti memakai nama yang baru**, dan itu disengaja. |
| PS4 | **Kota di depan tanggal adalah Kota / Kabupaten perusahaan** (`company_city`). Isian Kota Penandatanganan (`print_city`) dan kartu *Umum* dihapus. |
| PS5 | **Salam *Hormat kami* tertanam di format**, bukan isian. Satu slot hanya berisi **Nama**. |
| PS6 | **Tidak ada jabatan di tanda tangan.** Kunci `…_issuer_title` dihapus. |
| PS7 | **Tanggal cetak mengikuti format aplikasi** (`dd/mm/yyyy`, lewat `format.ts`), bukan *02-Dec-26* seperti contoh. |
| PS8 | **Untuk Kas & Bank bertipe Bank, Bank, Cabang, No. Rekening dan Atas Nama wajib diisi.** Tidak ada cadangan ke Nama Perusahaan. Mengubah P363 yang semula opsional. |

## 2. Dari template ke sumber datanya

| Di template | Sumber |
| --- | --- |
| Nama perusahaan | Profil › `company_name` |
| Baris alamat | Profil › `company_address`, lalu `company_city`, `company_province`, `company_postal_code` bila diisi |
| Telepon & Fax | Profil › `company_phone`, **`company_fax`** (baru, L1) |
| Kota, tanggal | Profil › `company_city` + tanggal dokumen dalam format aplikasi (PS4, PS7) |
| *Hormat kami,* | teks tetap di format (PS5) |
| ( Nama ) | Tanda Tangan › `sign_ar_advance_issuer_name` / `sign_ar_invoice_issuer_name` |
| Rekening a.n. … | Kas & Bank yang dipilih di dokumen › `bank_account_holder` (wajib, L3) |
| Nama bank | › `sys_bank` (wajib) |
| Cabang | › **`bank_branch`** (baru, wajib, L3) |
| No. Rek | › `bank_account_no` (wajib) |
| Kalimat berita transfer | teks tetap di format + nomor dokumen |
| Customer, barang, DPP, PPN, terbilang, PO, Surat Jalan, Uang Muka | dokumennya sendiri |

`company_doc_footer` tidak dipakai kedua format ini dan dibiarkan (PS1).

## 3. Langkah

**L1 — Profil Perusahaan: Fax.** Kunci baru `company_fax` (teks) di kartu *Identitas*, sesudah
Telepon. Kop mencetak *Telepon & Fax : X* bila keduanya sama, *Telepon : X · Fax : Y* bila
berbeda, dan hanya yang diisi bila salah satu kosong. Help Kota / Kabupaten menyebut bahwa kota
ini juga tercetak di depan tanggal tanda tangan. Sekalian buang help text yang tidak memberi
informasi (*opsional* pada Website; memori *no obvious help text*). Tidak ada migrasi karena
`sys_setting` menyimpan kunci apa pun yang ada di katalog.

**L2 — Tanda Tangan Dokumen: hanya nama.**
- Hapus `print_city` dan kartu *Umum* (PS4), serta keempat `…_issuer_title` (PS6).
- Isian yang tersisa per dokumen diberi label **Nama**, bukan *Hormat kami — Nama* (PS5).
- `DOCUMENT_SIGNATURES` dan `documentSigners` hanya membawa nama.
- Satu migrasi menghapus baris `sys_setting` untuk kunci yang dihapus. Seed tidak pernah menghapus, jadi tanpa migrasi barisnya tertinggal tanpa pembaca.
- Deskripsi kartu menyebut bahwa nama tercetak sebagaimana tersimpan saat dicetak (PS3).

**L3 — Kas & Bank: Cabang dan isian wajib.**
- Kolom baru `m_cash_bank.bank_branch` (teks) di form Kas & Bank, sesudah Bank, tampil bila Tipe = Bank (`cashBankIsBank`).
- **Bank, Cabang, No. Rekening dan Atas Nama wajib** untuk Tipe Bank, dan ditolak di Server Action (PS8). Untuk Kas keempatnya disimpan kosong, seperti sekarang.
- Kolom database tetap nullable (Kas memakainya kosong). Bank yang sudah ada tanpa data ini diminta melengkapinya saat disimpan berikutnya, seperti Partner sebelum P39.
- Seed demo (`DEMO_BANKS` di `scripts/lib/seed-common.ts`) diberi bank, cabang, nomor dan atas nama.
- Satu migrasi dan pembaruan `DBML/erp.dbml.md`.

**L4 — Fungsi baca untuk cetak.** Satu fungsi server yang mengembalikan kop perusahaan (nama,
alamat, telepon, fax, kota) dan nama penanda tangan per format dokumen, supaya langkah cetak
tinggal membaca. Isian Profil atau Tanda Tangan yang kosong dicetak kosong, tidak pernah menolak
(P362). Rekening sudah dijamin lengkap oleh L3.

**Uji:**
- Katalog memuat `company_fax` dan tidak lagi memuat kunci yang dihapus.
- Kas & Bank bertipe Bank ditolak bila salah satu dari empat isian kosong; Kas tetap boleh kosong.
- Fungsi baca L4 mengembalikan kota perusahaan dan nama penanda tangan.
- `npm run build`, `npm run lint` dan `npm test` lulus, ketiga halaman dibuka di browser.
- Neon di-migrate dan di-seed.

Saat dibangun, keputusan ini dicatat sebagai P411 di `Claude-ERP.md` §12. P411 mengubah P362
(slot Jabatan dan Kota Penandatanganan) dan P363 (isian rekening opsional).
