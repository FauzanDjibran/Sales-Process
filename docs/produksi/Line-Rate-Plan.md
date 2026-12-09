# Rencana Line Sejak Issue dan Standard Cost Menurut Tanggal

> **Status:** disetujui user 09/12/2026, **dibangun 09/12/2026** (P378, W167). Langkah 0–8 selesai, kecuali skrip penjelasan di `Script Penjelasan/Produksi` yang belum diperbarui. Filter Line di laporan (Q2) menyusul.
> Setelah dibangun dicatat sebagai keputusan P di `Claude-ERP.md` dan aturan W di `Produksi Walet (Real).md`.
> Nomornya diberikan saat dicatat, karena P377 sedang dipakai `Satu-Qty-Plan.md`.
> **Dibangun sesudah Satu Qty (P377)**, karena keduanya mengubah `prd_tracking_info`, `chargeUnit` dan `recordTrackingInfo`.

## 1. Prinsip (user, 09/12/2026)

1. **Line dipilih saat barang di-issue.** Sejak awal sudah jelas barang itu untuk Reguler atau Spesial, sehingga routing-nya juga sudah jelas.
2. **Barang antar Line tidak pernah tercampur**, termasuk semua turunannya. Ini standar proses.
3. **Standard Cost tidak menempel pada barang.** Rate Unit diambil dari versi yang berlaku **pada tanggal dokumen diposting**, seperti di SAP (rate periode) dan Dynamics 365 (costing version bertanggal). Selisih standar dan aktual tetap biaya periode (P347).
4. Hanya satu versi Standard Cost yang aktif pada satu waktu (P226 tetap).

## 2. Kondisi sekarang

| Hal | Sebelum partai | Sesudah partai |
|---|---|---|
| Line | belum ada | `prd_partai.line_id`, dipilih di BSTB Penyebaran (`production-transfer.ts`, `TransferInput.line_id`) |
| Routing | `prd_tracking_info.routing_id` (segmen), dikunci saat Terima Production Receipt | `prd_partai.routing_id`, routing aktif Line itu saat partai lahir |
| Standard Cost | `prd_tracking_info.rate_version_id`, dikunci saat Terima, diwariskan ke output | `prd_partai.rate_version_id`, versi aktif saat partai lahir |

Aturan "barang sesudah partai membaca partai, sebelum partai membaca No. Stok" ada di `lockRateVersion`, `ratesOfBuckets` dan `BucketView.partaiRoutingId` (`production-ledger.ts`). Pemanggil `lockRateVersion` + `chargeUnit` ada di Grading, Assign, Cabut (`production-work.ts`), Job Order, Mixing dan Packing.

## 3. Rancangan

### 3.1 Stempel Line per No. Stok

`prd_tracking_info` menjadi stempel yang tidak pernah berubah selama No. Stok berada di produksi:

| Kolom | Isi |
|---|---|
| `line_id` | Line yang dipilih di Stock Issue (baru, wajib untuk barang produksi) |
| `routing_id` | routing segmen sebelum partai yang aktif saat Terima (tetap) |
| `line_routing_id` | routing Line itu yang aktif saat Terima (baru) |
| ~~`rate_version_id`~~ | dihapus |

**Cara membaca di tengah jalan:** bucket → No. Stok → `prd_tracking_info`. Satu join, sama sebelum dan sesudah partai. Routing yang diikuti barang adalah segmen kalau Unit-nya ada di segmen, selain itu `line_routing_id`.

**Pewarisan:**

| Pola | Proses | Aturan |
|---|---|---|
| 1 → 1 | Assign, Cabut, QC (Lulus/Balik), Push, BSTB, Mulai Proses, Reproses | No. Stok tidak berganti, jadi stempelnya tetap |
| 1 → banyak | Grading | Output menyalin stempel input barisnya |
| banyak → 1 | Job Order, Packing | Semua input wajib satu Line, dan output menyalin stempelnya |
| banyak → banyak | Mixing | Satu dokumen satu Line |
| Lahir partai | BSTB Penyebaran | Semua barang wajib satu Line. Partai menyalin `line_id` dan `line_routing_id` dari barangnya, tidak memilih |
| Bahan penolong | Stock Issue Bahan Penolong | Tanpa stempel dan tanpa Line. Bahan ini boleh dipakai di dokumen Line mana pun |

