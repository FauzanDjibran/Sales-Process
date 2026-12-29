# 09 Retur pembelian — keputusan, Credit Note dan barang pengganti

> P383–P385, P392, P393, P423, P424, P431. Rencana dan pohon keputusan: `docs/pembelian/Purchase-Return-Decision-Plan.md`. Bentuknya cermin retur penjualan (`Script Penjelasan/Sales Return/`).

| Bagian | File (`src/lib/erp/`) |
| --- | --- |
| Purchase Return | `purchase-return.ts` |
| Barang keluar, dinilai sudah atau belum ditagih | `delivery-note.ts` (purpose `purchase_return`) |
| Keputusan, Posisi Retur, tutup sendiri | `purchase-return-decision.ts` |
| Ganti Uang | `ap-credit-note.ts` |
| Ganti Barang, Dikembalikan | `receipt-note.ts` (purpose `return_redelivery`) |
| Dana kembali dari supplier | purpose `supplier_refund` di `cash-bank-purposes.ts` |

## 1. Satu pertanyaan yang menentukan semuanya

**Saat barang keluar, apakah supplier sudah menagihnya?** Dinilai per baris ketika Delivery Note diposting. Invoice Pembelian yang masih Draft belum dianggap menagih.

```
Purchase Return RTB/… (Pembelian › Retur, dengan persetujuan)          tanpa jurnal
      │
      ▼
Delivery Note SJ/…, Tujuan Retur Pembelian                             barang keluar dari stok
      │
      ├─ BELUM ditagih ─► Invoice Pembelian menagih qty terima − retur.  Selesai.
      │
      └─ SUDAH ditagih ─► nilainya menunggu di Penampung Retur Pembelian
                               │
                               ▼
                 Keputusan Retur Pembelian KRB/… (Pembelian › Retur)   tanpa jurnal
                               │
                               ├─ Ganti Uang    ─► Credit Note Pembelian CNP/…  ─► kredit supplier
                               ├─ Ganti Barang  ─► Receipt Note, No. Stok baru
                               └─ Dikembalikan  ─► Receipt Note, No. Stok yang dulu dikirim
```

**Kenapa dibedakan?** Sebelum ditagih, kita belum berhutang untuk barang itu, jadi cukup tidak ditagih. Sesudah ditagih, hutang dan PPN Masukannya sudah tercatat, sedangkan kita belum tahu supplier akan memberi uang atau barang. Penampung menyimpan nilainya sampai jelas.

## 2. Jurnal

| Kejadian | Debit | Kredit |
| --- | --- | --- |
| Barang keluar, belum ditagih | Barang Diterima Belum Ditagih | Persediaan |
| Barang keluar, sudah ditagih | **Penampung Retur Pembelian** | Persediaan |
| Ganti Uang (Credit Note) | Hutang Usaha · Hutang PPh | **Penampung Retur Pembelian** · PPN Masukan |
| Ganti Barang / Dikembalikan (Receipt Note) | Persediaan | **Penampung Retur Pembelian** |

Dua nilai bertemu saat barang keluar:

- **Debit** memakai nilai saat barang diterima (harga PO).
- **Kredit Persediaan** memakai rata-rata gudang hari itu.
- Bedanya langsung ke **Selisih Retur Pembelian**, jadi langkah berikutnya tidak menimbulkan selisih baru. Satu-satunya pengecualian adalah pembulatan rupiah di Credit Note, ke akun yang sama.

Penampung adalah **aset** per supplier: supplier masih berutang uang atau barang kepada kita. Akun ini kembali ke nol setelah semua retur diputuskan dan dijalankan.

## 3. Contoh A: belum ditagih

Terima 100 pcs × 10.000, belum ada Invoice. Diretur 30. Rata-rata gudang saat keluar 10.200.

| Langkah | Debit | Kredit | Barang Diterima Belum Ditagih |
| --- | --- | --- | --: |
| Terima 100 | Persediaan 1.000.000 | Barang Diterima Belum Ditagih 1.000.000 | 1.000.000 |
| Kirim retur 30 | Barang Diterima Belum Ditagih 300.000 · Selisih 6.000 | Persediaan 306.000 | 700.000 |
| Invoice 70 | Barang Diterima Belum Ditagih 700.000 · PPN Masukan 77.000 | Hutang Usaha 777.000 | 0 |

