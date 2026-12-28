# Sales Return — nilai, query dan cek ujung ke ujung

## 1. Satu barang, dari kirim sampai kredit

| Tahap | Dari mana nilainya | Account |
| --- | --- | --- |
| Delivery Note | rata-rata bergerak saat keluar, disimpan per lot | Dr Barang Terkirim Belum Ditagih / Cr Persediaan |
| Receipt Note retur | bagian kumulatif biaya keluar lot itu | Dr Persediaan / Cr Barang Terkirim Belum Ditagih (belum ditagih) atau Penampung Retur Penjualan (sudah ditagih) |
| Invoice (Kasus A) | harga PO Customer untuk qty kirim − retur | Dr Piutang / Cr Penjualan · PPN Keluaran; Dr HPP / Cr Barang Terkirim Belum Ditagih |
| Credit Note (Kasus B), dari Keputusan Retur *Ganti Uang* (P421) | bagian kumulatif baris Invoice | Dr Retur Penjualan · PPN Keluaran / Cr Piutang; Dr Penampung Retur Penjualan / Cr HPP |
| Delivery Note *Ganti Barang* / *Dikembalikan* (Kasus B, P421) | rata-rata bergerak saat keluar | Dr Penampung Retur Penjualan ± Selisih Retur Penjualan / Cr Persediaan |
| Penerapan Kredit | nilai yang dipotong | rupiah: tanpa jurnal |
| Pengembalian Dana | nilai yang dikembalikan | Dr Piutang / Cr Kas & Bank |

Dua sisi yang terpisah: **stok dan nilainya** digerakkan Receipt Note, **pendapatan, PPN dan piutang**
digerakkan Credit Note. Barang yang kembali sebelum ditagih hanya menyentuh sisi pertama.

## 2. Keadaan satu Sales Return

```sql
SELECT r.return_no, r.status, r.reason, i.item_label, dn.dn_no,
       l.base_qty AS diretur, l.received_qty AS diterima, l.base_qty - l.received_qty AS sisa
FROM sal_return r JOIN sal_return_line l ON l.return_id = r.id
JOIN m_item i ON i.id = l.item_id
JOIN log_delivery_note dn ON dn.id = l.delivery_note_id
WHERE r.return_no = 'SR/2026/11/0001';
```

## 3. Baris Delivery Note: keluar, kembali, ditagih

```sql
SELECT dn.dn_no, l.line_no, i.item_label, l.base_qty AS keluar, l.returned_qty AS kembali,
       l.base_cost_amount AS nilai_keluar,
       (SELECT COALESCE(SUM(il.qty), 0) FROM fin_ar_invoice_line il JOIN fin_ar_invoice v ON v.id = il.invoice_id
         WHERE il.delivery_note_line_id = l.id AND v.status = 'Posted') AS ditagih
FROM log_delivery_note dn JOIN log_delivery_note_line l ON l.delivery_note_id = dn.id
JOIN m_item i ON i.id = l.item_id
WHERE dn.dn_no = 'SJ/2026/11/0001';
```

`kembali − (keluar − ditagih)` = ruang Credit Note atas baris itu.

## 4. Lot yang kembali, dengan nilai dan statusnya

```sql
SELECT n.rn_no, n.rn_date, t.tracking_no, s.status_label, t.base_qty, t.base_cost_amount,
       dt.base_qty AS keluar, dt.base_cost_amount AS biaya_keluar
FROM log_receipt_note n
JOIN log_receipt_note_line l ON l.receipt_note_id = n.id
JOIN log_receipt_note_tracking t ON t.receipt_note_line_id = l.id
JOIN sys_stock_status s ON s.id = t.stock_status_id
JOIN log_delivery_note_tracking dt ON dt.id = t.source_tracking_id
WHERE n.purpose = 'sales_return' AND n.status = 'Posted'
ORDER BY n.rn_date, n.rn_no;
```

## 5. Kredit customer yang masih terbuka

