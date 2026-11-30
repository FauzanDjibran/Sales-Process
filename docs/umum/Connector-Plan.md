# Rencana Tabel Konektor `connect_` — ERP ↔ Produksi

> Rencana, **belum disetujui penuh dan belum dibangun**. Dasar: jawaban user 30/11/2026,
> `DB-Consistency-Review.md` (bagian logistik dan produksi), `Goods-Movement-Plan.md` §7
> (pesan, salinan master, dua register No. Stok). Mengubah P319 ("tanpa tabel replika"),
> PR-1, P317 (pesan `handover.ts`), P339/P340 (inbox), P120/W10 (satu register) saat dibangun.

## 1. Yang sudah diputuskan user (30/11/2026)

| # | Keputusan |
| --- | --- |
| C-1 | Ada keluarga tabel **`connect_`**: penghubung ERP ↔ Produksi, **dua arah**, untuk dokumen dan master. |
| C-2 | **Tabel produksi menunjuk ke `connect_`**, tidak lagi ke tabel ERP (`m_item`, `ref_unit`, `prd_routing`, …). Saat database dipisah, tabel cukup dipindah. |
| C-3 | **Salinan master memakai id yang sama dengan sumbernya** (`connect_m_item.id = m_item.id`), sehingga nilai FK lama di tabel `prd_` tetap benar. |
| C-4 | **Tidak ada dokumen penerima yang lahir otomatis.** Production Receipt, Stock Receipt (dan Issue) selalu dibuat lewat form: *Buat*, lalu pilih kiriman yang menunggu di dalam form. Mengubah PR-1. |
| C-5 | **Register No. Stok per sisi**: ERP `log_stock_tracking`, Produksi register sendiri; nomor menyeberang lewat `connect_`. |
| C-6 | Singkatan seperti `dn_no` boleh, asal konsisten. Fokus logistik dan produksi dulu. |
| C-7 | **Salinan master punya GUI di Produksi, hanya lihat** (daftar dan detail, tanpa Buat, Ubah, Aktif/Nonaktif). **Konektor selain master tidak punya GUI**: kiriman yang menunggu hanya muncul sebagai pilihan di form penerima (*Buat Production Receipt*, *Buat Stock Receipt*), sehingga bagi pengguna ERP dan Produksi terasa langsung tersambung. |

## 2. Asumsi yang masih perlu dikonfirmasi

| # | Asumsi | Alasan |
| --- | --- | --- |
| K1 | **Nama = `connect_` + nama lengkap tabel sumber**: `connect_m_item`, `connect_ref_unit`, `connect_log_stock_issue`, `connect_prd_issue`. Arah terbaca dari prefiks sumber (`m_`/`ref_`/`log_` = dari ERP, `prd_` = dari Produksi). | Tanpa prefiks sumber, `prd_issue` dan `log_stock_issue` sama-sama menjadi `issue`. Mekanis, tidak perlu daftar nama. |
| K2 | **Tabel `connect_` dimiliki sisi penerima** dan ditulis di bagian DBML penerima, di seksi *Konektor*. Sisi penerima hanya membaca dan menandai "sudah diambil"; tidak pernah mengubah isinya. | Nanti tabel itu berada di database penerima. |
| K3 | **Selama masih satu database, baris `connect_` ditulis di transaksi yang sama** dengan dokumen atau master sumbernya. Outbox, kirim ulang, dan antrean gagal baru dibangun saat database dipisah. | Prinsip *Post satu transaksi* (§2 rule 6, KB `books-and-posting`) tetap utuh sekarang; deviation check menyusul saat pemisahan (Goods-Movement-Plan §7.4). |
| K4 | **Satu kiriman diterima utuh oleh satu dokumen penerima** (W57, sama seperti Stock Receipt P340). Kiriman berstatus *Menunggu* sampai dokumen penerima yang memilihnya diposting. | Sama dengan aturan Stock Receipt sekarang. |
| K5 | **Konfirmasi terima juga lewat `connect_`** (bukan pesan): Produksi menerima → `connect_prd_receipt` di ERP menjadikan Stock Issue *Diterima*; ERP menerima → `connect_log_stock_receipt` di Produksi mengosongkan Dalam Perjalanan. | "Dua arah" berlaku juga untuk balasan. |
| K6 | **`ProductionPosted` (nilai dan biaya Unit untuk jurnal) menjadi `connect_prd_posting`** di ERP, diproses langsung di transaksi yang sama selama satu database. | Satu-satunya jalan nilai produksi ke jurnal (P318). |
| K8 | **Menu master di Produksi**: modul *Master* mendapat grup **Master ERP** di samping *Master Pendukung* (Karyawan): Item, Satuan, Gudang, Workstation, Unit (dengan prosesnya), Line, Routing, Standard Cost, BoM Packing. Periode fiskal tidak diberi menu (hanya dipakai penolakan posting). Layar mengikuti daftar dan detail registry dalam mode baca, dengan catatan *Dikelola di ERP*; tidak ada harga di layar (P275), jadi Standard Cost menampilkan rate per Unit, bukan nilai rupiah dokumen. Satu izin per menu, `<MASTER>_VIEW` versi Produksi (mis. `PRD_ITEM_VIEW`), diberikan ke role yang sekarang memegang izin lihat master ERP-nya. | Masternya milik ERP (P254); Produksi hanya membaca salinan. |
| K9 | **Menu ERP yang sekarang membuka master untuk Produksi tetap di ERP** (Master › Produksi: Workstation, Unit, Line, Routing; Produksi › Master Biaya: Standard Cost, BoM Packing). Menu Produksi di K8 adalah tampilan salinan, bukan pindahan. | P254. |
| K7 | **Data produksi development boleh direset** saat register No. Stok dipisah (seperti P262), bukan dikonversi. Neon dicek dulu. | Memindah No. Stok yang sudah lahir di produksi dari `log_stock_tracking` ke register produksi sama mahalnya dengan reset. |

