# Review Konsistensi DB — dokumen cermin (mirror) dan tempat lain

> Analisis skema `prisma/schema.prisma` per 30/11/2026 (setelah P340). **Belum ada yang diubah.**
> Tiap temuan diberi usulan dan prioritas; yang disetujui user menjadi keputusan P3xx dan
> dibangun dalam satu migrasi rename/widen (seperti P331–P334), tanpa mengubah angka atau posting.

## 1. Keluarga dokumen yang sebenarnya satu konsep

| Konsep | Sisi kirim (pengirim) | Antara | Sisi terima |
| --- | --- | --- | --- |
| Gudang → Produksi | `log_stock_issue` (Kirim) | — | `prd_receipt` (Terima Unit) |
| Produksi → Gudang | `prd_issue` (Kirim) | `log_stock_receipt_inbox` | `log_stock_receipt` (Terima Gudang) |
| Gudang → Gudang | `log_stock_transfer` (TSK) | Gudang Transit | `log_stock_transfer_receipt` (TST, bertahap) |
| Unit → Unit | `prd_transfer` (Push / BSTB, satu dokumen) | bucket Dalam Perjalanan | `prd_transfer.status` |
| Kas → Kas | `fin_cash_bank_transfer` (satu langkah) | — | — |
| Gudang ↔ partner | `log_delivery_note` (keluar) | — | `log_receipt_note` (masuk) |

Struktur tiga tingkat (header → line → tracking) sudah sama di sisi `log_`. Yang tidak sama
adalah **nama kolom, status, presisi qty, dan cara mencatat satuan**.

## 2. Temuan di keluarga cermin

### A. Nama yang sama untuk hal yang sama — belum

| # | Temuan | Sekarang | Usulan | Prio |
| --- | --- | --- | --- | --- |
| A1 | Qty satuan dasar di produksi bernama `qty`, di logistik `base_qty` — angka yang sama melintasi handover dengan nama berbeda. Melanggar aturan P331 (`base_` = satuan dasar) | `prd_receipt_line.qty`, `prd_issue_line.qty`, `prd_transfer_line.qty`, `prd_*_line.qty`, `prd_tracking_link.qty` vs `log_stock_issue_line.base_qty` | `base_qty` di semua tabel `prd_` yang qty-nya satuan dasar (buku `prd_balance`/`prd_ledger` ikut N3: `qty_change`/`qty_balance` tetap) | Tinggi |
| A2 | Kunci purpose untuk satu hal berbeda di dua sisi | `log_stock_issue.purpose` = `production_issue` / `auxiliary_issue`, `prd_receipt.purpose` = `material` / `auxiliary` (diterjemahkan di `stock-issue.ts:628`) | Satu kosakata. Sisi sebaliknya sudah konsisten (`finish_goods` / `return` di `prd_issue`, inbox, `log_stock_receipt`) | Sedang |
| A3 | Nomor urut tingkat tracking: tiga nama | `pick_no` (DN, Stock Issue, Transfer, **Transfer Terima**), `seq` (Stock Receipt, inbox), `tracking_seq` (Receipt Note) | `pick_no` untuk baris yang mengambil dari bucket, `seq` untuk baris yang masuk — atau satu nama `seq` di semua tabel tracking. `log_stock_transfer_receipt_tracking.pick_no` (sisi masuk) dan `log_receipt_note_tracking.tracking_seq` keluar dari pola apa pun | Sedang |
| A4 | FK ke induk tidak seragam | `log_receipt_note_tracking.line_id` (lain memakai `<doc>_line_id`); `log_stock_transfer_receipt_line.receipt_id` & `_tracking.receipt_line_id` (lain memakai nama dokumen penuh: `stock_receipt_id`, `stock_transfer_line_id`); `prd_receipt_line.receipt_id` vs `log_stock_receipt_line.stock_receipt_id` | `<tabel induk tanpa prefiks>_id`: `receipt_note_line_id`, `stock_transfer_receipt_id`, `stock_transfer_receipt_line_id` | Rendah |
| A5 | Kolom alasan status: dua nama tanpa aturan | `cancel_reason` (Stock Issue, Transfer Kirim/Terima, DN, RN, dokumen Finance) vs `status_reason` (Stock Receipt, Adjustment, Grading/Work/QC, order) — Stock Receipt dan Grading hanya punya Dibatalkan tapi memakai `status_reason` | Satu nama, `status_reason` (P63 sudah menetapkannya untuk "alasan langkah final") | Sedang |
| A6 | Tanggal dokumen sisi terima produksi | `prd_receipt` punya `sent_date` + `received_at`, tidak punya `receipt_date`; `prd_issue` punya `received_at` tanpa `received_by`; `log_stock_issue` punya `received_at` tanpa `received_by`; `log_stock_transfer_receipt` tidak punya `received_at/by` sama sekali; `log_stock_receipt` punya `receipt_date` (diketik) **dan** `received_at` (hari ini) | Aturan: `<doc>_date` = tanggal dokumen/jurnal; `received_at`/`received_by` hanya di dokumen yang diterima pihak lain (pasangan selalu lengkap). `prd_receipt` mendapat `receipt_date`; `received_by` ditambahkan di `prd_issue`, `log_stock_issue` | Sedang |
| A7 | Nomor dokumen sisi terima | `prd_receipt.receipt_no` = nomor Stock Issue (PR-1), sedangkan `log_stock_receipt.receipt_no` = nomornya sendiri `SRC/…` + `source_no` pengirim (P340) | Diterima sebagai asimetri yang disengaja (PR-1), atau `prd_receipt` mendapat nomor sendiri + `source_no` seperti cerminnya. Keputusan user | Rendah |

