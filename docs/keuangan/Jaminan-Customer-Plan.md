# Jaminan Customer — Rencana

> Status: **rencana, belum disetujui dan belum dibangun (P387).** Jawaban user
> 14/12/2026 sudah dimasukkan; sisa pertanyaan ada di §7.

## 1. Kasus

Sales hanya butuh 2.000 pcs bahan, tetapi supplier punya MoQ 5.000. Kita tetap
membeli 5.000 lewat Purchase Order biasa. Untuk 3.000 sisanya, customer
membayar **jaminan**: uangnya masuk ke bank kita sebagai jaminan agar customer
pesan lagi. Kalau customer pesan lagi, jaminan dikembalikan.

Jaminan berjalan **paralel** dengan alur penjualan dan pembelian, dan tidak
mengubah keduanya.

| # | Dokumen | Yang terjadi |
| --- | --- | --- |
| 1 | PO Customer 2.000 | – |
| 2 | Purchase Order 5.000 (MoQ) | seperti biasa |
| 3 | **Tagihan Jaminan** (`JMN/…`), merujuk PO Customer | tagihan, tanpa jurnal |
| 4 | Penerimaan, tujuan **Penerimaan Jaminan** | Dr Bank / Cr Titipan Jaminan Customer. Saldo jaminan naik |
| 5 | … customer pesan lagi … | – |
| 6 | Pengeluaran, tujuan **Pengembalian Jaminan** | Dr Titipan Jaminan Customer / Cr Bank. Saldo jaminan turun |

## 2. Padanan

- **Industri EMS / contract manufacturing**: *material liability* atau *NCNR*. Customer menanggung bahan lebih karena MoQ.
- **SAP**: *special G/L indicator* untuk jaminan yang diterima. Item terbuka per customer ada di akun liabilitas sendiri, terpisah dari piutang biasa. Pola di sini sama.
- **NetSuite**: *Customer Deposit* yang dikaitkan ke Sales Order, lalu di-refund.
- **Odoo / Business Central / Accurate**: tidak ada fitur khusus; dicatat sebagai penerimaan ke akun "Titipan / Deposit Customer".

## 3. Keputusan

| # | Keputusan |
| --- | --- |
| JM1 | **Tagihan Jaminan adalah dokumen sendiri** di Finance (`fin_customer_deposit`, nomor `JMN/YYYY/MM/NNNN`, satu seri, tanpa `-NP`). Dokumen ini berdiri sendiri dan **tidak memposting apa pun**. |
| JM2 | **Rujukan ke PO hanya keterangan asal** (user, 14/12/2026): dokumen menyebut PO Customer lewat pasangan lemah (§3.1), untuk menjawab "jaminan ini muncul atas order apa". Rujukan ini tidak membatasi nilai, tidak memotong apa pun, dan tidak ikut menutup PO. Customer diambil dari PO tersebut dan terkunci setelah disimpan. |
| JM3 | **Di luar PPN dan PPh** (user). Tidak ada Faktur Pajak, Bukti Potong, DPP, atau Kena PPN. |
| JM4 | **Tanpa batas nilai** (user). Satu PO Customer boleh punya beberapa Tagihan Jaminan. |
| JM5 | **Currency mengikuti PO Customer** (user). Diterima dan dikembalikan hanya lewat Kas & Bank dengan currency yang sama (MC14). |
| JM6 | **Bukan hutang / piutang secara operasional**: tidak ada AR item, tidak masuk Buku Piutang, Umur Piutang, Saldo Piutang, dan tidak bisa dipotong ke Invoice. **Di General Ledger lawannya tetap akun liabilitas** *Titipan Jaminan Customer*, yang wajib Partner Customer. Akun ini berupa Control Account, sehingga jurnal manual tidak bisa menyentuhnya. Akunnya diatur di Account Mapping (`customer_deposit_account`), dan starter chart menambahkannya di 2.1.4. |
| JM7 | **Saldo jaminan disimpan di dokumen**, dalam empat kolom: `received_amount`, `refunded_amount`, dan twin `base_` masing-masing. Kolom ini diisi oleh posting Penerimaan dan Pengeluaran lewat fungsi modul jaminan, dengan dokumen dikunci (pola P132). Ada CHECK: 0 ≤ dikembalikan ≤ diterima. Saldo = diterima − dikembalikan, tidak disimpan. |
| JM8 | **Pemakaian saldo diserahkan ke user**: kapan dan berapa yang dikembalikan, boleh bertahap. Pengembalian tidak boleh melebihi saldo, dan tidak perlu menunggu tagihan lunas. |
| JM9 | **Jaminan hangus tidak masuk scope ini** (user). Kasusnya ada dan akan dibahas sendiri (§6). |