**Satu pemeriksa untuk semua dokumen yang mencampur:** `assertOneLine(tx, lotIds)` di buku produksi menolak dengan pesan *"No. Stok A (Reguler) dan B (Spesial) beda Line; barang antar Line tidak boleh dicampur"*. Dipanggil oleh BSTB Penyebaran (Kirim), Job Order, Mixing dan Packing (Posting). Grading, Assign dan Cabut tidak mencampur, tetapi tetap memanggilnya per baris sebagai pengaman, karena Job bisa berisi beberapa No. Stok.

Sesudah partai, aturan "satu dokumen satu partai" sudah menjamin satu Line. Pemeriksa ini yang menjaga **Packing**, yang boleh mencampur partai (P375), dan barang sebelum partai.

**No. Stok yang kembali ke gudang lalu di-issue lagi** mendapat stempel baru saat Terima berikutnya. `recordTrackingInfo` boleh menimpa stempel hanya bila No. Stok itu tidak lagi memegang saldo di produksi. Selain itu ditolak.

### 3.2 Line di Stock Issue

- `log_stock_issue.line_id` (FK ke master ERP `prd_line`), **wajib untuk `production_issue`**, kosong untuk `auxiliary_issue`. Satu Stock Issue satu Line; Line lain berarti Stock Issue lain.
- Disalin ke `connect_log_stock_issue.line_id` lewat pesan `IssueSent` (`lineCode`), lalu dibaca Production Receipt saat Terima untuk mengisi stempel.
- Form Stock Issue: field **Line Produksi** di header, hanya untuk tujuan *BSTB Issue · Bahan ke Produksi*. Register: kolom atau filter Line.
- Ditolak bila Line nonaktif, atau bila Line itu atau segmennya belum punya routing aktif (dicek saat Kirim dan saat Terima).

### 3.3 Standard Cost menurut tanggal posting

- `prd_rate_version.effective_from` (`@db.Date`) dan salinannya di `connect_prd_rate_version` (trigger ikut diperbarui).
- **Versi yang berlaku pada tanggal D** adalah versi dengan `effective_from` ≤ D yang paling akhir. Versi tidak pernah diedit (P226), dan setiap versi yang disimpan langsung aktif, jadi riwayat versi adalah urutan tanggal berlaku.
- Form Standard Cost: **Berlaku Mulai**, default hari ini. Ditolak bila tidak lebih akhir dari `effective_from` versi aktif, atau bila tidak lebih akhir dari tanggal terakhir ada biaya Unit yang diposting (`connect_prd_posting_cost`). Dengan begitu posting yang sudah ada tidak menjadi tidak konsisten dengan versinya.
- `chargeUnit` tidak lagi menerima `rateVersionId`. Ia mencari versi menurut `c.date`, dan menolak bila belum ada versi yang berlaku pada tanggal itu. Rate dan kode versi tetap disalin ke baris biaya (`HandoverCost.rateVersionCode`), jadi sejarah tidak berubah.
- `ratesOfBuckets` (pratinjau di form) memakai versi yang berlaku pada tanggal form.
- **`lockRateVersion` dihapus.** Pemanggilnya cukup memanggil `chargeUnit` dengan tanggal dokumen.
- `formPartai` tidak lagi menyimpan versi. `prd_partai.rate_version_id` dihapus.

Akibat yang disengaja: barang yang melewati pergantian versi membayar rate lama di Unit yang sudah dilaluinya dan rate baru di Unit berikutnya. Nilai yang sudah melekat tidak direvaluasi.

### 3.4 Routing dan Workspace

