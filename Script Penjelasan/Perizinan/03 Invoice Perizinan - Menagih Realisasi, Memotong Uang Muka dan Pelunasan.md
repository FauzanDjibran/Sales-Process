# Invoice Perizinan — menagih Realisasi, memotong uang muka dan pelunasan

Langkah 6–8 cerita contoh dan tiga skenario lain. Aturan: P143, P397 (RZ4, RZ15–RZ17), P113, P117–P119,
P382. Angka diuji `tests/permit-flow.test.ts`.

## 1. Invoice Perizinan (`INP/…`)

Menu Finance › Perizinan › Invoice Perizinan (`/finance/invoice/permit`). Tabel `fin_ar_permit_invoice`,
`fin_ar_permit_invoice_advance_deduction` (uang muka yang dipotong) dan
`fin_ar_permit_invoice_realization` (Realisasi yang ditagih: `realization_id` lemah, nomor, DPP, amount).

### 1.1 Isian

| | Invoice Penjualan | Invoice Perizinan |
| --- | --- | --- |
| Sumber | satu PO Customer | satu Pengajuan **Open** |
| Yang ditagih | baris Delivery Note diposting | **satu atau lebih Realisasi Diterbitkan** Pengajuan itu, dipilih di *Pilih Realisasi* |
| Baris | tabel baris | **tidak ada**: satu Uraian, terisi *Jasa pengurusan perizinan — `<Produk>` · realisasi RLZ/…, RLZ/…* |
| Jumlah Invoice | banyak per PO Customer | **banyak per Pengajuan**; satu Realisasi hanya di **satu** Invoice hidup |
| Tanggal | ≥ Tanggal Kirim terakhir | ≥ tanggal Realisasi terakhir yang ditagih |
| Tanggal Pajak | Tanggal Kirim terakhir | = Tanggal Invoice |
| Jatuh Tempo | Tanggal Pajak + Termin | Tanggal Invoice + Termin |
| Uang muka | AR item ber-scope PO Customer itu | AR item ber-scope **Pengajuan itu**, terisi dari yang terlama |
| PPh | per Jenis PPh baris | Jenis PPh tunggal Pengajuan |

Ubin register *Realisasi Belum Ditagih* menghitung Realisasi Diterbitkan yang belum ada di Invoice
hidup. Invoice Draft mencadangkan uang muka yang dipotongnya.

### 1.2 Rumus

DPP Invoice = **Σ DPP Realisasi yang ditagih** (RZ16, supaya at cost tepat). Lalu `computeInvoice`
yang sama dengan Invoice Penjualan atas **satu baris di memori**, mode Exclude:

```
DPP           = Σ DPP Realisasi
PPN penuh     = round(12 % × round(DPP × 11/12))                  full_ppn_amount
DPP dipakai   = diketik per AR item Uang Muka, ≤ saldo item, Σ ≤ DPP
PPN dipakai   = rantai(sebelum + dipakai) − rantai(sebelum)        advance_ppn_amount (advancePpnUsed, P118)
DPP bersih    = DPP − Σ DPP dipakai                               net_dpp_amount
PPN           = PPN penuh − PPN dipakai                           ppn_amount (P113)
Total         = DPP bersih + PPN                                  total_amount — yang masih ditagih
Nilai penuh   = DPP + PPN penuh                                   original_amount AR item Invoice
PPh (estimasi)= round(DPP bersih × tarif)                         P119
```

`rantai(x) = round(12 % × round(x × 11/12))`. Pada Mode Include, total Invoice bisa beda Rp1 dari Σ
total Realisasi karena PPN dihitung sekali atas DPP gabungan (QRZ4).

### 1.3 Contoh (langkah 6)

Menagih RLZ (DPP 950.000), memotong seluruh uang muka (DPP 800.000):

| Kolom `fin_ar_permit_invoice` | Nilai | Rumus |
| --- | ---: | --- |
| `dpp_amount` | 950.000 | Σ DPP Realisasi |
| `full_ppn_amount` | 104.500 | round(12 % × 870.833) |
| `advance_dpp_amount` | 800.000 | diketik |
| `advance_ppn_amount` | 88.000 | rantai(800.000) − rantai(0) |
| `net_dpp_amount` | 150.000 | 950.000 − 800.000 |
| `ppn_amount` | 16.500 | 104.500 − 88.000 |
| **`total_amount`** | **166.500** | 150.000 + 16.500 |
| Nilai penuh | 1.054.500 | 950.000 + 104.500 |

### 1.4 Jurnal

Bentuknya sama dengan Invoice Penjualan (P117), hanya akunnya:

| Keterangan | Debit | Kredit | Pembanding barang |
| --- | ---: | ---: | --- |
| Piutang Usaha (customer) | 1.054.500 | | sama |
| **Pendapatan Perizinan** | | 950.000 | Penjualan |
| PPN Keluaran | | 104.500 | sama |
| **Uang Muka Perizinan** dipakai (customer) | 800.000 | | Uang Muka Penjualan |
| PPN Keluaran — PPN uang muka sudah dilaporkan | 88.000 | | sama |
| Piutang Usaha — uang muka diterapkan (customer) | | 888.000 | sama |
| **Total** | **1.942.500** | **1.942.500** | |

