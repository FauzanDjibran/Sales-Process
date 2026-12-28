# Daftar Placeholder

Setiap `[nama]` di template diganti data saat dicetak. Teks tanpa kurung adalah teks tetap.
Baris barang hanya diisi di baris pertama; baris itu berulang untuk setiap barang.
Semua tanggal dicetak `dd/mm/yyyy`.

## Kop dan tanda tangan (semua dokumen)

| Placeholder | Sumber |
| --- | --- |
| `[company_logo]` `[company_name]` `[company_address]` `[company_contact]` `[company_city]` | Profil Perusahaan |
| `[<slot>_name]` `[<slot>_signature]` | Tanda Tangan Dokumen, slot menurut `sys_doc_signature.slot_key` |

## Isi yang sama di banyak dokumen

| Placeholder | Sumber |
| --- | --- |
| `[partner_label]` `[partner_name]` | `m_partner` |
| `[partner_address]` | `m_partner_address` yang dipilih dokumen; Uang Muka: alamat di PO Customer; PO: alamat supplier bertanda Penagihan, bila tidak ada yang pertama |
| `[po_no]` | `sal_customer_order.po_no` (No. Referensi Customer) |
| `[item_label]` `[item_name]` | `m_item` |
| `[uom_label]` | `ref_uom` |
| `[line_no]` `[qty]` `[price]` `[discount_amount]` | baris dokumen; Uang Muka: baris PO Customer |
| `[line_note]` | `note` pada baris dokumen |
| `[note]` | `note` dokumen |
| `[term_name]` | `ref_payment_term` di PO Customer |
| `[bank_name]` `[bank_branch]` `[bank_account_no]` `[bank_account_holder]` | `m_cash_bank` yang dipilih dokumen |
| `[ppn_rate]` `[ppn_factor]` | tarif dan faktor (11/12) yang tersimpan di dokumen |
| `[terbilang]` | dibuat dari `[total_amount]` |

## Per dokumen

| Template | Tabel | Khusus |
| --- | --- | --- |
| Sales Order | `sal_order` | `[sample_code]` = `m_item.sample_code`; `[bpom_status]` **belum ada sistemnya, dicetak kosong** |
| Delivery Order | `sal_delivery_order` | `[order_no]` = nomor Sales Order barisnya, bisa lebih dari satu |
| Surat Jalan | `log_delivery_note` | `[partner_role]` = Pelanggan atau Supplier; `[source_noun]` `[source_no]` = dokumen sumber (Delivery Order, Purchase Return, Keputusan Retur); `[tracking_no]` `[expiry_date]` per lot |
| Purchase Order | `pur_order` | `[warehouse_name]` = Gudang Tujuan; `[line_amount]` = nilai baris sesudah diskon |
| Request Order | `pur_request` | `[requester]` `[needed_date]` |
| Invoice | `fin_ar_invoice` | `[dn_no]` per baris; `[advance_nos]` = Uang Muka yang dipotong; lihat di bawah |
| Uang Muka | `fin_ar_advance` | `[line_amount]` dan `[subtotal_amount]` = nilai PO Customer; `[amount]` = nilai uang muka; `[doc_title]` = INVOICE UANG MUKA atau PROFORMA INVOICE |
| Master | — | kerangka umum, bukan dokumen sistem |

Angka Invoice yang bukan satu kolom:

- `[subtotal_amount]` = `amount`
- `[full_ppn_amount]` = `ppn_amount + advance_ppn_amount`
- `[face_amount]` = `dpp_amount + full_ppn_amount`
- `[advance_amount]` = −(`advance_dpp_amount + advance_ppn_amount`)