### B. Status — kata berbeda untuk keadaan yang sama

| # | Sekarang | Usulan | Prio |
| --- | --- | --- | --- |
| B1 | Barang di jalan: `InTransit/Received` (`HandoverStatus`, `StockIssueStatus`, `StockTransferStatus`) tetapi **`prd_transfer` BSTB memakai `Submitted/Posted`** (`PrdTransferStatus`) untuk keadaan yang sama | `PrdTransferStatus` → `InTransit/Received` (Push langsung `Received`) | Tinggi |
| B2 | `StockReceiptStatus` punya `Received` **dan** `Posted` (Received untuk produksi, Posted untuk bonus/lain-lain) — dua nilai untuk "selesai" | Boleh tetap (label layar berbeda), tapi dicatat sebagai aturan: `Received` = barang dari pihak lain, `Posted` = tanpa pengirim. `StockIssueStatus` sudah memakai pola itu | Rendah |
| B3 | Enum identik `Draft/Posted/Cancelled` dibuat berulang: `DeliveryNoteStatus`, `ReceiptNoteStatus`, `PrdDocStatus`, `StockTransferReceiptStatus`; sebaliknya `fin_ar_credit_application` memakai `CreditNoteStatus` milik dokumen lain | Pola proyek = satu enum per dokumen; cukup beri `fin_ar_credit_application` enum sendiri. Tidak perlu digabung | Rendah |
| B4 | `prd_job_order`, `prd_box` tanpa kolom `status` (langsung posting) sementara dokumen produksi lain berstatus | Diterima (tidak ada Draft); dicatat | — |

### C. Struktur baris — satuan dan presisi

| # | Temuan | Usulan | Prio |
| --- | --- | --- | --- |
| C1 | **Presisi qty campur**: buku stok 18,6 (P120); Stock Receipt, Adjustment, inbox, semua `prd_` 18,6; **Stock Issue, Transfer Kirim/Terima, Delivery Note, `log_receipt_note.base_qty` 18,4**. Barang 18,6 dari produksi bisa kembali ke gudang lalu dikirim lewat dokumen 18,4 | `base_qty` dan qty turunannya 18,6 di semua dokumen yang menulis buku stok (widening, aman, tanpa ubah data). §9 Claude-ERP.md diperbarui: qty dokumen komersial 18,4 boleh, qty yang menyentuh buku 18,6 | Tinggi |
| C2 | Dokumen yang selalu di satuan dasar menyimpan satuan secara berbeda: Stock Issue line `uom_id + uom_factor(=1) + qty + base_qty` (tracking juga `qty + base_qty`); Transfer line `uom_id + base_qty`; Stock Receipt / Adjustment line hanya `base_qty`. `qty`/`uom_factor` Stock Issue selalu = `base_qty`/1 — duplikat (semangat P213) | Dokumen satuan-dasar: hanya `base_qty`, tanpa `uom_id/uom_factor/qty` (seperti Stock Receipt). Dokumen komersial (DN, RN) tetap `uom_id + uom_factor + qty + base_qty` | Sedang |
| C3 | Tracking "ambil dari bucket" tidak seragam: DN dan Transfer menyimpan `stock_status_id` (kunci pick = lot·lokasi·status, P268); **Stock Issue tracking tanpa `stock_status_id`** (selalu Tersedia) | Tambah `stock_status_id` di `log_stock_issue_tracking`, kunci pick ikut status — siap bila Pemusnahan mengambil dari status Karantina | Sedang |
| C4 | `stock_status_id` di tracking masuk: null = Tersedia (RN, Stock Receipt) vs wajib (DN, Transfer, Adjustment) | Satu aturan: wajib, diisi Tersedia saat dibuat | Rendah |
| C5 | `log_stock_receipt_tracking` menyimpan `tracking_no` tapi **tidak `tracking_id`** setelah diterima, padahal semua tracking lain (RN `tracking_id` diisi saat Posting) menyimpannya — Kartu Stok/Telusur harus mencari lewat nomor | Tambah `tracking_id Int?` diisi saat Terima | Sedang |
| C6 | `grams` hanya ada di sisi produksi dan Stock Receipt/inbox, tidak di `log_stock_issue_*` (Gudang → Produksi) | Diterima: gram dibaca dari `prd_tracking_info`. Dicatat | — |
| C7 | `onDelete: Cascade` hanya di `prd_transfer_line` dan Receipt Note; dokumen lain tidak | Tidak ada dokumen yang dihapus (§2 rule 7) — hapus Cascade agar seragam, atau biarkan; tanpa efek | Rendah |

