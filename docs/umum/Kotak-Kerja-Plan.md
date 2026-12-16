# Kotak Kerja — bagaimana tiap bagian tahu ada pekerjaan

> **Status (16/12/2026):** tahap 1 — kartu di tiap register alur penjualan dan pembelian,
> termasuk Finance dan gudang — **dibangun** (§7). Tahap 2, Kotak Kerja di Dashboard, masih
> usulan (§8). Urutan diubah atas arahan user: kartu per menu dulu, Dashboard kemudian.
> Pertanyaan user: *PO sudah dibuat — bagaimana orang gudang tahu ada barang akan datang?
> Barang sudah datang — bagaimana Finance tahu harus membuat invoice?* Asumsi: **tidak ada
> komunikasi di luar sistem** (tanpa WA, email, telepon).

## 1. Inti masalah

Setiap serah-terima antar bagian di ERP ini sudah tercatat sebagai **selisih antara dokumen
hulu dan dokumen hilir**:

| Hulu (selesai) | Hilir (belum) | Yang harus bergerak |
| --- | --- | --- |
| PO Open, `received_qty` < qty | Receipt Note | Gudang |
| Receipt Note Diposting, baris belum ditagih | Invoice Pembelian | Finance AP |
| Invoice / Uang Muka Pembelian terbuka | Pengeluaran | Kasir |
| PO Diajukan, PO Customer Diajukan, Sales Order Diajukan | Setujui / Tolak | Pemberi persetujuan |
| PO disetujui → Uang Muka Pembelian Draft (P388) | Terbitkan | Finance AP |
| Delivery Order Diterbitkan, sisa > 0 | Delivery Note | Gudang |
| Delivery Note Diposting, belum ditagih | Invoice Penjualan | Finance AR |
| Uang Muka / Invoice Penjualan terbuka | Penerimaan | Kasir |
| Stock Issue Dalam Perjalanan | Production Receipt | Unit produksi |
| Production Issue Dalam Perjalanan | Stock Receipt | Gudang |
| Transfer Kirim Dalam Perjalanan | Transfer Terima | Gudang tujuan |
| Sales Return Open, belum diterima | Receipt Note retur | Gudang |

Jadi **informasinya sudah ada di database**. Yang kurang hanya: *orangnya tidak tahu harus
membuka layar mana*. Kartu kerja di register (P369, P389, *Menunggu Diterima* di Stock
Receipt) menjawab sebagian, tetapi hanya bagi yang sudah membuka menunya.

## 2. Pilihan

| # | Solusi | Cara kerja | Kelebihan | Kekurangan |
| --- | --- | --- | --- | --- |
| A | **Kartu kerja per register** (sudah ada sebagian) | Kartu di atas register menghitung antrean masuk | Sudah dibangun; tanpa tabel baru | Tersebar; orang harus tahu menu mana; Invoice Pembelian, Invoice Penjualan, Delivery Note belum punya |
| B | **Notifikasi tersimpan** (lonceng) | Saat Setujui PO / Posting RN, tulis baris `sys_notification` ke penerima | Terasa "real-time"; familiar | Tabel baru dan kebenaran kedua; basi (notif tetap ada walau sudah dikerjakan orang lain, atau harus ditutup manual); penerima ditentukan per izin → semua pemegang izin dapat; tiap dokumen baru harus ingat menulis notif |
| C | **Kotak Kerja / Role Center** (Business Central *cues*, SAP Fiori *overview page*, NetSuite *Reminders*) | Dashboard menjadi daftar antrean milik user, **dihitung langsung dari status dokumen**, disaring izin + gudang (P301) + Unit (P260) | Tidak pernah basi: dikerjakan = hilang sendiri; tanpa tabel baru; satu tempat; memakai fungsi antrean kartu A | Bukan "dorongan": user harus membuka Dashboard (layar awal setelah login, jadi otomatis terbuka) |
| D | **Workflow / tugas eksplisit** (SAP *My Inbox*) | Tugas diberikan ke orang tertentu, dengan routing persetujuan | Jelas siapa | Berat; persetujuan bertingkat ditunda (C30); merawat aturan routing |
| E | **Catatan / mention di dokumen** (Odoo *chatter*) | Komentar di dokumen, @user muncul di kotak masuk orang itu | Untuk pengecualian: barang rusak, harga beda, minta dipercepat | Bukan untuk alur rutin; tabel baru |