```sql
SELECT p.partner_label, c.credit_no, c.credit_date, i.original_amount, i.paid_amount AS dikembalikan,
       i.current_balance AS sisa
FROM fin_ar_item i
JOIN fin_ar_credit_note c ON c.ar_item_id = i.id
JOIN m_partner p ON p.id = i.partner_id
WHERE i.item_type = 'Return' AND i.current_balance <> 0
ORDER BY p.partner_label, c.credit_date;
```

## 6. Ke mana sebuah kredit dipakai

```sql
SELECT a.application_no, a.application_date, a.status, v.invoice_no, l.amount, l.fx_difference
FROM fin_ar_credit_application_line l
JOIN fin_ar_credit_application a ON a.id = l.application_id
JOIN fin_ar_credit_note c ON c.id = l.credit_note_id
JOIN fin_ar_invoice v ON v.id = l.invoice_id
WHERE c.credit_no = 'CNS/2026/11/0001';
```

Pengembalian dananya ada di `fin_cash_bank_tx_line` dengan `doc_type` `fin_ar_credit_note`.
Halaman Credit Note menampilkan keduanya di tab *Penggunaan Kredit*.

## 6a. Receipt Note retur, keputusannya dan Credit Note-nya (P405, P421)

Keputusan Retur menyimpan `receipt_note_id`, dan Credit Note menyimpan `return_decision_id`.

```sql
SELECT n.rn_no, n.rn_date, k.decision_no, k.status AS status_keputusan,
       c.credit_no, c.status AS status_credit, c.total_amount
FROM log_receipt_note n
JOIN sal_return_decision k ON k.receipt_note_id = n.id
LEFT JOIN fin_ar_credit_note c ON c.return_decision_id = k.id
WHERE n.purpose = 'sales_return' AND n.status = 'Posted'
ORDER BY n.rn_date, n.rn_no, k.decision_no;
```

Tanpa Credit Note berarti keputusan itu belum dijalankan, atau hasilnya Ganti Barang / Dikembalikan (Delivery Note, script 08).

## 7. `npm run db:reconcile`

| Cek | Membuktikan |
| --- | --- |
| Retur hidup ≤ yang keluar; Ditutup hanya memegang yang diterima | script 01 |
| Sales Return Open yang semuanya kembali sudah Ditutup | tutup otomatis jalan |
| `received_qty` dan `returned_qty` = Σ Receipt Note retur posted | tidak ada penerimaan yang hilang |
| Lot tidak kembali melebihi qty atau nilai keluarnya | nilai yang kembali tidak berlebih |
| Receipt Note retur = Σ lot = jurnalnya | script 02 |
| Qty Invoice di antara kirim − retur dan kirim | script 03 |
| Credit Note hanya mengkredit yang kembali sesudah ditagih, ≤ baris Invoice, header = Σ baris | script 04 |
| Credit Note posted punya item Retur sebesar total dan jurnal | script 04 |
| Piutang Usaha = item Invoice − item Retur per customer | account cocok dengan AR item |
| Sisa Invoice = total − dibayar − retur diterapkan | penerimaan membaca angka yang benar |
| Baris Penerapan posted = entri buku yang ditulisnya | script 05 |
| Item Retur: asal − dipakai − dikembalikan = saldo; `paid_amount` = refund posted | script 05 |
| PPN Keluaran GL + PPN Credit Note = faktur | Nota Retur belum dimodelkan di modul Pajak |

Semua cek harus *agree*; satu yang gagal menampilkan barisnya.

## 8. Belum ada di sales return

| Hal | Menunggu |
| --- | --- |
| No. Nota Retur customer wajib untuk customer PKP (SR6) | modul Pajak dibuka |
| Nota Retur di `tax_faktur`, Perlu Pembetulan bukti potong (QR2) | modul Pajak dibuka |
| Kredit sebagai sumber dana di Penerimaan (SR18) | langkah 10 |
| QR1–QR4: Nota Retur non-PKP, batas waktu, faktur tanpa NSFP, penyajian kredit di Neraca | konsultan pajak |