Tidak ada keputusan dan tidak ada Credit Note. Bila 30 pcs itu masih dibutuhkan, beli lagi lewat **Purchase Order baru**.

## 4. Contoh B: sudah ditagih

Beli 100 pcs × 10.000, PPN efektif 11 %, sudah ditagih. Diretur 30: 15 uang, 10 barang, 5 dikembalikan. Rata-rata gudang saat keluar 10.200.

| Langkah | Debit | Kredit | Penampung |
| --- | --- | --- | --: |
| Delivery Note 30 | Penampung 300.000 · Selisih 6.000 | Persediaan 306.000 | 300.000 |
| Keputusan 15 / 10 / 5 | – | – | 300.000 |
| Credit Note 15 | Hutang Usaha 166.500 | Penampung 150.000 · PPN Masukan 16.500 | 150.000 |
| Receipt Note 10 (Ganti Barang) | Persediaan 100.000 | Penampung 100.000 | 50.000 |
| Receipt Note 5 (Dikembalikan) | Persediaan 50.000 | Penampung 50.000 | 0 |

Hutang Usaha hanya turun untuk 15 pcs yang diganti uang. Untuk 15 lainnya Invoice tetap berlaku, karena barangnya tetap kita terima.

Contoh B dijalankan `tests/purchase-return-decision.test.ts`, bersama pembelian per box dengan PPh dan pembelian USD. Contoh A memakai aturan yang diuji `tests/purchase-return-dn.test.ts` dengan angka lain.

## 5. Aturan tiap langkah

**Purchase Return.** Satu Purchase Order Barang. Barisnya dari Receipt Note yang sudah diposting, dalam satuan PO. Retur hidup atas satu baris tidak melebihi yang diterima. Draft → Diajukan → Open → Ditutup (sendiri, setelah semua dikirim).

**Delivery Note.** Hanya lot dari Receipt Note asalnya, status stok apa pun. Satu Delivery Note satu gudang.

**Keputusan Retur Pembelian.**
- Mengambil dari **satu Delivery Note**. Hanya baris yang sudah ditagih yang ditawarkan.
- Qty yang dikirim adalah **saldo**, boleh diputuskan bertahap. Tombol *Bagi* memecah satu barang ke beberapa hasil.
- Draft pun menahan qty. Dibatalkan dan Ditolak melepas semuanya. *Tutup* mengembalikan yang belum dijalankan ke saldo.
- Menutup sendiri setelah semua barisnya dijalankan.

| Hasil | Dibuat di | Qty | Lot |
| --- | --- | --- | --- |
| **Ganti Uang** | Finance › Hutang › Credit Note Pembelian | terkunci, baris utuh, satu Credit Note per Invoice | – |
| **Ganti Barang** | Persediaan › Penerimaan Barang › Receipt Note, Tujuan *Penerimaan Retur Pembelian* | boleh bertahap | No. Stok **baru** |
| **Dikembalikan** | sama | boleh bertahap | **hanya lot yang dulu dikirim**, status boleh diubah |

Receipt Note dari keputusan **bukan penerimaan PO**: qty diterima PO tidak bertambah, barangnya tidak ditagih, dan belum bisa diretur lagi.

## 6. Sesudah Credit Note: kredit supplier

Credit Note melahirkan item *Retur* di Buku Hutang, sebesar DPP + PPN − PPh. **Invoice tidak dipotong otomatis.**

| Jalan | Dokumen | Keadaan |
| --- | --- | --- |
| Supplier mengembalikan uang | Finance › Kas & Bank › Penerimaan, tujuan *Pengembalian Dana dari Supplier*: Dr Kas & Bank / Cr Hutang Usaha | **ada** (P431), boleh bertahap |
| Dipotongkan ke Invoice yang belum lunas, termasuk Invoice asalnya | Finance › Hutang › **Penerapan Kredit Pembelian** (`PKB/…`): rupiah tanpa jurnal, valas hanya selisih kurs | **ada** (P432), boleh bertahap |