## 3. Usulan: C (Kotak Kerja), dibangun di atas A; E nanti untuk pengecualian

**Aturan yang diusulkan:**

- **KK1 — Antrean adalah turunan, tidak disimpan.** Satu antrean = satu fungsi baca atas
  selisih hulu–hilir di §1. Tidak ada tabel notifikasi, tidak ada yang perlu "ditutup".
  (Sejalan dengan P132/P214: angka dibaca dari sumber kebenarannya.)
- **KK2 — Katalog antrean di kode** (seperti katalog purpose): kunci, judul, modul, **izin yang
  menindaklanjuti** (mis. `RECEIPT_NOTE_CREATE`), lingkup (gudang / Unit / tidak ada), fungsi
  baca dari modul pemilik (§3.1), dan tautan ke register atau dokumennya.
- **KK3 — Dashboard = Kotak Kerja.** Saat ini kosong (P309). Menampilkan hanya antrean yang
  izinnya dipegang user, dikelompokkan per modul, tiap kartu angka + tenggat (Terlambat / H-n,
  P369 K5). Kartu membuka Rincian; Rincian menaut ke dokumen sumber, tanpa tombol membuat
  dokumen berikutnya (P308 T1).
- **KK4 — Disaring lingkup user.** Gudang hanya melihat PO yang Gudang Tujuannya gudangnya
  (`log_user_warehouse`), Unit hanya kirimannya (`prd_user_unit`). PO tanpa Gudang Tujuan
  tampil ke semua pemegang izin.
- **KK5 — Kartu register (A) dan Kotak Kerja memakai fungsi yang sama**, jadi angkanya selalu
  sama di dua tempat.
- **KK6 — Antrean kosong tidak ditampilkan di Kotak Kerja** (beda dengan register, yang
  menampilkan `—`), supaya yang tampil hanya yang perlu dikerjakan.

**Jawaban dua pertanyaan user:**

1. *PO dibuat → gudang tahu*: begitu PO **disetujui** (Open), PO masuk antrean **Barang Akan
   Datang** di Kotak Kerja gudang tujuannya, dengan tanda *Datang ≤ 7 hari* / *Terlambat*.
   PO Draft / Diajukan belum muncul, karena belum pasti dipesan. Datanya sudah ada (kartu
   *PO Menunggu Diterima* di register Receipt Note).
2. *Barang datang → Finance tahu*: antrean baru **Receipt Note Belum Ditagih** — baris Receipt
   Note `purchase_receipt` Diposting yang belum dipakai Invoice Pembelian hidup, per supplier
   dan PO. Datanya sudah ada (`receiptNoteBilling`, kolom *Ditagih*), dan totalnya harus sama
   dengan saldo akun *Barang Diterima Belum Ditagih* (cek `db:reconcile` P129).
   Kartu yang sama juga dipasang di register Invoice Pembelian (A).

## 4. Antrean tahap pertama

| Modul | Antrean | Bagi pemegang |
| --- | --- | --- |
| Pembelian | PR Belum di-PO · PO Menunggu Persetujuan | `PURCHASE_ORDER_CREATE` · `PURCHASE_ORDER_APPROVE` |
| Persediaan | Barang Akan Datang (PO) · DO Siap Dikirim · Kiriman Produksi · Transfer Masuk · Retur Penjualan Menunggu Diterima | `RECEIPT_NOTE_CREATE` · `DELIVERY_NOTE_CREATE` · `STOCK_RECEIPT_CREATE` · `STOCK_TRANSFER_RECEIPT_CREATE` |
| Finance AP | Receipt Note Belum Ditagih · Uang Muka Pembelian Draft dari PO · Hutang Jatuh Tempo | `PURCHASE_INVOICE_CREATE` · `PURCHASE_ADVANCE_ISSUE` · `CASH_PAYMENT_CREATE` |
| Finance AR | Delivery Note Belum Ditagih · Piutang Jatuh Tempo | `SALES_INVOICE_CREATE` · `CASH_RECEIPT_CREATE` |
| Penjualan | PO Customer / Sales Order Menunggu Persetujuan | `*_APPROVE` |

Produksi punya Workspace Unit sendiri (Penerimaan per Unit), jadi tidak masuk Kotak Kerja ERP.

## 5. Ditunda

