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
3. **ERP → Produksi dokumen** — ✅ dibangun 30/11/2026 (P345): `connect_log_stock_issue(_line)`; Production Receipt *Buat* → pilih kiriman (Draft → Terima), bernomor sendiri dengan `source_no`; `connect_prd_receipt` balik ke ERP.
4. **Produksi → ERP dokumen** — ✅ dibangun 30/11/2026 (P345): `log_stock_receipt_inbox` diganti nama menjadi `connect_prd_issue(_line)`; `connect_log_stock_receipt` balik ke Produksi.
5. **`connect_prd_posting`** menggantikan pesan `ProductionPosted`.
6. **`connect_prd_usage`** dan `connect_acc_fiscal_period`; ERP berhenti membaca tabel `prd_`, Produksi berhenti membaca tabel ERP. Uji batas modul diperketat.
7. DBML dan `tests/module-boundaries.test.ts`: seksi *Konektor* di bagian pemiliknya; `Claude-ERP.md` §12, `Produksi Walet (Real).md`, Goods-Movement-Plan §7 diperbarui.

## 7. Status per 30/11/2026 dan rencana sisa

**Sudah dibangun, di-commit dan dimigrasi ke Neon:** langkah 0 (P342), 1 (P343), 2 (P344), 2b (P346: register No. Stok satu, dua salinan dengan id sama, sinkron dua arah), 3–4 (P345), 5 (P352: `connect_prd_posting(_move, _cost)`, `prd_cost_entry` menjadi `connect_prd_posting_cost`).
Data tidak direset: baris lama dibawa (K7 tidak perlu dijalankan). Tabel `connect_` yang ada:
`connect_m_item`, `connect_ref_uom`, `connect_ref_warehouse`, `connect_ref_workstation`,
`connect_ref_unit`, `connect_ref_unit_step`, `connect_prd_line`, `connect_prd_routing(_step)`,
`connect_prd_rate_version(_line)`, `connect_prd_bom(_component)` (salinan master, trigger),
`connect_log_stock_issue(_line)`, `connect_log_stock_receipt` (di Produksi),
`connect_prd_issue(_line)`, `connect_prd_receipt` (di ERP). Produksi punya register `prd_tracking`.

**Sisa, berurutan.** Tiap langkah: migrasi + DBML + `tests/module-boundaries.test.ts` + `db:reconcile` + tes + baris P di `Claude-ERP.md` §12, commit, push, `db:neon-migrate`.

### Langkah 5 — `connect_prd_posting` ✅ dibangun 01/12/2026 (P352)
- Tabel di ERP: `connect_prd_posting` (id, `doc_no` unik per dokumen produksi + `doc_table`, `posting_date`, `description`, `base_scrap_amount`), `connect_prd_posting_move` (`item_id` → `m_item`, `base_amount`), `connect_prd_posting_cost` (No. Stok, Unit, versi rate, partai, line, gram, rate, `base_amount`, `is_rework`) — isi pesan `ProductionPosted` hari ini, satu baris per posting.
- `postToErp` (production-doc.ts) menulisnya; `production-posting.ts` membacanya, menjurnal, menulis `prd_cost_entry` dan mengisi `journal_id` di baris konektor. Masih satu transaksi (K3).
- Kolom `prd_cost_entry` yang hanya menyalin isi konektor (sumber, tanggal) ditinjau: idealnya entri biaya menunjuk `connect_prd_posting_cost`.
- Reconcile: Σ biaya konektor = Σ `prd_cost_entry` = jurnal Biaya Produksi Dibebankan; satu posting satu baris.

### Langkah 6 — penanda pakai, periode, dan putus bacaan silang ✅ selesai 01/12/2026 (P348–P351)

