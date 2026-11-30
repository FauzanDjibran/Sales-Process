# Review Tabel per Tabel — konektor ERP ↔ Produksi

> Lembar kerja untuk review user (`Connector-Plan.md` langkah 8): apakah ada bahasa atau kolom yang verbose.
> Diambil dari skema lokal 01/12/2026 sesudah P353. `?` = boleh kosong. Kolom *Catatan user* diisi saat review;
> temuan yang disetujui menjadi satu migrasi rename seperti P342. Temuan terbuka dari `DB-Consistency-Review.md` §5
> (B2, B3, C6, C7, D1, E2, E3, E5) ikut dibahas di sini.

## 1. Salinan master (ERP → Produksi, dibaca Produksi, menu Master ERP)

| Tabel | Kolom | Catatan user |
| --- | --- | --- |
| `connect_acc_fiscal_period` | `id`, `fiscal_year_id`, `period_name`, `start_date`, `end_date`, `status`, `year_open`, `production_costed_at?` | |
| `connect_m_item` | `id`, `item_code`, `item_label`, `item_name`, `item_type`, `base_uom_id`, `track_stock`, `has_expiry`, `is_bjl`, `status` | |
| `connect_prd_bom` | `id`, `bom_code`, `bom_label`, `bom_name`, `item_id`, `target_grams`, `tolerance_grams`, `min_pieces`, `max_pieces`, `status` | |
| `connect_prd_bom_component` | `id`, `bom_id`, `item_id`, `base_qty`, `sort_order` | |
| `connect_prd_line` | `id`, `line_code`, `line_label`, `line_name`, `status` | |
| `connect_prd_rate_version` | `id`, `rate_code`, `rate_label`, `rate_name`, `status` | |
| `connect_prd_rate_version_line` | `id`, `version_id`, `unit_id`, `rate` | |
| `connect_prd_routing` | `id`, `routing_code`, `routing_label`, `routing_name`, `line_id?`, `status` | |
| `connect_prd_routing_step` | `id`, `routing_id`, `seq`, `unit_id`, `is_checkpoint`, `is_skippable` | |
| `connect_ref_unit` | `id`, `unit_code`, `unit_label`, `unit_name`, `workstation_id?`, `allow_reproses`, `has_qc`, `status` | |
| `connect_ref_unit_step` | `id`, `unit_id`, `seq`, `process` | |
| `connect_ref_uom` | `id`, `uom_code`, `uom_label`, `uom_name`, `status` | |
| `connect_ref_warehouse` | `id`, `warehouse_code`, `warehouse_label`, `warehouse_name`, `status`, `is_transit` | |
| `connect_ref_workstation` | `id`, `workstation_code`, `workstation_label`, `workstation_name`, `status` | |

## 2. Konektor dokumen dan pesan

| Tabel | Kolom | Catatan user |
| --- | --- | --- |
| `connect_log_stock_issue` | `id`, `issue_no`, `purpose`, `issue_date`, `unit_id`, `warehouse_id`, `note?` | |
| `connect_log_stock_issue_line` | `id`, `log_stock_issue_id`, `seq`, `item_id`, `tracking_no`, `expiry_date?`, `base_qty`, `base_cost_amount` | |
| `connect_log_stock_receipt` | `id`, `receipt_no`, `issue_no`, `receipt_date` | |
| `connect_prd_issue` | `id`, `issue_no`, `purpose`, `issue_date`, `unit_id`, `warehouse_id`, `value_mode`, `note?` | |
| `connect_prd_issue_line` | `id`, `prd_issue_id`, `seq`, `item_id`, `tracking_no`, `expiry_date?`, `job_no?`, `base_qty`, `grams?`, `base_cost_amount` | |
| `connect_prd_posting` | `id`, `source_doc_type_id`, `source_doc_id`, `source_no`, `posting_date`, `description`, `base_scrap_amount` | |
| `connect_prd_posting_cost` | `id`, `unit_id`, `rate_version_id`, `line_id?`, `grams`, `rate`, `base_process_amount`, `is_rework`, `partai_no?`, `tracking_no`, `prd_posting_id` | |
| `connect_prd_posting_move` | `id`, `prd_posting_id`, `item_id`, `base_amount` | |
| `connect_prd_receipt` | `id`, `receipt_no`, `issue_no`, `receipt_date` | |
| `connect_prd_usage` | `id`, `source_table`, `source_id`, `first_used_on` | |

