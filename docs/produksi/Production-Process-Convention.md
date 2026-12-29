# Konvensi Dokumen Proses Produksi

> **Status:** **disetujui user 08/12/2026** (P376, W165; K1–K6 seperti direkomendasikan). Dipakai untuk setiap proses produksi, yang baru maupun yang disesuaikan.
> Catatan user: **Packing tidak punya Partai di header**, karena di proses ini barang antar partai boleh tercampur.
> Tujuannya: setiap proses produksi — Grading, Assign, Cabut, QC Check, Mixing, Job Order, Packing, dan proses berikutnya — **terasa sama** bagi operator, meski isi pekerjaannya berbeda.
> Dasar: kode per 08/12/2026, `Moulding-Packing-Plan.md` (P374, P375), P275, P285, P286, P307, P367, P368, P370, P371.

## 1. Temuan: apa yang sekarang berbeda

| | Grading | Assign | Cabut | QC Check | Job Order (sekarang) | Kotak (sekarang) | Mixing (plan) | Job Order (plan) | Packing (plan) |
|---|---|---|---|---|---|---|---|---|---|
| Nomor | `NG_` | `ASG_` | `CBT_` | `QCK_` | `JOD_` | `ASM_` | `MIX_` | `JOD_` | `PCK_` |
| Siklus | Draft → Posting | Draft → Posting | Mulai → Selesai | Draft → Posting | Posting langsung | Tutup Kotak langsung | Draft → Posting | Posting → Selesai per baris | Draft → Posting |
| Header | Tgl · Unit · Partai · Catatan | sama, **tanpa tab** | + Tipe | sama | sama, **tanpa tab** | Nama Jual · BoM · Partai Sumber | sama | sama | **tanpa Partai** |
| Baris | 1 input (Job), output di popup | 1 Job | 1 Job | 1 Job | keranjang No. Stok → *Buat Job* | keping hasil scan | Input & Output terpisah | 1 output, input di modal | 1 barang jadi, input di modal |
| Karyawan | tab, opsional | per baris | per baris (Single) / tab (Team) | tab *Pemeriksa* | — | — | tab, opsional | per baris | — |
| Bahan Penolong | tab | ada, **di form utama** | — | — | — | per BoM | tab | — | tab |
| Ringkasan Qty | ada | — | — | — | — | — | ada | — | ada |
| Selesai → *Buat Lagi* | ada | **tidak** | ada | **tidak** | **tidak** | ada | ? | ? | ? |
| Tombol Workspace | *Buat Grading* | ***Catat** Assign* | *Mulai Cabut* | *QC Check* | *Buat Job Order* | *Buat **Kotak*** | *Buat Mixing* | *Buat Job Order* | *Buat Packing* |
| Mulai → kata tombol | — | — | *Mulai* | — | — | — | — | ***Posting*** | — |

Inti temuannya:
1. **Dua jenis kerja tercampur tanpa nama.** Sebagian dokumen *mencatat hasil yang sudah jadi* (Grading, Assign, QC), sebagian *mengendalikan pekerjaan yang sedang berjalan* (Cabut, Job Order plan). Kata tombolnya berbeda-beda: Posting, Mulai, Tutup Kotak.
2. **Bentuk baris ada empat** dan tidak ada aturan kapan memakai yang mana.
3. **Template P368 baru dipakai sebagian**: Assign dan Job Order sekarang belum ber-tab. *(Diselesaikan P380, 09/12/2026: semua dokumen proses kini memakai anatomi §3.)*
4. **Karyawan ada di tiga tempat** tanpa aturan.
5. **Penutup form tidak seragam**: ada yang memberi *Buat Lagi*, ada yang tidak.

## 2. Dua pola dokumen

Setiap proses masuk **salah satu** pola. Pola menentukan siklus, kata tombol, status dan register.

