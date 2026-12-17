# Realisasi dan Biaya Perizinan — biaya sebenarnya dan pembayarannya

Langkah 4–5 cerita contoh. Aturan: P397 (RZ6–RZ14), P302. Angka diuji `tests/permit-flow.test.ts`.

## 1. Realisasi Perizinan (`RLZ/…`)

Menu Penjualan › Perizinan › Realisasi Perizinan (`/sales/permit-realization`). Tabel
`sal_permit_realization` dan `sal_permit_realization_line`. Satu Pengajuan boleh punya **banyak
Realisasi**: tiap kali sebagian uji selesai, dibuat satu Realisasi untuk uji itu.

### 1.1 Header

- **Satu Pengajuan Open**, dipilih sekali dan terkunci (form memuat ulang di `?pz=`). Customer, Kena
  PPN dan Mode Harga dibaca dari Pengajuan.
- Tanggal Realisasi (tidak sebelum Pengajuan), Catatan.
- **Tanpa partner pihak ketiga** (RZ1): lab atau instansi yang dibayar ditulis di Catatan bila perlu.

### 1.2 Baris — dua jenis

| Jenis | Cara menambah | Estimasi | Aturan |
| --- | --- | ---: | --- |
| **Dari estimasi** | dialog *Pilih dari Pengajuan* (Jenis, Uraian, Estimasi, sudah/belum direalisasi) | disalin dari baris Pengajuan | satu baris Pengajuan hanya dipegang **satu** Realisasi hidup (Draft ikut memegang), utuh |
| **Tambahan** | *Tambahan*: Jenis Perizinan yang **tidak ada** di Pengajuan | **0** | uji baru di tengah jalan |

Harga Realisasi > 0, boleh lebih tinggi atau lebih rendah dari estimasi. **Satu Jenis Perizinan
sekali per Pengajuan**, sebagai estimasi atau Tambahan: tidak ada retest (QRZ3).

Kolom baris: `request_line_id` (null untuk Tambahan), `permit_type_id`, `description`,
`estimate_price` (salinan; 0 untuk Tambahan), `realized_price`.

### 1.3 Rumus

Dalam Mode Harga Pengajuan, `computePermitTotals` yang sama dengan estimasi: PPN sekali atas total
Realisasi. Kolom `amount`, `dpp_amount`, `dpp_other_amount`, `ppn_amount`, `total_amount`.
**DPP Realisasi adalah biaya** yang dibayar dan ditagih (RZ9).

### 1.4 Contoh (langkah 4)

| Baris | Jenis | Estimasi | Realisasi | Selisih |
| --- | --- | ---: | ---: | ---: |
| 1 | PRE | 500.000 | 500.000 | 0 |
| 2 | BPOM | 100.000 | 100.000 | 0 |
| 3 | STAB | 200.000 | 200.000 | 0 |
| 4 | MICRO (**Tambahan**) | 0 | 150.000 | +150.000 |
| | **DPP** | 800.000 | **950.000** | +150.000 |
| | DPP Nilai Lain = round(950.000 × 11/12) | | 870.833 | |
| | PPN = round(12 % × 870.833) | | 104.500 | |
| | **Total** | | **1.054.500** | |

### 1.5 Status

Draft → *Terbitkan* → **Diterbitkan**; *Batalkan* dengan alasan dari Draft, atau dari Diterbitkan
**selama** belum ada Invoice Perizinan hidup yang menagihnya dan belum ada Biaya Perizinan diposting
yang membayarnya. Terbitkan memeriksa ulang di bawah kunci Pengajuan (baris belum dipegang Realisasi
lain, Pengajuan masih Open).

**Realisasi tidak memposting apa pun** (RZ10): tidak ada jurnal, piutang atau hutang. Yang
memposting adalah Biaya Perizinan (uangnya keluar) dan Invoice (piutangnya lahir).

Ubin register *Pengajuan Open Belum Direalisasi* menghitung Pengajuan Open yang masih punya baris
estimasi tanpa Realisasi Diterbitkan.

## 2. Biaya Perizinan (Pengeluaran `BKK/…`)

Menu Finance › Kas & Bank › Pengeluaran, purpose **`permit_cost`** (*Biaya Perizinan*). Uang yang
dibayar ke lab atau instansi.

### 2.1 Aturan

- **Tanpa partner** (RZ13, RZ14): form menulis *Tanpa partner*; partner yang dikirim form diabaikan.
  `fin_cash_bank_tx.partner_id` boleh null **hanya** untuk purpose ini (CHECK di database).
- *Pilih Tagihan* menampilkan semua **Realisasi Diterbitkan yang biayanya belum lunas**: nomor,
  Pengajuan, customer (informasi), DPP, sudah dibayar, sisa.
- Satu Pengeluaran boleh membayar beberapa Realisasi, sebagian pun boleh, **tidak melebihi sisa DPP**.
- **Tanpa pajak**: satu kolom *Dibayar* (P302), tidak ada PPN atau PPh.
- Realisasi menyimpan yang sudah dibayar di **`cost_paid_amount`** (CHECK 0 ≤ dibayar ≤ DPP). Biaya
  Perizinan tidak memakai AP item karena tidak ada hutang (pengecualian P214).
- Overdraw Kas & Bank ditolak per hari (P221).

### 2.2 Contoh (langkah 5)

| Pengeluaran | Dibayar | `cost_paid_amount` RLZ sesudahnya | Sisa |
| --- | ---: | ---: | ---: |
| BKK #1 (lab stabilitas dan mikro) | 600.000 | 600.000 | 350.000 |
| BKK #2 (BPOM dan pre-registrasi) | 350.000 | 950.000 | 0 |

Mencoba membayar 350.001 di BKK #2 ditolak (*melebihi sisa*). Realisasi yang belum Diterbitkan tidak
bisa dibayar.

### 2.3 Jurnal (tiap Pengeluaran)

| Keterangan | Debit | Kredit |
| --- | ---: | ---: |
| **Biaya Perizinan** (Account Mapping › Perizinan) | 600.000 | |
| Kas & Bank | | 600.000 |

Dua baris saja, tanpa partner di baris jurnal, ditulis bersama Buku Kas & Bank Out dalam satu
transaksi.

### 2.4 Akibatnya ke Realisasi

Setelah BKK #1 diposting, Realisasi **tidak bisa dibatalkan** lagi (*sudah dibayar*), karena biayanya
sudah keluar dari bank.

## 3. Mengapa Realisasi dipisah dari Pengajuan

Sebelum P397 realisasi adalah mode di dalam Pengajuan: satu kali, semua uji sekaligus, satu Invoice.
Di lapangan uji selesai bertahap (stabilitas bisa berbulan-bulan), jadi:

| Kebutuhan | Dijawab oleh |
| --- | --- |
| Uji selesai bertahap | banyak Realisasi per Pengajuan |
| Tagih yang sudah selesai dulu | Invoice menagih Realisasi pilihan, beberapa Invoice per Pengajuan |
| Bayar lab tanpa menjadikannya Supplier | Biaya Perizinan tanpa partner, membayar Realisasi |
| Uji baru di tengah jalan | baris Tambahan, estimasi 0 |