### 3.1 Siklus dan aturan

- **Draft → *Terbitkan* → Diterbitkan → *Tutup* (alasan) → Ditutup.**
- *Batalkan* (alasan) berlaku untuk Draft, atau untuk Diterbitkan yang belum pernah menerima pembayaran.
- *Tutup* hanya bisa dilakukan saat saldo 0. Penutupan ini menghentikan sisa tagihan yang tidak akan dibayar, dan tidak menulis jurnal.
- Field header:
  - PO Customer: dipilih sekali, lalu terkunci. Pasangan lemah `source_doc_type_id` / `source_doc_id` + `source_no`, karena Finance tidak memasang FK ke dokumen Sales (§3.1).
  - Customer dan currency: diambil dari PO Customer.
  - Tanggal dan Jatuh Tempo.
  - Nilai (`amount`): ditentukan user, lebih dari 0.
  - Uraian: wajib, dicetak nanti. Diisi awal dengan teks "Jaminan bahan atas PO Customer …".
  - Rekening Pembayaran: bank dengan currency yang sama.
  - Catatan.
- **Status bayar** (dibaca, bukan state): *Belum Dibayar* / *Sebagian* / *Lunas* dari `received_amount` terhadap `amount`. Di samping status ditampilkan **Saldo Jaminan**.
- Izin: `CUSTOMER_DEPOSIT_VIEW / _CREATE / _EDIT / _ISSUE / _CANCEL / _CLOSE`, menu Finance › **Jaminan** › *Tagihan Jaminan* (`/finance/deposit`), letaknya di antara Invoice dan Kas & Bank. Migrasi memberikan izin ini ke setiap role yang memegang `SALES_ADVANCE_*` yang sepadan.

### 3.2 Penerimaan Jaminan (tujuan baru, In)

- Key `deposit_receipt`, partner Customer, menyelesaikan `fin_customer_deposit`, `withholding: false`.
- Satu baris adalah satu tagihan. Nilainya ≤ sisa tagihan (`amount − received_amount`), tanpa kelebihan bayar (P85).
- Posting:
  - Dr Kas & Bank / Cr Titipan Jaminan Customer (customer), pada kurs terima bank (base = yang dibawa uang, sama seperti uang muka, MC9).
  - Penulisan Cash Bank Book.
  - `recordDepositReceived` menambah `received_amount` dan `base_received_amount`.
- Tujuan ini dibuat terpisah dari *Penerimaan dari Customer*, karena tujuan itu membawa PPh dan PPN. Konsekuensinya, satu transfer customer yang sekaligus membayar invoice dan jaminan dicatat sebagai dua Penerimaan (§7 Q2).

### 3.3 Pengembalian Jaminan (tujuan baru, Out)

- Key `deposit_refund`, partner Customer, menyelesaikan `fin_customer_deposit`, `withholding: false`.
- Satu baris adalah satu tagihan, nilainya ≤ saldo.
- Posting:
  - Dr Titipan Jaminan Customer (customer) / Cr Kas & Bank.
  - Bank valas melepas uangnya pada rata-ratanya (P37).
  - Titipan dilepas pada **kurs bawaan jaminan itu**, yaitu `(base_received − base_refunded) ÷ (received − refunded)`. Pelepasan terakhir mengambil sisa base persis (`relieve`, `fx.ts`).
  - Bila ada selisih antara dua base, dibukukan ke *Account Selisih Kurs*.
  - Overdraw ditolak (P221).
  - `recordDepositRefunded` menambah `refunded_amount` dan `base_refunded_amount`.
- Dalam rupiah tidak ada selisih apa pun.

## 4. Perubahan

### 4.1 Skema (satu migrasi `customer_deposit`)

- `enum CustomerDepositStatus { Draft, Issued, Closed, Cancelled }`.
- `fin_customer_deposit`:
  - `deposit_no` (unik), `deposit_date`, `due_date`, `partner_id` → `m_partner`, `currency_id` → `ref_currency`.
  - `source_doc_type_id`, `source_doc_id`, `source_no`.
  - `cash_bank_id` → `m_cash_bank` (opsional), `description`, `notes`.
  - `amount`, `received_amount`, `refunded_amount`, `base_received_amount`, `base_refunded_amount` (`Decimal(18,2)`).
  - `status`, `status_reason`, plus kolom authorship dan timestamp.
  - CHECK `amount > 0`, `0 ≤ received ≤ amount`, `0 ≤ refunded ≤ received`.