| | **Pola A — Dokumen Hasil** | **Pola B — Dokumen Kerja** |
|---|---|---|
| Untuk | Pekerjaan yang dicatat **setelah** hasilnya diketahui (ditimbang, dipilah, diperiksa) | Pekerjaan yang **berlangsung lama** dan dipegang orang, dari mulai sampai selesai |
| Proses | Grading, Assign, QC Check, Mixing, Packing | Cabut, Job Order |
| Siklus | **Draft → Posting → Diposting**; *Batalkan* hanya Draft | **Mulai → Sedang Dikerjakan → Selesai**, per baris; tanpa Draft, tanpa Batal (salah → QC Balik, P367) |
| Tombol form | *Simpan* · *Posting* (P286) | *Mulai <Proses>* |
| Konfirmasi | "Posting <Dokumen>?" | "Mulai <Proses>?" |
| Selesai per baris | — | *Selesai* di halaman dokumen; *Selesaikan (n)* di Workspace |
| Status dokumen | Draft · Diposting · Dibatalkan | **diturunkan dari baris**: Berjalan · Selesai |
| Tab register | Draft · Diposting · Dibatalkan · Semua | Berjalan · Selesai · Semua |
| Biaya Unit (P370) | saat Posting, bila proses pertama | saat **Selesai**, bila proses pertama |
| Silsilah & No. Stok baru | saat Posting | saat Mulai (identitas lahir begitu kerja dimulai, mis. label `JO_…`); Selesai tidak mengubah gram, nilai atau No. Stok |

**Aturan pilih pola:** bila barang **menunggu di proses sambil dipegang seseorang** dan harus kelihatan "sedang dikerjakan siapa", pakai Pola B. Selain itu Pola A.

## 3. Anatomi form (semua pola)

```
Breadcrumb   Produksi / Workspace Unit / <Unit> / <Dokumen>      (dari Workspace)
             Dokumen / <Register> / <Nomor>                       (dari register)
Header       Tanggal · Unit · Partai · [satu field penentu] · Catatan
Tab 1        <nama proses>        ← baris pekerjaan
Tab 2        Bahan Penolong       ← bila proses memakainya
Tab 3        Karyawan / Pemeriksa ← bila orangnya milik seluruh dokumen
Bawah tab    Ringkasan Qty        ← bila proses mengubah qty atau No. Stok
Riwayat
```

- **Header** selalu Tanggal · Unit · Partai · Catatan. Boleh **satu** field tambahan yang menentukan bentuk form (Tipe di Cabut, Tujuan di Push/BSTB). Tidak ada field lain di header.
- **Partai di header** bila dokumen satu partai. **Dihilangkan** hanya di proses sesudah checkpoint terakhir yang boleh mencampur partai (Packing); partai hasil = partai input bila satu, kosong bila campuran.
- **Tab pertama dinamai menurut prosesnya** (*Grading*, *Assign*, *Cabut*, *QC*, *Mixing*, *Job Order*, *Packing*), bukan "Input". Mixing satu-satunya yang punya dua tab baris (*Input*, *Output*), karena keduanya tidak berhubungan per baris (§4).
- **Selalu ada tab**, juga bila hanya satu (P308 T2).
- **Penutup Pola A dan B sama**: setelah Posting/Mulai muncul dialog ***Buat Lagi* / *Selesai***. *Selesai* kembali ke tab Unit (dari Workspace) atau register (dari register).
- **Tanpa harga dan journal** di layar (P275).

## 4. Baris dan kolam: satu aturan

**Satu baris = satu kolam = satu kelompok silsilah.** Baris adalah satuan yang bisa ditelusuri: hasil sebuah baris hanya ditautkan ke input baris itu, dan nilainya hanya dibagi di dalam baris itu (`shareModal`, P370).

Bentuk baris dipilih menurut **sisi mana yang banyak**:

| Bentuk | Kapan | Barisnya | Modal (klik baris) | Proses |
|---|---|---|---|---|
| **1 input → banyak output** | barang dipecah | satu Job / No. Stok input | **timbangan**: Jenis tetap terpilih, gram, Enter | Grading |
| **banyak input → 1 output** | barang disatukan | satu output | **baris input** (P285) | Job Order, Packing |
| **1 → 1, tanpa transformasi** | barang hanya dikerjakan | satu Job / No. Stok | — (karyawan / keputusan langsung di baris) | Assign, Cabut, QC Check |
| **dokumen = satu kolam** | barang tercampur, tak bisa dipisah per baris | tab Input dan tab Output | timbangan di tab Output | Mixing |