## 3. Daftar tabel

### 3.1 ERP → Produksi (dimiliki Produksi)

**Master** — salinan baca, id = sumber, diperbarui setiap master disimpan atau dinonaktifkan:

| Tabel | Sumber | Dipakai produksi untuk |
| --- | --- | --- |
| `connect_m_item` | `m_item` (kode, label, nama, tipe, satuan dasar, Kelola Stok, Kadaluarsa, BJL, status) | semua baris barang, jenis grading, Nama Jual kotak |
| `connect_ref_uom` | `ref_uom` | satuan dasar di layar |
| `connect_ref_warehouse` | `ref_warehouse` (kode, nama, status; bukan Gudang Transit) | tujuan BSTB ke Finish Goods / Pengeluaran — menggantikan `warehouse_code/name` teks di `prd_issue`/`prd_receipt` |
| `connect_ref_workstation`, `connect_ref_unit`, `connect_ref_unit_step` | master Unit (P254) | bucket, dokumen, Workspace |
| `connect_prd_line`, `connect_prd_routing`, `connect_prd_routing_step` | Line, Routing | partai, tujuan Push/BSTB, checkpoint |
| `connect_prd_rate_version`, `connect_prd_rate_version_line` | Standard Cost | rate dikunci per No. Stok |
| `connect_prd_bom`, `connect_prd_bom_component` | BoM Packing | Kotak |
| `connect_acc_fiscal_period` | periode (status, `production_costed_at`) | penolakan posting di periode terkunci/costed |

`m_employee`, `prd_user_unit` sudah milik Produksi. User dan role tetap Bersama (SSO).

**Dokumen:**

| Tabel | Isi | Dipakai oleh |
| --- | --- | --- |
| `connect_log_stock_issue` + `_line` | nomor, tanggal, tujuan, Unit, gudang; per No. Stok: nomor, item, kadaluarsa, `base_qty`, `base_cost_amount` | **Production Receipt** dibuat dengan *Buat* → pilih kiriman |
| `connect_log_stock_receipt` | nomor kiriman produksi yang diterima gudang, tanggal | Production Issue *Diterima*, bucket Dalam Perjalanan dikosongkan |

### 3.2 Produksi → ERP (dimiliki ERP)

| Tabel | Isi | Dipakai oleh |
| --- | --- | --- |
| `connect_prd_issue` + `_line` | **menggantikan `log_stock_receipt_inbox(_line)`**: nomor, tujuan, Unit, gudang, `value_mode`; per No. Stok: nomor, item, kadaluarsa, No. Job, `base_qty`, gram, `base_cost_amount` | **Stock Receipt** dibuat dengan *Buat* → pilih kiriman (sudah begitu sejak P340) |
| `connect_prd_receipt` | nomor Stock Issue yang diterima Unit, tanggal | Stock Issue *Diterima* |
| `connect_prd_posting` + `_move`, `_cost` | dokumen produksi, tanggal, gerak nilai per item, biaya per Unit × versi rate, beban | `production-posting.ts` menjurnal dan menulis `prd_cost_entry` |
| `connect_prd_usage` | master yang sudah dipakai produksi (tabel, id, pertama dipakai) dan periode yang ada aktivitas produksi | mengunci Satuan Dasar / BJL / Routing, guard tutup tahun — menggantikan bacaan langsung ERP ke `prd_balance`/`prd_ledger` |

### 3.3 Register No. Stok Produksi

`prd_tracking` (milik Produksi): nomor unik, `item_id` → `connect_m_item`, kadaluarsa, asal (*diterima* dari Stock Issue / *turunan* dari grading, Job Order, Kotak). Production Receipt mendaftarkan nomor yang datang; grading dan kotak mendaftarkan nomor baru. Semua `tracking_id` di tabel `prd_` (`prd_balance`, `prd_ledger`, `prd_job`, `prd_tracking_info`, `prd_tracking_link`, baris dokumen) menunjuk ke sini. Stock Receipt di ERP mendaftarkan nomor yang datang ke `log_stock_tracking` seperti sekarang. Tidak bentrok karena bentuk nomor: ERP menolak nomor ketikan berbentuk `<induk>-<n>` atau `KTK-…` (§7.3).

