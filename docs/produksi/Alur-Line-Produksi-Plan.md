# Rencana Alur Line Produksi: Persiapan, Transfer Line, Reguler

> **Status:** konsep disetujui user 29/12/2026, **dibangun 29/12/2026** (P433, W173). Mencakup Stock Issue sampai Barcoding.
> **Menggantikan** `Line-Awal-Plan.md` (P430) pada kelahiran partai, cara keluar dari line awal, dan bahan penolong. Aturan kategori line, satu routing aktif, dan `line_id` di bucket dari P430 tetap.
> **Di luar cakupan:** Packing, bahan penolong, proses lanjutan gagal QC di Moulding, proses khusus Barcoding, urutan unit Indomie dan SMK, closing.

## 1. Prinsip

**Satu No. Job adalah satu wadah.** Isinya boleh berubah jenis, wadahnya tidak pernah dipecah. Wadah berakhir hanya saat isinya dituang ke Mixing.

| Identitas | Menjawab | Sifat |
| --- | --- | --- |
| No. Partai | kelompok mana | batas pencampuran |
| No. Job | wadah mana | selalu utuh |
| No. Stok | barang apa dan berapa | satu nomor satu jenis |

Barang ber-Job selalu utuh. Barang tanpa Job boleh diambil sebagian.

## 2. Kejadian

| Kejadian | Jenis | Qty | No. Stok | Job | Partai |
| --- | --- | --- | --- | --- | --- |
| Masuk (Production Receipt) | tetap | tetap | tetap | — | lahir |
| Assign, Cabut, QC | tetap | tetap | tetap | tetap | tetap |
| Grading | bisa berubah | ≤ masuk | induk + `-n` | tetap | tetap |
| Mixing | bisa berubah | ≤ masuk | seri baru | hilang | tetap; hilang di unit terakhir line Persiapan |
| Job Order | bebas, boleh beda jenis | dijumlah | seri baru | baru | tetap |
| Transfer Line | harus sama | dijumlah | seri baru | baru | baru |
| Kirim, punya Job | tetap | tetap | tetap | tetap | tetap |
| Kirim, tanpa Job | tetap | tetap | tetap | baru, satu per ambilan | tetap |

**BJL** begitu muncul dari Grading atau Mixing langsung ke Stand By, tanpa Job dan QC, bernilai 0; No. Partai-nya tetap dicatat (P436). Tidak bisa dikirim ke unit lain; hanya keluar lewat BSTB Pengeluaran. Item BJL tidak bisa masuk produksi sebagai bahan.

## 3. Alur

| Workstation | Unit | Proses | QC |
| --- | --- | --- | --- |
| Bahan Baku & PPIC | UGH Grading Halus | Grading | Ya |
| | UPC Pre Cleaning | Grading | Ya |
| | UPY Penyebaran | Mixing | — |
| *Transfer Line* | | | |
| Cleaning | UPW Pre Wash | Assign | Ya |
| | UCL Cleaning | Cabut | Ya |
| | UC1 CCP-1, USR Sortir | Assign | — |
| Moulding | UDA Dry A · checkpoint | Grading | Ya |
| | UMD Moulding | Mixing › Job Order › Assign | Ya |
| | UDB Dry B | Mixing | Ya |
| WIP Packing | UWP Wrapping | Assign | Ya |
| | UBC Barcoding · checkpoint | Grading | Ya |

Satu workstation: langsung ke Persiapan unit tujuan. Beda workstation: dikirim, lalu diterima.

## 4. Nomor

| Identitas | Format |
| --- | --- |
| No. Stok hasil Mixing, Job Order, Transfer Line | `S_<unit>_<ddmmyy>_<NNNNN>` |
| No. Stok hasil Grading | induk + `-n` |
| No. Partai awal | No. Stok yang masuk; masuk lagi: `<No. Stok>/2`, `/3` |
| No. Partai dari Transfer Line | `P_<unit>_<ddmmyy>_<NNNNN>` |
| No. Job | `<unit>_<ddmmyy>_<NNNNN>` (tetap) |
| Dokumen Transfer Line | `TRL_<unit>_<ddmmyy>_<NNNNN>` |

Label unit adalah unit tempat nomor itu lahir.

## 5. Titik yang disesuaikan