### D. Header nilai dan purpose

| # | Temuan | Usulan | Prio |
| --- | --- | --- | --- |
| D1 | `purpose` String di semua dokumen kecuali `fin_cash_bank_transfer` (enum `CashTransferPurpose`); `prd_transfer` memakai `kind` (enum) untuk hal yang sama | Diterima: katalog di kode = String (P66, P106). Cash Transfer enum dibiarkan atau diubah ke String; `kind` dibiarkan (bukan katalog purpose) | Rendah |
| D2 | `value_mode` String dengan default berbeda: `prd_issue` default `carried`, inbox default `carried`, `log_stock_receipt` nullable tanpa default | Sama di ketiganya (nullable hanya bila purpose tanpa produksi — sudah benar), dicatat sebagai aturan | Rendah |
| D3 | `prd_receipt` menyimpan gudang sebagai `warehouse_code/name` (teks, boundary P319), `log_stock_receipt_inbox` menyimpan `warehouse_id` FK + `from_unit_id` FK + `unit_label` | Diterima: dua sisi boundary memang beda (Produksi tidak memegang id ERP). `unit_label` di inbox + `from_unit_id` duplikat; pilih satu | Rendah |

## 3. Tempat lain

| # | Temuan | Usulan | Prio |
| --- | --- | --- | --- |
| E1 | Nomor dokumen disingkat sebagian: `dn_no/dn_date`, `rn_no/rn_date`, `do_no/do_date`, `tx_no/tx_date` vs nama penuh `issue_no`, `receipt_no`, `transfer_no`, `invoice_no` | Rename ke `delivery_note_no`, `receipt_note_no`, `delivery_order_no`; `tx_no` boleh tetap (tabel `fin_cash_bank_tx`) | Rendah |
| E2 | Nomor dokumen produksi: `prd_box.box_doc_no` + `box_date`, `prd_job_order.job_order_doc_no` + **`doc_date`** (lain `<x>_date`) | `job_order_date`; `_doc_no` dipertahankan hanya karena `job_order_no`/`tracking_no` sudah dipakai baris — dicatat | Rendah |
| E3 | `fin_ar_credit_note.credit_no/credit_date` vs nama tabel credit_note | `credit_note_no/credit_note_date` | Rendah |
| E4 | `sal_return` punya `reason`, `reason_note`, `status_reason`; `prd_issue` punya `reason` | Konsisten dengan A5: `reason` = alasan bisnis (daftar di kode), `status_reason` = alasan langkah final. Sudah begitu — dicatat sebagai aturan | — |
| E5 | `prd_kerja` (nama Indonesia) di tengah `prd_work`, `prd_grading` (Inggris); `PrdKerjaStatus` `Running/Finished` | Bahasa kode Inggris (§2 rule 12). `prd_kerja` → mis. `prd_task`; Pengerjaan Unit (`prd_work`) sudah memakai `work` sehingga perlu nama lain. Keputusan user | Rendah |
| E6 | Kolom ledger: `log_stock_ledger.line_no` + `ledger_no` ada; `prd_ledger` juga — konsisten | — | — |

## 4. Urutan usulan

1. **Satu migrasi rename + widen (tanpa ubah angka):** A1, A3, A4, A5, C1, E1–E3. Seperti P331–P334; `db:reconcile` dan tes harus lolos tanpa perubahan logika.
2. **Perubahan struktur kecil:** B1, A6, C3, C5 (tambah kolom/ubah enum, backfill dari data yang ada).
3. **Buang duplikat:** C2, D3 (hapus kolom setelah kode tidak membacanya).
4. **Keputusan user dulu:** A2, A7, E5.

Data produksi dan logistik di Neon perlu dicek sebelum langkah 2–3 (backfill vs reset).

## 5. Status (01/12/2026, sesudah P342–P353)

| Temuan | Status |
| --- | --- |
| A1, A3, A4, A5, B1, C1, C2, C3, C4, C5 | **Selesai — P342** (migrasi `logistics_production_names`) |
| A2 | **Selesai — P342**: `production_issue` / `auxiliary_issue` di kedua sisi |
| A6, A7 | **Selesai — P345**: Production Receipt bernomor sendiri `PRC_<unit>_…` dengan Tanggal Terima diketik |
| D2, D3 | **Selesai — P345**: inbox menjadi `connect_prd_issue(_line)` tanpa salinan label Unit / gudang; `prd_receipt` hanya menyimpan miliknya |
| E1 | **Diterima** (user 30/11/2026: singkatan boleh selama konsisten) |
| B4, E4, E6 | Diterima, seperti tertulis |
| B3, E2 | **Selesai — P354** (E2: hanya `doc_date` → `job_order_date`) |
| B2, C7, D1, E3 | Diterima (review tabel 01/12/2026) |
| C6, E5 | **Terbuka** — keputusan user |
