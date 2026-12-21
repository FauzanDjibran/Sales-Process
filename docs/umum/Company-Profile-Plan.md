# Company Profile Plan — Profil Perusahaan, Penanda Tangan, Tanda Tangan Dokumen

Rencana dari mockup `Menu Profil Perusahaan - Main.html` (user, 21/12/2026). **Belum disetujui, belum dibangun.** Memperbarui P362, P364 dan P411. Nomor keputusan usulan: P412.

## 1. Konsep dari mockup

Dua menu di Pengaturan, satu sumber data:

1. **Profil Perusahaan** — satu halaman, tiga kartu isian lalu daftar penanda tangan di bawahnya:
   - *Identitas*: Logo, Nama legal, Nama dagang, NIB, Telepon, Fax, Email
   - *Alamat* (satu alamat, perusahaan hanya satu): Alamat, Kota / Kabupaten, Provinsi, Kode pos. Kelurahan, Kecamatan dan Negara di mockup **tidak dipakai** (keputusan user 21/12/2026)
   - *Pajak*: NPWP, NITKU, Status PKP, Tanggal pengukuhan PKP
   - *Tanda Tangan* (daftar orang berwenang): tabel **Nama · Gambar tanda tangan** (**tanpa jabatan**, keputusan user 21/12/2026), *Tambah penanda tangan*. Tidak ada batas jumlah.
   - Satu tombol **Ubah → Simpan / Batal** untuk seluruh halaman.
2. **Tanda Tangan Dokumen** — pilih **doc type**, lalu susun baris berurutan: **Label** (diketik bebas, mis. *Dibuat oleh*) + **Penanda tangan** (dipilih dari daftar di Profil) + Hapus; *Tambah tanda tangan*. Doc type tanpa baris = belum diatur.

Prinsip dari user: **tidak kaku, tanpa default**. Aplikasi mana pun yang mencetak membaca data ini dan menyesuaikan diri dengan isinya; kode tidak lagi menentukan berapa slot tanda tangan sebuah dokumen.

## 2. Beda dengan yang sudah ada

| Hal | Sekarang (P362, P411) | Mockup |
| --- | --- | --- |
| Slot tanda tangan | Tetap di kode (`DOCUMENT_SIGNATURES`), satu *Hormat kami* per dokumen | Bebas per doc type: berapa baris dan labelnya diisi user |
| Orang | Satu nama per slot, `sys_setting` | Daftar penanda tangan: nama, gambar; satu orang bisa dipakai banyak dokumen |
| Dokumen | 4 bon penjualan | Semua doc type |
| Gambar | Tidak ada (logo ditunda) | Logo dan gambar tanda tangan (PNG / JPG, maks. 1 MB) |
| Halaman | Profil dan Tanda Tangan keduanya kartu `sys_setting` | Profil memuat daftar penanda tangan; Tanda Tangan Dokumen memasangkan |
| Isian baru | — | Nama dagang, NITKU, Status PKP, Tgl PKP, Logo |

**Yang dibalik dari keputusan lama:** P411 menetapkan *slot = nama saja, caption tetap di format*. Kini label diketik user; jabatan tetap tidak ada dan tidak dicetak, sesuai P411. NITKU (C23, ditunda; usulan per alamat penagihan) di mockup ada di level perusahaan (§6 Q3).

## 3. Rancangan data

Perusahaan tetap satu (P9): isian profil tetap di `sys_setting`. Hanya yang berbentuk daftar atau berkas dapat tabel.

| Tabel baru | Isi |
| --- | --- |
| `sys_file` | `id`, `name`, `mime`, `size`, `bytes` (bytea, maks. 1 MB, PNG / JPG). Dipakai logo dan gambar tanda tangan. Ada di DB karena Vercel tak punya disk; tanpa dependensi baru |
| `sys_signer` | `id`, kode `sgn.NNNN`, `name`, `signature_file_id` (kosong boleh), `status` Active / Inactive, kolom audit. Master: tidak dihapus, hanya dinonaktifkan |
| `sys_doc_signature` | `id`, `doc_type_id` → `sys_doc_type`, `seq`, `label`, `signer_id` → `sys_signer`; unik `(doc_type_id, seq)` |

Kunci `sys_setting` baru: `company_trade_name`, `company_nitku` (22 digit), `company_pkp_status` (PKP / Non-PKP), `company_pkp_date`, `company_logo_file_id`. `company_name` dibaca *Nama legal* di layar (kuncinya tetap, laporan unduhan tidak berubah). Kunci `sign_*_issuer_name` dan `DOCUMENT_SIGNATURES` dibuang.