Pada contoh B, supplier mentransfer 166.500 (atau 66.500 lalu 100.000) dan item Retur menjadi 0.

**Bila Invoice-nya belum dibayar sama sekali**, tidak perlu ada uang yang kembali. Contoh: Invoice 20 pcs × 10.000 + PPN = 222.000, lalu 5 pcs diretur dengan hasil Ganti Uang.

| Langkah | Sisa kredit | Sisa Invoice |
| --- | --- | --- |
| Credit Note Pembelian 55.500 diposting | 55.500 | 222.000 |
| Penerapan Kredit Pembelian 55.500 ke Invoice yang sama | 0 | 166.500 |
| Pengeluaran 166.500 | 0 | 0, *Lunas* |

Draft Penerapan Kredit dan Draft pengembalian dana saling menahan kredit yang sama. Yang memakai kredit terlihat di tab *Penggunaan Kredit* pada Credit Note-nya.

## 7. Yang ditolak

| Percobaan | Kenapa |
| --- | --- |
| Memutuskan 31 dari 30 yang dikirim | *Melebihi sisa*; Draft ikut dihitung |
| Keputusan bertanggal sebelum Delivery Note | *Tidak boleh sebelum barang dikirim* |
| Credit Note kedua atas baris yang sama | satu baris Ganti Uang hanya di satu Credit Note hidup |
| Ganti Barang dengan No. Stok yang sudah ada | barang pengganti adalah barang baru; ditolak saat Posting |
| Dikembalikan dengan lot lain | hanya lot yang dulu dikirim |
| *Tutup* selagi ada Credit Note atau Receipt Note Draft atas keputusan itu | posting atau batalkan dulu |

Akun yang harus diisi di Account Mapping: *Penampung Retur Pembelian* dan *Selisih Retur Pembelian*.

## 8. Melihat keadaannya

Tab ***Posisi Retur*** di Purchase Return: Dikirim · Sebelum Invoice · Belum Diputuskan · tiap hasil *dijalankan / diputuskan*.

Dari Delivery Note sampai hasilnya:

```sql
SELECT n.dn_no, i.item_label, l.base_qty AS dikirim, l.is_invoiced AS sudah_ditagih,
       l.base_held_amount AS masih_ditahan,
       k.decision_no, k.status, d.outcome, d.base_qty AS diputuskan, d.settled_qty AS dijalankan
FROM log_delivery_note n
JOIN log_delivery_note_line l ON l.delivery_note_id = n.id
JOIN m_item i ON i.id = l.item_id
LEFT JOIN pur_return_decision_line d ON d.delivery_note_line_id = l.id
LEFT JOIN pur_return_decision k ON k.id = d.decision_id
WHERE n.purpose = 'purchase_return' AND n.status = 'Posted'
ORDER BY n.dn_date, n.dn_no, l.line_no, k.decision_no, d.line_no;
```

`masih_ditahan` kosong berarti barang itu belum ditagih saat keluar, jadi tidak pernah menunggu.

Kredit supplier yang masih terbuka:

```sql
SELECT p.partner_label, c.credit_no, c.credit_date, i.original_amount, i.paid_amount AS dikembalikan,
       i.original_amount - i.paid_amount - i.current_balance AS dipotongkan, i.current_balance AS sisa
FROM fin_ap_item i
JOIN fin_ap_credit_note c ON c.ap_item_id = i.id
JOIN m_partner p ON p.id = i.partner_id
WHERE i.item_type = 'Return' AND i.current_balance <> 0
ORDER BY p.partner_label, c.credit_date;
```

`npm run db:reconcile` membuktikan, antara lain: Penampung = yang masih ditahan, per supplier; keputusan hidup tidak melebihi yang dikirim; yang dijalankan = dokumen yang diposting; *Dikembalikan* hanya lot yang dulu keluar.

## 9. Belum ada

- Kredit supplier dipotongkan ke Tagihan Lain-lain Pembelian.
- Klaim yang direlakan (*Tidak Diganti*): qty-nya tetap *Belum Diputuskan* dan nilainya tetap di Penampung.
- Retur jasa, barang tanpa Kelola Stok dan bonus; Nota Retur di modul Pajak.