- **Angka di rail menu** (badge): butuh baca antrean di setiap halaman — mahal di Neon (P102).
  Pertimbangkan setelah Kotak Kerja terbukti, mungkin cukup satu angka total.
- **Catatan / mention di dokumen (E)**: untuk pengecualian, rencana sendiri.
- **Persetujuan bertingkat dan penugasan ke orang (D)**: C30.

## 6. Pertanyaan terbuka

| # | Pertanyaan | Usulan |
| --- | --- | --- |
| Q1 | Kotak Kerja menggantikan Dashboard kosong, atau menu sendiri? | Menggantikan Dashboard (layar pertama setelah login) |
| Q2 | Kapan dibangun? Memori proyek: proses dulu, kenyamanan belakangan (C32) | User menentukan; ini memperbaiki serah-terima, bukan sekadar pintasan |
| Q3 | PO tanpa Gudang Tujuan: tampil ke semua gudang? | Ya |
| Q4 | Ambang "dekat": 7 hari (P369) untuk semua antrean? | Ya, satu konstanta |

## 7. Tahap 1 — kartu per register (dibangun 16/12/2026)

Pola P369 (`QueueTiles`): angka + satu baris detail, klik membuka **Rincian** — baris di balik
angkanya, tiap baris bertaut ke dokumennya. Dihitung dari fungsi sumber yang sama dengan form
(sisa yang ditawarkan *Pilih …*), jadi kartu dan form tidak pernah berbeda angka. Tanpa tabel,
kolom, posting atau izin baru. Kode: `sales-overview.ts`, tambahan di `purchasing-overview.ts`,
`plannedAdvanceIds` di `purchase-order.ts`; tes `tests/work-tiles.test.ts`.

| Register | Kartu | Jenis | Sumber angka |
| --- | --- | --- | --- |
| **PO Customer** | Belum Dijadwalkan · Siap Ditagih | pemenuhan · keluar | `salesOrderOptions` (sisa belum di-SO) · `invoiceOptions` (baris SJ tanpa Invoice) |
| **Sales Order** | PO Customer Belum Dijadwalkan · Kirim ≤ 7 Hari, Belum di-DO · Terlambat Kirim | masuk · tenggat · tenggat | `salesOrderOptions` · `deliveryOrderOptions` (sisa belum di-DO, terkirim) |
| **Delivery Order** | Sales Order Belum di-DO · Terlambat Kirim · Kirim ≤ 7 Hari | masuk · tenggat · tenggat | `deliveryOrderOptions` · `deliveryNoteSources` (DO Diterbitkan, sisa kirim) |
| **Delivery Note** | DO Menunggu Dikirim · Terlambat Kirim · Kirim ≤ 7 Hari · Retur Pembelian Menunggu Dikirim | masuk · tenggat · tenggat · masuk | `deliveryNoteSources` · `shippableReturns` |
| **Receipt Note** | PO Menunggu Diterima · Terlambat Datang · Datang ≤ 7 Hari (P369) · **Retur Penjualan Menunggu Diterima** | masuk · tenggat · tenggat · masuk | `orderLinesToReceive` · `returnReceiptSources` |
| **Sales Return** | Menunggu Barang Kembali | pemenuhan | `returnReceiptSources` |
| **Purchase Return** | Menunggu Dikirim ke Supplier | pemenuhan | `shippableReturns` |
| **Invoice Penjualan** | Delivery Note Belum Ditagih | masuk | `invoiceOptions` |
| **Invoice Pembelian** | Receipt Note Belum Ditagih | masuk | `purchaseInvoiceOptions` |
| **Uang Muka Pembelian** | Dari PO, Menunggu Diterbitkan | masuk | Draft yang dibuat Setujui PO (P388) |
| Purchase Request, Purchase Order | (P369, tidak berubah) | | |
| Penerimaan, Pengeluaran | Saldo Kas & Bank · Tagihan Menunggu (P389, tidak berubah) | | |

Catatan:
- Kartu *Belum Ditagih* menjadi kuning bila ada baris yang menunggu **lebih dari 7 hari**
  sejak diterima / dikirim.
- *Dari PO, Menunggu Diterbitkan* menghitung Draft, yang biasanya dilarang (P369: tidak ada
  kartu "Draft belum diposting"). Pengecualian ini karena Draft itu dibuat **bagian lain**
  (Pembelian, lewat Setujui PO), jadi ini serah-terima, bukan pekerjaan Finance sendiri yang
  tertunda. **Perlu konfirmasi user.**
