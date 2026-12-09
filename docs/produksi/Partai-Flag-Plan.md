# Rencana Buat Partai sebagai Tanda di Routing

> **Status:** disetujui user 09/12/2026, **dibangun 09/12/2026** (P379, W168). Langkah 1–7 selesai; `Script Penjelasan/Produksi` belum diperbarui.
> Melanjutkan P378 (`Line-Rate-Plan.md`). Akan membalik P347 / P353 bagian "segmen sebelum partai adalah routing tanpa Line".

## 1. Keputusan user (09/12/2026)

1. **Satu Line, satu routing.** Routing segmen sebelum partai (routing tanpa Line) dihapus. Setiap routing Line memuat seluruh jalurnya dari Unit pertama, misalnya Reguler: UGH → UPC → UPY → UPW → … → UP5.
2. **Buat Partai adalah tanda (boolean) pada langkah routing**, sama seperti Checkpoint. Barang di Unit sebelum langkah itu, dan di Unit itu sendiri, belum punya partai.
3. **Barang yang keluar dari Unit bertanda menuju Unit berikutnya menjadi satu partai.**
   - Jika keluar lewat **Push** (Workstation sama), partai lahir saat Push diposting.
   - Jika keluar lewat **BSTB** (Workstation lain), partai lahir saat Unit tujuan menekan Terima, seperti BSTB Penyebaran sekarang.
4. **Paling banyak satu tanda per routing.** Routing tanpa tanda berarti barangnya tidak pernah punya partai.
5. **Awal routing boleh berbeda antar Line.** Tidak ada aturan bahwa Unit sebelum partai harus sama di semua Line.

## 2. Akibatnya

| Bagian | Sekarang (P353, P378) | Sesudah |
| --- | --- | --- |
| Routing | Satu segmen aktif tanpa Line, ditambah satu routing aktif per Line | Hanya routing per Line (`prd_routing.line_id` wajib), satu yang aktif per Line |
| Langkah routing | `is_checkpoint`, `is_skippable` | Ditambah **`forms_partai`** (*Buat Partai*) |
| Stempel No. Stok | Line, routing segmen, routing Line | **Line dan satu routing** (`line_routing_id` dihapus) |
| Unit pertama Stock Issue | Langkah pertama segmen | Langkah pertama **routing Line yang dipilih** di header Stock Issue |
| Lahir partai | Hanya BSTB dari akhir segmen (`BstbPartai`) | Push atau BSTB yang keluar dari Unit bertanda. Partai menyalin Line dan routing dari stempel |
| Unit berikutnya | Akhir segmen lalu loncat ke routing Line | Langkah berikutnya di routing yang sama |
| Workspace dan laporan | Kelompok *Sebelum Partai* = Unit di segmen | Unit yang di routing mana pun berada sebelum atau pada langkah Buat Partai |

## 3. Aturan routing (form Routing dan pemeriksa seed)

- Paling banyak satu langkah *Buat Partai*, dan bukan langkah terakhir.
- **Checkpoint** hanya boleh sesudah langkah Buat Partai, karena checkpoint mengirim satu partai utuh. Routing tanpa tanda tidak punya checkpoint.
- **Job Order** tidak boleh di Unit yang berada sebelum atau pada langkah Buat Partai (P347: sebelum partai, No. Stok dipegang utuh). Routing tanpa tanda tidak memuat Unit Job Order sama sekali.
- Aturan lama dihapus:
  - "segmen berakhir di Unit pembentuk partai";
  - "routing Line dimulai di Workstation lain";
  - satu segmen aktif.

## 4. Data

- Migrasi `partai_flag`:
  - Setiap routing Line diberi langkah-langkah segmen aktif di depannya, dan langkah terakhir segmen ditandai Buat Partai.
  - Routing tanpa Line dihapus.
  - `line_id` menjadi wajib.
  - `prd_tracking_info.routing_id` diisi dengan routing Line, lalu `line_routing_id` dihapus.
  - Salinan `connect_` dan pemicunya ikut diubah.
- Karena stempel dan partai menunjuk routing segmen, migrasi menolak bila masih ada data produksi. Data produksi dikosongkan dulu di lokal dan Neon, seperti P378.
- `db:seed-production` menulis REG-1 dan MIE-1 lengkap dari UGH, dengan Buat Partai di UPY; PRA-PARTAI tidak dibuat lagi.

## 5. Langkah pembangunan

| # | Langkah | Isi |
| --- | --- | --- |
| 1 | Skema dan migrasi | `forms_partai`, `line_id` wajib, `line_routing_id` dihapus, salinan `connect_`, DBML |
| 2 | Master | Form Routing: kolom *Buat Partai*, aturan §3, `firstProductionUnit` per Line, aturan Job Order di Unit |
| 3 | Stempel dan Stock Issue | `stampReceived` = Line + routing aktifnya; Stock Issue memeriksa Unit pertama routing Line yang dipilih |
| 4 | Routing dan transfer | `routeMap` / `nextStep` di satu routing; Push atau BSTB dari Unit bertanda melahirkan partai (Push saat posting, BSTB saat Terima); kind `BstbPartai` diganti tanda "lahir partai" pada transfer |
| 5 | Workspace dan laporan | Kelompok *Sebelum Partai*, urutan Unit, kartu Unit (*Lahir Partai*) |
| 6 | Seed, skrip, reconcile, tes | Seed REG-1 / MIE-1, `seed-walet-ledger`, `simulate-walet`, tes simulasi, cek `db:reconcile` partai |
| 7 | Dokumen | P379 di `Claude-ERP.md`, W168 di `Produksi Walet (Real).md` |