## 4. Aturan bersama semua `connect_`

- **GUI:** master `connect_` tampil hanya-lihat di Produksi; konektor dokumen, balasan, posting dan penanda pakai **tidak punya menu atau halaman** — dibaca oleh form dan proses saja (C-7).
- Penerima **tidak pernah mengubah** isi `connect_`; hanya kolom ambil: `taken_doc_id`, `taken_at` (dokumen), atau tidak ada sama sekali (master).
- Dokumen konektor dikenali dari **nomor sumber yang unik** (`source_no`), master dari **id sumber**: menulis ulang pesan yang sama tidak menggandakan.
- Satu modul `connect.ts` menggantikan `handover.ts`: sisi pengirim menulis, sisi penerima membaca. Uji batas modul: **kode Produksi tidak membaca tabel ERP selain `connect_`, dan sebaliknya.**
- Kolom mengikuti nama di sumber (`base_qty`, `base_cost_amount`, `tracking_no`, …), presisi sama dengan sumber.

## 5. Kerapian nama logistik dan produksi (dibawa dari review)

Dikerjakan **sebelum** konektor, karena kolom `connect_` menyalin nama sumber:

| # | Perubahan |
| --- | --- |
| A1 | qty satuan dasar di `prd_*` → `base_qty` (buku `prd_balance`/`prd_ledger` tetap `qty_change`/`qty_balance`) |
| A2 | purpose Stock Issue dan Production Receipt satu kosakata (`production_issue` / `auxiliary_issue`) |
| A3 | nomor urut tracking: `pick_no` untuk baris yang mengambil dari bucket, `seq` untuk baris yang masuk; `log_receipt_note_tracking.tracking_seq` → `seq`, `log_stock_transfer_receipt_tracking.pick_no` → `seq` |
| A4 | FK induk `<tabel induk tanpa prefiks>_id` (`receipt_note_line_id`, `stock_transfer_receipt_id`, `stock_transfer_receipt_line_id`; `prd_receipt_line.receipt_id` sudah sesuai) |
| A5 | alasan langkah final: `status_reason` di semua dokumen logistik dan produksi |
| A6 | `<doc>_date` = tanggal dokumen; pasangan `received_at` + `received_by` lengkap di dokumen yang diterima pihak lain |
| B1 | `PrdTransferStatus` → `InTransit` / `Received` |
| C1 | qty yang menyentuh buku stok `Decimal(18,6)` di semua dokumen logistik |
| C2 | dokumen satuan-dasar (Stock Issue, Transfer) hanya `base_qty`, tanpa `uom_id/uom_factor/qty` |
| C3–C5 | `stock_status_id` wajib di semua tracking; `tracking_id` di `log_stock_receipt_tracking` diisi saat Terima |

## 6. Langkah pembangunan

0. **Kerapian nama** (§5) — ✅ dibangun 30/11/2026 (P342): satu migrasi rename/widen + perubahan kecil; `db:reconcile` dan tes lolos tanpa ubah logika.
1. **Salinan master** — ✅ dibangun 30/11/2026 (P343): tabel `connect_` master, diisi ulang dari sumber, ditulis setiap master disimpan (registry dan form master); FK produksi dipindah ke `connect_`; **menu Master ERP hanya-lihat di Produksi** (C-7, K8). Uji: setiap master yang disimpan punya salinan yang sama; entitas Produksi itu tidak punya aksi tulis.
2. **Register No. Stok produksi** — ✅ dibangun 30/11/2026 (P344, tanpa reset: baris lama dibawa dengan id-nya): `prd_tracking`, FK `tracking_id` produksi dipindah; reset data produksi (K7).
3. **ERP → Produksi dokumen** — `connect_log_stock_issue(_line)`; Production Receipt *Buat* → pilih kiriman (Draft → Terima), bernomor sendiri dengan `source_no`; `connect_prd_receipt` balik ke ERP.
4. **Produksi → ERP dokumen** — `log_stock_receipt_inbox` diganti nama menjadi `connect_prd_issue(_line)`; `connect_log_stock_receipt` balik ke Produksi.
5. **`connect_prd_posting`** menggantikan pesan `ProductionPosted`.
6. **`connect_prd_usage`** dan `connect_acc_fiscal_period`; ERP berhenti membaca tabel `prd_`, Produksi berhenti membaca tabel ERP. Uji batas modul diperketat.
7. DBML dan `tests/module-boundaries.test.ts`: seksi *Konektor* di bagian pemiliknya; `Claude-ERP.md` §12, `Produksi Walet (Real).md`, Goods-Movement-Plan §7 diperbarui.