Aturan yang sama di semua bentuk:
- **Input selalu lewat baris input** (P285): pilih atau scan, Job utuh, No. Stok tanpa Job boleh sebagian (W96). Tidak ada field scan sendiri.
- **Input selalu diambil dari proses dokumen itu**, yaitu barang yang sudah masuk lewat Mulai Proses (P367).
- **Gram hasil tidak melebihi gram input**, per kolam, dicek saat Posting (P307).
- **BJL** bernilai 0, gramnya tetap dihitung; kolam yang semua outputnya BJL masuk Beban Pemusnahan (W32, P370).
- **Ringkasan Qty** selalu Diambil · Output · Susut, per baris dan total, dalam qty satuan dasar (P377).

## 5. Identitas: No. Stok dan No. Job

> **Diperbarui P433** (`Alur-Line-Produksi-Plan.md` §2, §4): No. Job bertahan di Grading dan tidak pernah dipecah; No. Partai lahir di Production Receipt dan Transfer Line, lepas hanya di Mixing ujung line Persiapan; barang campuran (Mixing, Job Order, Transfer Line) bernomor seri baru `S_<unit>_<ddmmyy>_<NNNNN>`; BJL tanpa Partai dan Job. Bila tabel di bawah berbeda, yang di dokumen itu berlaku.

| Kejadian | No. Stok hasil | No. Job hasil |
|---|---|---|
| Barang dipecah (Grading) | `<induk>-<n>` | tetap (P433) |
| Barang dicampur (Mixing) | `<input bergram terbesar>-<n>` | **lepas** |
| Barang disatukan jadi satu target (Job Order) | `<input bergram terbesar>-<n>` | **baru** |
| Barang jadi produk baru (Packing) | **seri baru** `PCK-<ddmmyy>-<nnn>` | **lepas**; diberi Push berikutnya (W92) |
| Tanpa transformasi (Assign, Cabut, QC) | tetap | tetap |

Aturan singkat: **No. Stok mengikuti induknya**, kecuali hasilnya produk lain (seri baru). **No. Job lepas setiap barang tercampur** dan lahir lagi saat dipindah (W92) atau saat Job Order.

**Nomor dokumen:** `<KODE 3 huruf>_<unit>_<ddmmyy>_<NNNNN>`. `NG_` (No. Grading) tetap dua huruf karena namanya sudah dicetak dan dikenal di lapangan.

## 6. Orang

| Siapa | Tempat | Proses |
|---|---|---|
| **Satu orang memegang satu baris** (upah per hasil, tanggung jawab per Job) | kolom **wajib** di baris | Assign, Cabut Single, Job Order |
| **Satu regu mengerjakan seluruh dokumen** | tab **Karyawan**, boleh lebih dari satu | Grading, Mixing, Cabut Team |
| **Pemeriksa** | tab **Pemeriksa** (pola tab Karyawan) | QC Check |
| Tidak dicatat | — | Packing (sampai dibutuhkan) |

Satu proses memakai **satu** tempat. Cabut satu-satunya yang punya dua, dipilih lewat field penentu *Tipe*.

## 7. Bahan Penolong dan biaya

- Bahan Penolong **milik dokumen**, satu tab, dibagi ke kolam menurut gram (P370). Tidak ada lagi bahan penolong per BoM atau di form utama.
- **Biaya Unit** sekali, di proses pertama Unit (P370): Pola A saat Posting, Pola B saat Selesai.
- Nilai dan journal dikirim lewat `ProductionPosted` (P318); Produksi tidak menulis journal.

## 8. Workspace dan register

- **Satu aksi utama per tab proses** (P285): Pola A ***Buat <Dokumen>***, Pola B ***Mulai <Proses>***, ditambah *Selesaikan (n)* pada baris Pola B yang sedang dikerjakan. Persiapan: *Mulai Proses*. QC Check: *QC Check*. Stand By: *Kirim*.
- **Klik baris** membuka dokumen proses itu dengan baris tersebut sudah terisi.
- **Register**: tab status sesuai pola (§2); kolom Nomor · Status · Tanggal · Unit · Partai · Baris · Gram; tombol *Buat <Dokumen>*; tanpa kolom rupiah (P275).

