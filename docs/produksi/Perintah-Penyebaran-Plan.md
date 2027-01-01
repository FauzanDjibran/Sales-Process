# Rencana Perintah Penyebaran dan Transfer Line

> **Status:** disetujui user 31/12/2026 (P437); **dibangun seluruhnya** 01/01/2027.
> **Mengubah** `Alur-Line-Produksi-Plan.md` §6 (P433) pada cara Transfer Line diisi. Nomor, partai, Job dan nilai tidak berubah.
> **Contoh form:** `walet/11.04 PLANNING PRODUKSI.xlsx`, sheet *PLANNING PENYEBARAN JBG*.
> **Di luar cakupan:** timbangan dan toleransinya, planning Cleaning, Moulding dan Packing, hubungan ke Sales Order.

## 1. Prinsip

PPIC menentukan **barang apa, berapa, dibagi ke berapa kotak, untuk line mana, tanggal berapa**. Penyebaran hanya memilih No. Stok untuk memenuhinya.

| Istilah | Arti |
| --- | --- |
| Planning Penyebaran | Satu form PPIC untuk satu periode, berisi banyak perintah |
| Perintah | Satu tanggal, satu line tujuan. **Satu perintah = satu Transfer Line = satu partai.** Dua perintah di hari yang sama = dua partai |
| Kotak | Satu barang dan qty-nya. **Satu kotak = satu No. Stok baru = satu No. Job** |

## 2. Contoh

Planning 22–30 November, perintah Senin 23/11 ke Reguler:

| Kotak | Diminta PPIC | Diisi Penyebaran | Hasil |
| --- | --- | --- | --- |
| 1 | Barang A 500 | S-01 300 + S-02 200 | S-11, Job 1 |
| 2 | Barang A 500 | S-02 500 | S-12, Job 2 |
| 3 | Barang A 300 | S-02 100 + S-03 200 | S-13, Job 3 |

Bila PPIC menulis satu kotak A 1.300, hasilnya satu No. Stok dan satu Job.

## 3. Aturan

1. PPIC menyebut barang dan gramnya langsung. Persentase campuran dan Jenis Barang (S-MK, C-MK) tidak dicatat. *PT-3-PB/KR Panjang* dan *Pendek* adalah dua barang.
2. Tanggal boleh kosong.
3. Perintah boleh dirilis walaupun stok belum cukup. Transfer Line baru bisa dikerjakan setelah stok **semua** kotaknya cukup.
4. Tiap kotak harus **pas**. Semua kotak dikirim sekali jalan, tidak pernah sebagian.
5. Penyebaran tidak bisa menambah, menghapus, memecah atau mengubah kotak, dan tidak bisa membuat perintah.
6. Pemenuhan hanya melihat jenis. No. Stok dari partai asal mana pun boleh dicampur dalam satu kotak; satu No. Stok boleh mengisi beberapa kotak. Partai dan No. Stok asal dicatat sebagai jejak.
7. **Transfer Line tidak bisa dibuat tanpa perintah.**
8. Perintah salah dan belum dikirim: PPIC **menutupnya** dengan alasan, lalu menambah perintah baru di form yang sama. Hari lain tidak terganggu.
9. Sudah dikirim: dokumen tetap. Barang diterima, lalu keluar lewat BSTB Pengeluaran.

## 4. Alur dan status

| Objek | Status |
| --- | --- |
| Planning | Draft → Dirilis. Draft bisa diubah dan dibatalkan; sesudah dirilis perintahnya terkunci |
| Perintah | *Stok belum cukup* / *Siap* (dihitung) → Dikirim → Diterima, atau Ditutup |

Unit tujuan adalah unit pertama routing aktif line tujuan, dibaca saat Kirim. Beda workstation: Dalam Perjalanan sampai unit itu menekan Terima, seperti sekarang.

**Hitungan stok:** saldo Stand By unit asal per barang, dikurangi kebutuhan perintah terbuka yang tanggalnya lebih awal. Contoh: stok A 1.500; Senin butuh 1.300 (siap), Rabu butuh 700 (kurang 500). Ini hitungan di layar, bukan kuncian stok. Barang BJL tidak dihitung.

## 5. Layar

| Layar | Isi |
| --- | --- |
| **Planning Penyebaran** (menu baru, Produksi › Dokumen) | Header: Periode dari–sampai, Unit asal, Catatan. Paling lama 31 hari. Tabel per tanggal: line tujuan dan unit tujuannya, barang, kotak-kotak, total. Rekap per barang: diminta, stok, kurang |
| **Pemenuhan** (tab di Planning yang sudah dirilis) | Per perintah: rencana, aktual, pencapaian %, tanggal kirim, terlambat, nomor Transfer Line; kolom Analisa dan Solusi diketik PPIC. Rekap per barang dan total |
| **Transfer Line** | Daftarnya memuat perintah yang menunggu dan yang sudah dikirim. Membuka perintah menampilkan kotaknya terkunci; klik kotak memilih No. Stok barang itu saja. Kirim aktif bila semua kotak pas |
| **Workspace Penyebaran**, Stand By | Tombol Transfer Line membuka daftar perintah unit itu. Baris Stand By tidak lagi membuka Transfer Line kosong |