**Daftar doc type** yang bisa dipilih = baris aktif `sys_doc_type` (sudah ada, satu baris per jenis dokumen), dengan pencarian. Dokumen baru yang kelak punya cetakan langsung bisa dipasangi tanda tangan tanpa mengubah kode.

**Kontrak untuk aplikasi pembaca** (satu fungsi, client-safe untuk bentuknya):
`printHeader(docTypeId)` → `{ name, tradeName, logoUrl, addressLines, contact, city, tax: {npwp, nitku, pkp}, footer, signers: [{ seq, label, name, signatureUrl }] }`. Penanda tangan nonaktif tetap tercetak di dokumen yang memasangkannya sampai diganti user (cetak ulang membaca nilai sekarang, sama seperti P411 pola *a*). Doc type tanpa baris → blok tanda tangan tidak dicetak; tidak ada penolakan. Gambar dilayani `GET /api/files/[id]` di balik login.

## 4. Layar

- **Profil Perusahaan** (`/settings/company`): empat kartu isian yang ada (Identitas, Alamat, Pajak, Dokumen Cetak) ditambah field baru, Logo sebagai unggahan dengan pratinjau; di bawahnya kartu **Tanda Tangan** (tabel + unggah gambar + *Tambah penanda tangan* + Nonaktifkan). Satu *Ubah → Simpan / Batal* untuk semua, satu transaksi, satu entri audit. Mengikuti P312 (baca saja dulu) dan P364 (kartu bertumpuk, bukan tab).
- **Tanda Tangan Dokumen** (`/settings/document-signature`): kiri pilihan doc type (dropdown ber-pencarian, doc type yang sudah diatur ditandai), kanan baris Label + Penanda tangan + Hapus. Penanda tangan dipilih dari yang aktif. Tanpa teks bantuan yang jelas-jelas sudah terbaca (memori *no obvious help text*).
- Izin tetap: `COMPANY_PROFILE_*` (profil dan penanda tangan), `DOCUMENT_SIGNATURE_*` (pemasangan). Tanpa izin baru.

## 5. Langkah

| # | Langkah | Hasil |
| --- | --- | --- |
| 1 | Migrasi `company_profile_signers`: tiga tabel, `DBML/erp.dbml.md`, peta Database (`db:map`); data lama: tiap `sign_*_issuer_name` yang terisi menjadi satu penanda tangan, empat doc type dipasangi baris *Hormat kami*; kunci lama dihapus | Skema + data pindah, tanpa perubahan layar |
| 2 | Kunci profil baru di katalog `system-defaults.ts`; Profil Perusahaan memuat field baru dan Logo (`sys_file`, validasi PNG / JPG ≤ 1 MB di server, `/api/files/[id]`) | Profil lengkap |
| 3 | Kartu Tanda Tangan di Profil: tabel penanda tangan (nama, gambar), unggah gambar, tambah, nonaktifkan, disimpan bersama halaman | Daftar penanda tangan |
| 4 | Halaman Tanda Tangan Dokumen: pilih doc type, baris label + penanda tangan, simpan | Pemasangan bebas |
| 5 | `printHeader(docTypeId)` baru; hapus `DOCUMENT_SIGNATURES`, `documentSigners` dan kunci lama; pemakai (belum ada cetakan) diperbarui; `db:reconcile`: baris memasang penanda tangan yang ada, `seq` berurutan; tes: simpan / batal, unik `seq`, tolak berkas > 1 MB atau bukan gambar, doc type kosong; catat P412 di `Claude-ERP.md` §12, status §1.5, §17 | Selesai, terdokumentasi |

Tiap langkah: `npm run build`, `lint`, `test`, dan dicoba di browser sebelum dilaporkan selesai.

## 6. Pertanyaan terbuka

| # | Pertanyaan | Rekomendasi |
| --- | --- | --- |
| Q1 | Jabatan | **Dijawab user: tanpa jabatan** |
| Q2 | Gambar disimpan di database (bytea ≤ 1 MB) atau di penyimpanan berkas luar | Database: tanpa layanan dan dependensi baru, cukup untuk dua jenis gambar kecil |
| Q3 | NITKU | **Dijawab user: satu alamat, satu perusahaan**, jadi NITKU satu per perusahaan |
| Q4 | Penanda tangan yang dinonaktifkan tapi masih terpasang di doc type | Tetap tercetak sampai diganti; layar menandainya *Nonaktif* |
| Q5 | Apakah pemasangan tanda tangan juga ada pada Dokumen Produksi (aplikasi Produksi) | Tidak sekarang; Produksi membaca lewat tabel `connect_` bila perlu |

## 7. Tidak dikerjakan

Cetakan dokumennya sendiri (tetap di rencana `Print-Setup-Plan.md`), riwayat nama penanda tangan per tanggal cetak, tanda tangan elektronik bersertifikat, banyak perusahaan.