## 9. Kartu identitas proses (untuk proses baru)

Setiap proses baru diisi kartu ini sebelum dibangun. Bila sebuah jawaban keluar dari pilihan di atas, itu harus jadi keputusan user.

| Pertanyaan | Pilihan |
|---|---|
| Pola | A Hasil · B Kerja |
| Bentuk baris | 1→banyak · banyak→1 · 1→1 · satu kolam |
| Partai di header | ya · tidak (sesudah checkpoint terakhir) |
| No. Stok hasil | tetap · `<induk>-<n>` · seri baru |
| No. Job hasil | tetap · lepas · baru |
| Orang | per baris · tab Karyawan · tidak dicatat |
| Bahan Penolong | ya · tidak |
| Biaya Unit | ikut aturan P370 (selalu) |
| Ke mana hasilnya | proses berikutnya · QC Check · Stand By |

Kartu proses yang ada:

| Proses | Pola | Baris | Partai | No. Stok | No. Job | Orang | BP |
|---|---|---|---|---|---|---|---|
| Grading | A | 1→banyak | ya | `<induk>-<n>` | tetap | tab | ya |
| Assign | A | 1→1 | ya | tetap | tetap | per baris | ya |
| Cabut | B | 1→1 | ya | tetap | tetap | per baris / tab (Tipe) | — |
| QC Check | A | 1→1 | ya | tetap | tetap | tab Pemeriksa | — |
| Mixing | A | satu kolam | ya | `<terbesar>-<n>` | lepas | tab | ya |
| Job Order | B | banyak→1 | ya | `<terbesar>-<n>` | baru | per baris | — |
| Packing | A | banyak→1 | **tidak** | seri baru | lepas | — | ya |

## 10. Yang perlu disesuaikan bila konvensi ini disetujui

**Di `Moulding-Packing-Plan.md` (belum dibangun, jadi murah):**
1. **Job Order**: tombol *Mulai Job Order*, bukan *Posting*; status register Berjalan · Selesai · Semua; tetap ber-tab (*Job Order*); dialog *Buat Lagi* / *Selesai*.
2. **Packing**: tab pertama bernama ***Packing***, bukan *Input* (barisnya barang jadi).
3. **Mixing**: tidak berubah (sudah Pola A, satu kolam, dua tab baris).

**Di yang sudah dibangun (langkah terpisah, setelah Moulding dan Packing):**
4. **Assign** memakai template: tab *Assign* dan *Bahan Penolong*; Ringkasan Qty tidak perlu (qty tetap).
5. **Assign dan QC Check** mendapat dialog *Buat Lagi* / *Selesai*.
6. Tombol Workspace *Catat Assign* → ***Buat Assign***.
7. **Cabut**: periksa status `Cancelled` di `PrdCleaningStatus`, yang tidak lagi dipakai sejak Batal Mulai dihapus (P367); hapus bila memang tak terpakai.
8. **Kotak** dan Job Order lama hilang dengan sendirinya oleh P374 / P375.

## 11. Keputusan (disetujui 08/12/2026)

| # | Pertanyaan | Rekomendasi |
|---|---|---|
| K1 | Setujui dua pola, Hasil (A) dan Kerja (B)? | Ya |
| K2 | Job Order memakai kata *Mulai*, bukan *Posting*? | Ya, supaya sama dengan Cabut |
| K3 | Tab pertama dinamai menurut prosesnya (Packing: tab *Packing*)? | Ya |
| K4 | Aturan orang di §6 (per baris / tab regu)? | Ya |
| K5 | Penyesuaian 4–7 di bangunan lama dikerjakan setelah Moulding dan Packing? | Ya |
| K6 | Konvensi ini dijadikan bagian tetap (P baru + W di `Produksi Walet (Real).md`) dan dipakai untuk setiap proses baru? | Ya |

Semua dijawab **Ya**. Butir 1–2 §10 sudah diterapkan ke `Moulding-Packing-Plan.md`; butir 4–7 dikerjakan setelah Moulding dan Packing.