- `BucketView` membawa `lineId` dan `routingId` dari stempel. `partaiLineId` dan `partaiRoutingId` diganti, dan semua pemanggil ikut.
- `nextStep` di Unit terakhir segmen langsung menunjuk Unit pertama `line_routing_id` barang itu. Tidak ada lagi "Line dipilih di BSTB", jadi Tujuan di Stand By selalu terisi.
- `birthRoutes` dan pilihan Line di form BSTB Penyebaran dihapus. Field Line di form Kirim hilang, diganti tampilan Line barang.
- Tab Line di daftar Unit Workspace (P263) kini juga menghitung barang sebelum partai menurut Line-nya.
- Input bar dokumen yang mencampur: setelah baris pertama dipilih, pilihan yang tersisa hanya barang Line yang sama. Ini kenyamanan; server tetap menolak lewat `assertOneLine`.

### 3.5 ERP

- `production-posting.ts` sudah menyimpan `line_id` per baris biaya dari `lineCode`. Kini `lineCode` selalu terisi, termasuk sebelum partai, karena dibaca dari stempel.
- `production-usage.ts`: Line dan routing Line ditandai dipakai saat Terima (`markUsed`), sehingga routing yang sudah diikuti barang terkunci sejak awal.

### 3.6 `db:reconcile`

- Setiap No. Stok yang memegang saldo produksi (selain bahan penolong) punya stempel dengan Line.
- Line partai sama dengan Line semua No. Stok di bucket partai itu.
- Setiap `prd_tracking_link` menghubungkan dua No. Stok satu Line.
- Rate setiap baris biaya sama dengan rate versi yang berlaku pada tanggal postingnya.

## 4. Data

`prd_tracking_info` dan `prd_partai` yang ada tidak punya Line untuk barang sebelum partai, dan konversinya tidak bermakna. **Data produksi development direset** (`db:reset-production`, lokal dan Neon) sebelum migrasi, seperti P262 dan P374. Ini perlu persetujuan user saat dibangun. Migrasi menolak database yang masih memegang saldo produksi.

Versi Standard Cost yang ada diberi `effective_from` = tanggal dibuat (`created_at`).

## 5. Langkah pembangunan

| # | Langkah | Isi |
|---|---|---|
| 0 | Sesudah P377 | Satu Qty selesai dan di-commit dulu |
| 1 | Skema | Migrasi: `log_stock_issue.line_id`, `connect_log_stock_issue.line_id`, `prd_tracking_info.line_id` / `line_routing_id`, hapus `prd_tracking_info.rate_version_id` dan `prd_partai.rate_version_id`, `prd_rate_version.effective_from` dan salinannya. Reset data produksi. DBML ikut |
| 2 | Standard Cost bertanggal | `effective_from` di form dan aturannya; `chargeUnit` dan `ratesOfBuckets` menurut tanggal; hapus `lockRateVersion` dari enam dokumen |
| 3 | Line di Stock Issue | Field, validasi, `IssueSent`, Production Receipt mengisi stempel |
| 4 | Stempel dan pewarisan | `recordTrackingInfo` dengan Line, `assertOneLine` di BSTB Penyebaran, Job Order, Mixing, Packing (dan pengaman di Grading, Assign, Cabut) |
| 5 | Routing dan Workspace | `BucketView`, `nextStep`, partai menyalin Line, form BSTB Penyebaran tanpa pilihan Line, tab Line, input bar |
| 6 | Cek dan tes | `db:reconcile`, tes: barang Reguler + Spesial ditolak di setiap titik campur, pergantian versi di tengah jalan membayar rate per tanggal, issue ulang No. Stok |
| 7 | Seed dan skrip | `seed-walet-ledger`, `simulate-walet`, tes simulasi PO → Finish Goods memberi Line di Stock Issue; `Script Penjelasan/Produksi` diperbarui |
| 8 | Dokumen | Keputusan P di `Claude-ERP.md` (membalik W36 / P226 bagian "id versi disimpan", P347 / P353 bagian Line di BSTB Penyebaran dan versi dikunci), aturan W di `Produksi Walet (Real).md` |

## 6. Pertanyaan terbuka

- ~~Q1. Line per header atau per baris Stock Issue?~~ **Diputuskan user 09/12/2026: per header.** Satu Stock Issue satu Line.
- **Q2. Laporan produksi difilter per Line?** Saldo Produksi dan Kartu Produksi bisa diberi filter Line dari stempel. Usul: menyusul, tidak di rencana ini.