Bersih: Piutang +166.500, Pendapatan Perizinan 950.000 kredit, PPN Keluaran 16.500 kredit, Uang Muka
Perizinan habis.

### 1.5 AR item

| Urutan | Item | Event | Movement |
| --: | --- | --- | ---: |
| 1 | Invoice baru (scope Pengajuan) | `Create` | +1.054.500 |
| 2 | Uang Muka | `AdvanceUsed` (*Dipakai Invoice*) | −800.000 |
| 3 | Invoice | `AdvanceApplied` (*Uang Muka Diterapkan*) | −888.000 |

Saldo item Invoice = 166.500 = `total_amount`. Item Invoice **selalu lahir**, juga bila uang muka
menutupnya habis (lalu langsung 0).

### 1.6 Yang lain dalam transaksi yang sama

- **Faktur pajak** satu baris (pelunasan bila memotong uang muka, normal bila tidak), menyebut faktur
  uang muka yang dipotong.
- **Pengajuan Ditutup sendiri** (langkah 7): semua baris estimasi sudah direalisasi Realisasi
  Diterbitkan dan semua Realisasi Diterbitkan sudah ditagih Invoice diposting. Event *Ditutup —
  seluruhnya terealisasi dan tertagih*, tanpa alasan.
- Realisasi yang ditagih **tidak bisa dibatalkan** lagi.

Konfirmasi Posting menampilkan jurnal lewat dry run (P103).

## 2. Pelunasan Invoice (Penerimaan `BKM/…`)

Purpose yang sama, `customer_receipt`. Invoice Perizinan muncul dengan lencana **Inv. Perizinan** dan
dilunasi **persis seperti Invoice Penjualan**: sisa dari saldo AR item, PPh atas DPP bersih, **tanpa
PPN di jurnal** (PPN sudah di Invoice).

### 2.1 Contoh (langkah 8)

| Kolom | Nilai |
| --- | ---: |
| `settled_amount` (Dilunasi) | 166.500 |
| `dpp_part` / `ppn_part` (0 untuk Invoice, P382) | 0 / 0 |
| PPh 23 = 2 % × DPP bersih 150.000 | 3.000 |
| Uang masuk | 163.500 |

| Keterangan | Debit | Kredit |
| --- | ---: | ---: |
| Kas & Bank | 163.500 | |
| PPh Dibayar Dimuka (PPh 23) | 3.000 | |
| Piutang Usaha (customer) | | 166.500 |

AR item Invoice: `Payment` −166.500 → saldo 0, `paid_amount` 166.500.

## 3. Tiga skenario lain (dari test yang sama)

Semua dari Pengajuan contoh (estimasi 800.000) dengan uang muka 100 % yang sudah dibayar (item Uang
Muka 800.000). Angka: DPP · DPP dipakai · PPN penuh · PPN dipakai · PPN · Total.

| Skenario | Realisasi | Invoice | Status Pengajuan | Sisa uang muka |
| --- | --- | --- | --- | ---: |
| **Sesuai estimasi** | 500 + 100 + 200 = 800.000 | 800.000 · 800.000 · 88.000 · 88.000 · 0 · **0** | Ditutup | 0 |
| **Lebih tinggi + Tambahan** (cerita utama) | 950.000 | 950.000 · 800.000 · 104.500 · 88.000 · 16.500 · **166.500** | Ditutup | 0 |
| **Lebih rendah** | 400 + 100 + 200 = 700.000 | 700.000 · 700.000 · 77.000 · 77.000 · 0 · **0** | Ditutup | **100.000** |

Pada *lebih rendah*, DPP dipakai tidak boleh melebihi DPP Invoice, jadi 100.000 tetap di AR item Uang
Muka. **Refund lewat Pengeluaran › *Pengembalian Dana Customer*** (P431): sisa itu terlihat di laporan Uang Muka Customer, dan Pengajuan
tetap bisa Ditutup dengan sisa itu.

### 3.1 Dua Realisasi, dua Invoice, uang muka bertahap

| Langkah | Angka |
| --- | --- |
| RLZ A: PRE 500.000 + BPOM 100.000 | DPP 600.000 |
| RLZ B: STAB 200.000 | DPP 200.000 |
| INP 1 menagih RLZ A, memotong 300.000 | PPN penuh rantai(600.000) = 66.000; PPN dipakai rantai(300.000) = 33.000; PPN 33.000; **total 333.000** |
| Sesudah INP 1 | Pengajuan tetap **Open** (RLZ B belum ditagih); item Uang Muka 500.000 |
| INP 1 lagi untuk RLZ A | ditolak: *sudah ditagih* |
| INP 2 menagih RLZ B, memotong 500.000 | ditolak: DPP dipakai > DPP Invoice 200.000 |
| INP 2 memotong 200.000 | PPN penuh 22.000; PPN dipakai rantai(500.000) − rantai(300.000) = 55.000 − 33.000 = 22.000; **total 0** |
| Sesudah INP 2 | Pengajuan **Ditutup sendiri**; item Uang Muka **300.000** tersisa |

PPN dipakai selalu dihitung kumulatif atas item uang muka, sehingga jumlah PPN dipakai seluruh
Invoice sama dengan rantai atas seluruh DPP yang dipakai (P118).