- Izin, tipe dokumen *Tagihan Jaminan* (ditambahkan di akhir daftar seed), mapping `customer_deposit_account`.
- `DBML/erp.dbml.md` (Bagian B, ERP) diperbarui dalam perubahan yang sama.

### 4.2 Kode

| Berkas | Perubahan |
| --- | --- |
| `lib/erp/customer-deposit.ts` (+ `-workflow.ts`) | simpan, Terbitkan, Batalkan, Tutup; pembacaan list dan detail; `depositsToSettle` (untuk Pilih Tagihan); `recordDepositReceived` / `recordDepositRefunded` |
| `lib/erp/cash-bank-purposes.ts` | dua tujuan baru dan jenis dokumen `fin_customer_deposit` |
| `lib/erp/cash-bank-tx.ts`, `cash-payment.ts` | jalur posting per jenis; sumber tagihan lewat fungsi modul jaminan |
| `app/actions/customer-deposit.ts`, `app/(erp)/finance/deposit/…` | register (`DocumentRegister`), form (header → tab → Riwayat), halaman dokumen dengan tab *Pembayaran* yang berisi Penerimaan dan Pengembalian yang menyentuhnya |
| `lib/erp/settings` / Account Mapping, `scripts/lib/starter-accounts.ts` | akun Titipan Jaminan Customer |
| `scripts/reconcile.ts` | cek di §4.3 |

### 4.3 `db:reconcile`

- `received_amount` = Σ baris Penerimaan Jaminan posted; `refunded_amount` = Σ baris Pengembalian Jaminan posted; begitu pula twin base-nya.
- Akun Titipan Jaminan Customer di GL, per customer, dalam base = Σ (`base_received − base_refunded`) tagihannya.
- Tagihan Ditutup bersaldo 0.

## 5. Langkah bangun

1. Skema, Tagihan Jaminan, menu, izin, mapping, dan starter chart.
2. Penerimaan Jaminan (rupiah dan valas).
3. Pengembalian Jaminan dengan selisih kurs.
4. Cek `db:reconcile`, test alur (`tests/customer-deposit.test.ts`: terima sebagian, terima penuh, kembali bertahap, valas), dan Script Penjelasan.

## 6. Di luar scope ini

- **Jaminan hangus** (customer tidak pesan lagi): misalnya aksi *Hangus* dengan jurnal Dr Titipan / Cr Pendapatan Lain-lain, atau penyerahan bahan ke customer.
- Memotong jaminan ke Invoice (seperti Penerapan Kredit).
- Penerimaan gabungan invoice + jaminan dalam satu transaksi.
- Laporan *Saldo Jaminan Customer*. Untuk sementara register menampilkan Saldo per tagihan, dan General Ledger menampilkannya per customer.
- Penandaan stok bahan sisa sebagai milik customer.
- Cetak tagihan.

## 7. Pertanyaan terbuka

| # | Pertanyaan | Usulan |
| --- | --- | --- |
| Q1 | Rujukan "PO" yang dimaksud **PO Customer** atau Purchase Order supplier? | **PO Customer**, karena tagihannya ditujukan ke customer, sehingga customer dan currency langsung diambil dari situ. Kalau yang dimaksud PO supplier, tagihan harus memilih customernya sendiri, dan currency-nya mengikuti PO supplier. |
| Q2 | Penerimaan Jaminan sebagai tujuan sendiri, atau digabung ke *Penerimaan dari Customer*? | Tujuan sendiri (§3.2). |
| Q3 | Menu: grup baru *Jaminan* di Finance, atau di bawah grup *Uang Muka*? | Grup baru: secara akuntansi jaminan bukan uang muka. |
| Q4 | **Deviation check**: `accounting/open-items` §3 menyatakan dokumen sumber tidak memegang saldonya sendiri. JM6/JM7 sengaja menaruh jaminan di luar open item, dengan saldo di dokumen. | **D**, pengecualian lokal, dicatat di `KNOWLEDGE.md`. Atau **A**: jaminan dibuat sebagai AR item tipe baru di bukunya sendiri. Ini lebih berat, dan bertentangan dengan keputusan "bukan hutang / piutang". |