- Tidak dibangun: Uang Muka Penjualan (tidak ada dokumen hulu yang mewajibkannya), Credit Note
  (dibuat otomatis oleh Receipt Note retur, P381), Pengajuan Perizinan (Sales-Overview-Plan §4.5,
  di luar alur ini), dan bagian lain Sales-Overview-Plan (tanda per baris, kartu ringkasan
  pemenuhan di halaman dokumen).
- Tautan Rincian tidak memeriksa izin baca dokumen tujuannya (kecuali PO di Receipt Note,
  P369); yang tidak berizin mendapat halaman 403.

## 8. Tahap 2 — dari kartu ke Kotak Kerja (usulan)

Inventaris di §7 menunjukkan tiga hal yang menentukan bentuk Dashboard:

1. **Satu antrean bisa tampil di beberapa register.** *PO Customer Belum Dijadwalkan* ada di
   PO Customer dan Sales Order; *Delivery Note Belum Ditagih* di PO Customer dan Invoice
   Penjualan; *Terlambat Kirim* DO di Delivery Order dan Delivery Note; retur di register retur
   dan di register gudang. Di register itu benar: tiap menu melihat apa yang menyangkutnya.
2. **Tiap antrean punya satu bagian yang menyelesaikannya** — yang langkahnya menghilangkan
   baris itu dari antrean. Bagian lain hanya *mengamati*.
3. **Jenis kartu**: *masuk* dan *tenggat* adalah pekerjaan; *pemenuhan* dan *keluar* adalah
   pantauan.

Maka Kotak Kerja: **setiap antrean muncul sekali, pada bagian yang menyelesaikannya**, ditentukan
oleh izin langkah itu; kartu pantauan tetap hanya di register.

| Kelompok di Kotak Kerja | Antrean | Muncul bagi pemegang |
| --- | --- | --- |
| **Penjualan / PPIC** | PO Customer Belum Dijadwalkan · Kirim ≤ 7 Hari Belum di-DO | `SALES_ORDER_CREATE` · `DELIVERY_ORDER_CREATE` |
| **Pembelian** | Purchase Request Belum di-PO | `PURCHASE_ORDER_CREATE` |
| **Gudang — keluar** | DO Menunggu Dikirim (dengan Terlambat / ≤ 7 Hari sebagai tanda) · Retur Pembelian Menunggu Dikirim | `DELIVERY_NOTE_CREATE` |
| **Gudang — masuk** | PO Menunggu Diterima (dengan Terlambat / ≤ 7 Hari sebagai tanda) · Retur Penjualan Menunggu Diterima · Kiriman Produksi (Stock Receipt) | `RECEIPT_NOTE_CREATE` · `STOCK_RECEIPT_CREATE` |
| **Finance AR** | Delivery Note Belum Ditagih | `SALES_INVOICE_CREATE` |
| **Finance AP** | Receipt Note Belum Ditagih · Uang Muka dari PO Menunggu Diterbitkan | `PURCHASE_INVOICE_CREATE` · `PURCHASE_ADVANCE_ISSUE` |
| **Kasir** | Tagihan Menunggu Diterima · Tagihan Menunggu Dibayar (P389) | `CASH_RECEIPT_CREATE` · `CASH_PAYMENT_CREATE` |

Bentuk teknis:
- **KK7 — Katalog antrean** (`work-queues.ts`): kunci, judul, kelompok, izin penyelesai, fungsi
  baca (yang sudah ada di §7) dan register tujuannya. Register dan Dashboard memanggil fungsi
  yang sama.
- **KK8 — Di Dashboard kartu tenggat dilebur ke antrean masuknya**: satu kartu *DO Menunggu
  Dikirim* dengan detail "1 terlambat · 0 hari ini", bukan tiga kartu.
- **KK9 — Hanya yang berisi**, per kelompok, dan Rincian yang sama dengan tombol *Buka
  <register>*.
- **KK10 — Biaya**: Dashboard memanggil hanya fungsi antrean yang izinnya dipegang user;
  fungsi `*Options` yang berat (Invoice) diganti pembaca ringan bila terbukti lambat di Neon.
- **KK11 — Lingkup gudang** (P301) diterapkan di Kotak Kerja saat dibangun, mulai dari
  Gudang Tujuan PO dan gudang DO.