Pencapaian = qty terkirim ÷ qty diminta seluruh form, perintah yang ditutup ikut dihitung sebagai rencana. Target Excel 90%–110% dibaca dari angka ini; tiap perintah sendiri selalu pas. Persentase dibulatkan ke bawah satu desimal, sehingga 100% selalu berarti semuanya. Barang berbeda satuan dijumlahkan terpisah. Analisa dan Solusi memakai izin ubah planning, boleh diisi untuk perintah yang dikirim, ditutup atau masih menunggu, dan boleh diubah lagi; tiap pengisian tercatat di Riwayat.

## 6. Data

Semua di aplikasi Produksi, sehingga tidak perlu tabel `connect_` baru.

| Tabel | Kolom utama |
| --- | --- |
| `prd_spread_plan` | `plan_no` (`PPY_<unit>_<ddmmyy>_<NNNNN>`), `date_from`, `date_to`, `from_unit_id`, `status`, `status_reason`, `note` |
| `prd_spread_order` | `spread_plan_id`, `seq`, `order_date`, `to_line_id`, `closed_at`, `closed_by`, `status_reason`, `analysis`, `solution` |
| `prd_spread_box` | `spread_order_id`, `box_no`, `item_id`, `base_qty` |
| `prd_line_transfer` | + `spread_order_id`, unik: satu perintah satu Transfer Line |
| `prd_line_transfer_line` | + `spread_box_id`, unik; `item_id` dan `base_qty` sama dengan kotaknya |

Dikirim dan Diterima dibaca dari Transfer Line-nya, tidak disimpan dua kali. `spread_order_id` boleh kosong hanya untuk Transfer Line yang dibuat sebelum perubahan ini, sehingga data lama tidak perlu dihapus.

**Izin baru:** `SPREAD_PLAN_VIEW`, `_CREATE`, `_EDIT`, `_RELEASE`, `_CLOSE`. Mengisi dan mengirim tetap `PRODUCTION_TRANSFER_CREATE`. Migrasi memberi izin buat, ubah, rilis dan tutup hanya ke Administrator, dan izin lihat ke role yang bisa melihat Transfer Line; role PPIC diatur user.

## 7. Langkah

| # | Langkah | Selesai bila |
| --- | --- | --- |
| 1 ✅ 31/12/2026 | Skema, izin, DBML, Planning Penyebaran: buat, ubah, rilis, tambah perintah, tutup | Perintah terkunci setelah rilis; penutupan ditolak setelah dikirim |
| 2 ✅ 31/12/2026 | Transfer Line dari perintah; Workspace | Tanpa perintah, kurang, lebih, atau jenis lain ditolak server; contoh §2 menghasilkan 3 Job dan 1 partai |
| 3 ✅ 01/01/2027 | Pemenuhan: aktual, persentase, Analisa, Solusi | Angkanya sama dengan Transfer Line |
| 4 ✅ 01/01/2027 | `db:reconcile`, tes, dan script simulasi memakai perintah; uji layar; `Produksi Walet (Real).md` dan `Claude-ERP.md` | Semua lolos |

Script dan tes yang mengirim Transfer Line sudah membuat perintahnya dulu lewat `scripts/lib/spread-order.ts` (langkah 2); `reset-production-data` ikut menghapus Planning Penyebaran. Langkah 4 menambah dua pemeriksaan `db:reconcile`, tes yang membuktikan keduanya menangkap data yang dirusak, dan `Script Penjelasan/Produksi/15`. `db:seed-walet-ledger` dan `db:simulate-walet` dijalankan penuh di database sementara; yang pertama menemukan nomor No. Stok campuran rusak (`…00NaN`) bila turunan hasil grading-nya lahir di hari yang sama, sudah diperbaiki di `nextDailyNumber`.

## 8. Keputusan kecil (user, 31/12/2026: mulai tanpa koreksi)

| # | Hal | Keputusan |
| --- | --- | --- |
| PY-1 | Perintah dikerjakan sebelum tanggalnya | Boleh, asal stok untuk perintah yang lebih awal tetap cukup; di tanggal yang sama, yang dibuat lebih dulu didahulukan |
| PY-2 | Perintah lewat tanggal | Tetap bisa dikerjakan, tampil *Terlambat* |
| PY-3 | Hari libur | PPIC mengosongkan tanggalnya; kalender libur menyusul |
| PY-4 | Satu Planning untuk satu unit asal | Ya |

## 9. Hubungan dengan rencana Perintah Produksi (P325, belum dibangun)

Perintah ini menjadi gerbang 2 rencana itu dan bagian Penyebaran dari Planning Produksi-nya. Bila Perintah Produksi dibangun, perintah di sini menunjuk nomornya. Dua hal berbeda dari P325 dan mengikuti pembahasan ini: qty harus pas (OD-5 membolehkan gram tahap kurang), dan perintah belum menunjuk Sales Order.

Line SMK belum punya routing, jadi belum bisa menjadi line tujuan.