**Sudah (P348):** modul produksi membaca salinan master; `connect_acc_fiscal_period` dan `production-period.ts`.
**Sudah (P349):** `production-route.ts` membaca salinan routing; `connect_ref_warehouse.is_transit`.
**Sudah (P350):** `connect_prd_usage` dan `production-usage.ts`.
**Selesai di P351** (dulu sisa langkah 6):
- **`journal_id` di tabel produksi** (`prd_grading`, `prd_work`, `prd_kerja_line`, `prd_box`, `prd_job_order`) menunjuk jurnal ERP — kolom lintas aplikasi. Usul: hapus; jurnal ERP sudah menunjuk dokumen produksi lewat `source_doc_type_id`/`source_doc_id` dan `connect_prd_posting`. Ikut dihapus: `journalNo` di tampilan grading/work (work-form.tsx menampilkannya), impor `journalNumbersByIds`.
- **Preview jurnal di dokumen produksi** (`gradingPreview`, `workPreview`, `journalPreview` di production-doc.ts, `PostingDryRun` / `describeJournalLines` dari `journal.ts`; `production-doc-actions.tsx` menampilkannya bila `workflow.journal`). Layar Produksi tanpa jurnal (P275): ganti dengan dry run yang hanya mengembalikan penolakan, dengan kelas sendiri di production-doc.ts; `InventoryRefusal` dari `inventory.ts` tidak lagi perlu ditangkap.
- **Telusur / Kartu Produksi** masih membaca ERP: `suppliersOfNos` (register ERP: supplier, Receipt Note), `lotStockPositions` (stock-report.ts) dan `deliveriesOfLots` (delivery-note.ts). Sesuai keputusan 2b, Produksi tidak menyimpan supplier: tampilkan nomor sumber saja dan buang posisi stok/pengiriman ERP dari Telusur Produksi (atau bawa Telusur lengkap ke ERP › Produksi › Laporan, P257 §9.6).
- **Uji batas modul diperketat**: modul produksi (`production-*.ts` kecuali `production-master`, `production-posting`, `production-cost-bill`, `production-close`, `production-usage`) tidak menyebut delegate ERP selain `connect*`, dan tidak mengimpor `inventory`, `journal`, `fiscal`, `stock-report`, `delivery-note`, `system-settings`; kode ERP tidak menyebut delegate `prd*` di luar pembaca konektor.
**Sebelumnya tercatat sisa:** tipe preview jurnal di dokumen produksi (production-doc, grading, work mengimpor `journal.ts`); Telusur berhenti membaca `stock-report` / `delivery-note`; uji batas modul diperketat.

- **Produksi → ERP `connect_prd_usage`** (tabel master, id, tanggal pertama dipakai; plus periode yang punya aktivitas produksi). Ditulis oleh buku produksi saat baris ledger pertama untuk item / routing / unit / periode itu. Menggantikan bacaan ERP ke `prd_*`: `itemInUse` (item.ts, *shortcut* saat ini lewat `connect_m_item`), `itemUsedInProduction`, `routingInUse`, `unitOnRouting`, `hasProductionMovement` (guard tutup tahun), Satuan Dasar dan BJL terkunci.
- **ERP → Produksi `connect_acc_fiscal_period`** (bulan, status, `production_costed_at`), salinan lewat trigger seperti master; `holdPostingPeriod` / `period-lock` di modul produksi membaca salinan ini.
- **Gudang Transit** di salinan gudang: kolom `is_transit` di `connect_ref_warehouse`, dijaga saat System Default diubah; `production-issue.ts` berhenti membaca `system-settings`.
- **Modul produksi berhenti membaca tabel ERP**: `refUnit`, `mItem`, `refUom`, `refUnitStep`, `prdRouting`, `prdRateVersion`, `prdBom`, `refWarehouse` → delegate `connect*`; `production-master.ts` (routeMap, endsLine, firstProductionUnit) dipakai lewat versi yang membaca salinan.
- **Laporan produksi** (Kartu Produksi, Telusur) berhenti membaca register ERP (*shortcut* `suppliersOfNos` di production-report.ts): pemasok dan nomor Receipt Note dibawa di `connect_log_stock_issue_line` (kolom `supplier_name`, `source_no`), posisi stok dan pengiriman ke customer tidak lagi ditampilkan di Produksi atau dibuka di ERP.
- Uji batas modul: kode produksi tidak menyebut delegate ERP selain `connect*`, dan kode ERP tidak menyebut `prd*` (kecuali pembaca konektor milik ERP).

### Langkah 7 — Produksi 1 / Produksi 2 (P347, W157) ✅ dibangun 01/12/2026 (P353)

Dimasukkan atas permintaan user lewat sesi *Penanganan item sebelum dan sesudah partai* (01/12/2026). Ditempatkan
**sebelum penutup**, karena mengubah tabel produksi yang akan direview (`prd_routing`, `prd_line`, `prd_job`,
`prd_tracking_info`). Data produksi lokal dan Neon boleh direset (izin user, P346). Urutan:

1. **Satu routing aktif per line** — partial unique `prd_routing(line_id) WHERE status = 'Active' AND line_id IS NOT NULL`
   menggantikan aturan banyak routing per line (P227). Routing yang dipakai partai tetap terkunci (dibaca dari
   `connect_prd_usage`, P350). Salinan `connect_prd_routing` ikut membawa status, jadi Produksi membaca routing aktif dari salinan.