## 3. Register No. Stok (dua salinan, P346)

| Tabel | Kolom | Catatan user |
| --- | --- | --- |
| `log_stock_tracking` | `id`, `tracking_no`, `tracking_date`, `item_id`, `source_doc_type_id?`, `source_doc_id?`, `source_no`, `source_partner_id?`, `expiry_date?`, `created_by`, `updated_by?`, `created_at`, `updated_at` | |
| `prd_tracking` | `id`, `tracking_no`, `item_id`, `expiry_date?`, `tracking_date`, `source_no`, `created_by`, `created_at` | |
| `prd_tracking_info` | `id`, `tracking_id`, `rate_version_id`, `routing_id?`, `grams?`, `form`, `created_by`, `created_at` | |

## 4. Dokumen serah terima yang berubah (P342, P345)

| Tabel | Kolom | Catatan user |
| --- | --- | --- |
| `log_stock_issue` | `id`, `issue_no`, `issue_date`, `status`, `purpose`, `warehouse_id`, `unit_id?`, `note?`, `base_cost_amount`, `journal_id?`, `status_reason?`, `created_by`, `updated_by?`, `created_at`, `updated_at`, `received_at?`, `received_by?` | |
| `log_stock_issue_line` | `id`, `stock_issue_id`, `line_no`, `item_id`, `base_qty`, `base_cost_amount`, `note?` | |
| `log_stock_issue_tracking` | `id`, `stock_issue_line_id`, `pick_no`, `tracking_id`, `location_id?`, `tracking_no`, `expiry_date?`, `base_qty`, `base_cost_amount`, `stock_status_id` | |
| `log_stock_receipt` | `id`, `receipt_no`, `purpose`, `receipt_date`, `status`, `from_unit_id?`, `warehouse_id`, `note?`, `base_cost_amount`, `value_mode?`, `base_written_off_amount`, `journal_id?`, `created_by`, `updated_by?`, `created_at`, `updated_at`, `source_doc_type_id?`, `source_doc_id?`, `source_no?`, `connect_prd_issue_id?`, `status_reason?` | |
| `log_stock_receipt_line` | `id`, `stock_receipt_id`, `line_no`, `item_id`, `base_qty`, `base_cost_amount` | |
| `log_stock_receipt_tracking` | `id`, `stock_receipt_line_id`, `seq`, `tracking_no`, `expiry_date?`, `job_no?`, `base_qty`, `grams?`, `base_cost_amount`, `location_id?`, `stock_status_id`, `tracking_id?` | |
| `prd_issue` | `id`, `issue_no`, `purpose`, `reason?`, `unit_id`, `warehouse_code`, `warehouse_name`, `issue_date`, `status`, `received_at?`, `note?`, `created_by`, `updated_by?`, `created_at`, `updated_at`, `value_mode`, `received_by?` | |
| `prd_issue_line` | `id`, `issue_id`, `line_no`, `item_id`, `tracking_id`, `job_id?`, `partai_id?`, `base_qty`, `grams?`, `base_cost_amount`, `from_bucket_id`, `transit_bucket_id` | |
| `prd_receipt` | `id`, `receipt_no`, `unit_id`, `status`, `note?`, `created_by`, `updated_by?`, `created_at`, `updated_at`, `connect_log_stock_issue_id`, `receipt_date`, `status_reason?` | |
| `prd_receipt_line` | `id`, `receipt_id`, `tracking_id`, `job_id?`, `bucket_id`, `connect_log_stock_issue_line_id` | |