| # | Titik | Sekarang | Sesudah |
| --- | --- | --- | --- |
| 1 | `prd_line` + salinan | tanpa kategori | `line_type`: `Start` (Persiapan) / `Main` (Lanjutan); terkunci setelah dipakai |
| 2 | Routing | UGH … UP5 dengan tanda *Buat Partai* | tanda dihapus; Persiapan UGH-UPC-UPY, line lanjutan mulai UPW |
| 3 | Aturan routing | dihitung dari tanda | line Persiapan: tanpa checkpoint, Job Order dan Packing, dan proses terakhirnya Mixing |
| 4 | Routing aktif | satu per line | tetap, tidak berubah |
| 5 | Stock Issue Bahan ke Produksi | semua line | hanya line Persiapan; Unit terisi otomatis dari routing-nya; menolak Item BJL |
| 6 | `prd_balance`, `prd_ledger` | Line dari stempel No. Stok | `line_id` di bucket; `prd_tracking_info` dihapus |
| 7 | Production Receipt | melahirkan Job | melahirkan Partai, tanpa Job |
| 8 | Mulai Proses | memberi Job ke barang tanpa Job | tidak pernah |
| 9 | Grading | melepas Job | mempertahankan Job; BJL ke Stand By |
| 10 | Mixing | nomor dari induk | seri baru; partai lepas di ujung line Persiapan |
| 11 | Job Order | nomor dari induk | seri baru; hasil BJL ditolak |
| 12 | Push / BSTB | melahirkan partai (*BSTB Penyebaran*) | hanya memindahkan barang berpartai; menolak BJL |
| 13 | Transfer Line | tidak ada | dokumen dan menu baru `prd_line_transfer(_line, _input)` |
| 14 | Packing | mengambil Job utuh | mengambil per No. Stok, karena Job kini bertahan sampai Barcoding |
| 15 | Workspace | satu baris per Job | satu baris per No. Stok: Partai, Job, No. Stok, Item, Qty |
| 16 | Unit | UPC Assign, UPY dan UDB Grading, UML | UPC Grading, UPY dan UDB Mixing, UML menjadi UMD |
| 17 | `db:reconcile` | cek stempel dan BSTB Penyebaran | cek Line, Partai, Job, BJL dan Transfer Line |

Bahan penolong tidak berubah: tetap milik Unit, tanpa line (`line_id` kosong).

## 6. Transfer Line

> Sejak P437, Transfer Line hanya mengisi perintah PPIC: line tujuan, barang dan qty tiap baris datang dari perintahnya (`Perintah-Penyebaran-Plan.md`).

- Dibuat dari Stand By unit terakhir line Persiapan. Header: Tanggal, Unit asal, **Line Tujuan**, Catatan.
- User menambah baris kosong, lalu memasukkan No. Stok ke dalamnya, boleh sebagian. Satu baris = satu jenis = satu No. Stok baru = satu No. Job. Baris berisi satu No. Stok tetap mendapat nomor baru.
- Satu dokumen = satu partai baru, mengikuti routing aktif line tujuan. Barang dari beberapa partai awal boleh bergabung di sini.
- Tanpa Draft dan tidak bisa dibatalkan. Semua nomor lahir saat **Kirim**. Konfirmasinya merangkum tiap baris.
- Beda workstation: Dalam Perjalanan sampai unit pertama line tujuan menekan Terima. Satu workstation: langsung diterima.
- Nilai dijumlah, tanpa biaya Unit dan tanpa jurnal.

## 7. Data dan migrasi

- Migrasi **menolak** database yang masih memiliki buku produksi (`prd_ledger`). Tidak ada data yang dihapus oleh migrasi.
- Line Persiapan dibuat dari langkah sampai *Buat Partai* di routing aktif, lalu langkah itu dilepas dari routing line lanjutan.
- `db:seed-production` menulis proses Unit, line dan routing baru.
- Neon: bila ada data produksi, daftarnya ditunjukkan dan persetujuan diminta sebelum dibersihkan.

## 8. Langkah

| # | Langkah | Status |
| --- | --- | --- |
| 1 | Skema, migrasi, master, seed | selesai 29/12/2026 (P433) |
| 2 | Buku produksi | selesai 29/12/2026 (P433) |
| 3 | Stock Issue dan Production Receipt | selesai 29/12/2026 (P433) |
| 4 | Grading, Mixing, Job Order, Packing | selesai 29/12/2026 (P433) |
| 5 | Kirim dan Transfer Line | selesai 29/12/2026 (P433) |
| 6 | Workspace dan laporan | selesai 29/12/2026 (P433) |
| 7 | `db:reconcile`, tes, uji layar | selesai 29/12/2026 (P433) |
| 8 | Neon | selesai 29/12/2026: data produksi lama dihapus atas persetujuan user, lalu migrasi dan seed |

## 9. Ditahan

**HPP per line** (user, 29/12/2026): nilai pindah dari line Persiapan ke line lanjutan tanpa jurnal, jadi cara menghitung HPP per line di closing dibahas nanti bersama user.