2. **Segmen sebelum partai (routing `line_id` null): banyak versi, satu aktif** — indeks `prd_routing_one_segment` diganti
   unique parsial pada yang aktif; setiap versi harus berakhir di Unit pembentuk partai (dicek di form Routing, `production-master.ts`).
3. **Larang Job Order / Mix di Unit segmen sebelum partai** — validasi di form Unit / Routing (ERP, `production-master.ts`) dan
   di server Job Order (`production-job-order.ts`, membaca salinan routing).
4. **Versi Standard Cost dan segmen dikunci saat Terima Production Receipt** (bukan saat pertama dikerjakan, P241) —
   `recordTrackingInfo` / `lockRateVersion` (`production-ledger.ts`) dipanggil dari `receiveProductionReceipt` (P345):
   versi aktif hari Terima dan segmen aktif; hasil grading mewarisi versi induk; versi milik No. Stok hanya dibaca di Produksi 1.
5. **BSTB Penyebaran memilih Line saja; routing = routing aktif line itu** — `birthRoutes` di `production-transfer.ts`;
   `formPartai` tetap mengunci Standard Cost aktif hari itu.
6. **BSTB Partai menerbitkan No. Job per ambilan** (W31, W92) — perbaiki `needJob: !birth` (`production-transfer.ts:159`):
   Job dibuat saat Kirim tanpa partai; saat Terima, setelah `formPartai`, `prd_job.partai_id` diisi untuk Job-Job itu; kumpulan
   Job dalam satu BSTB menjadi satu partai. Tes: dua No. Stok → dua Job, keduanya ber-partai sama setelah Terima. P277
   ("kecuali saat lahir partai") dicatat sebagai dikoreksi.
7. **Varians satu akun global** — Account Mapping `production_variance_account` (biaya periode, tidak dibagi per line/Unit, tidak ke
   persediaan); `prd_line.variance_account_id` (P239) dihapus. Kolom itu tidak ikut disalin ke `connect_prd_line`, jadi
   konektor tidak berubah. Jurnal varians sendiri dibangun bersama Closing (step 10 rencana produksi).
8. **HPP per line** dari Item barang jadi — atribut line di Item barang jadi **ditunda** sampai laporan HPP per line dibuat.
9. **Rework barang Balik QC tetap menaikkan nilai** — tidak ada perubahan.

Setiap butir: migrasi + DBML + reconcile + tes, `Produksi Walet (Real).md` dan `Claude-ERP.md` §12 diperbarui di commit yang sama.

### Langkah 8 — penutup (selesai 01/12/2026)
- **Selesai:** `Goods-Movement-Plan.md` §7 dan `Stock-Issue-Receipt-Plan.md` diberi catatan konektor; `DB-Consistency-Review.md` §5 menandai yang selesai; `Produksi Walet (Real).md` W157 ditandai dibangun (P353).
- **Selesai:** pemeriksaan layar lokal (data `db:seed-walet-ledger`): Workspace UGH › Penerimaan → Buat Production Receipt → Simpan & Terima (Stock Issue menjadi Diterima); BSTB Pengeluaran dari Stand By UPW → kartu *Menunggu Diterima* di Stock Receipt → Buat → Terima dengan journal Dr Persediaan / Cr WIP (Production Issue menjadi Diterima); menu Master ERP hanya-lihat. `db:reconcile` 116 cek sesudahnya. Tercatat: tombol di tab Penerimaan berbunyi *Terima* padahal membuka form *Buat*; kolom Gram baris Stock Issue kosong (C6).
- **Selesai (P354):** review tabel per tabel di `Connector-Table-Review.md` (37 tabel); T1–T9, E2 dan B3 dibangun dalam migrasi `connector_review_names`. Terbuka untuk keputusan user: T10, C6, E5.

### Catatan dan *shortcut* yang tercatat di kode
- No. Stok: id < 1.000.000.000 milik ERP, ≥ 1.000.000.000 milik Produksi; kedua register sama baris per baris (P346). Saat database dipisah, trigger menjadi outbox.
- User mengizinkan database direset selama pekerjaan ini (30/11/2026).
- Izin membuat dan membatalkan Production Receipt memakai `PRODUCTION_RECEIPT_RECEIVE` (belum ada `_CREATE` / `_CANCEL` tersendiri).
- Menu Standard Cost di Produksi menampilkan rate per gram (K8), meski layar Produksi tanpa harga (P275) — konfirmasi saat review.
