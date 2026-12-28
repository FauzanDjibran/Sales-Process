# Produksi 12 — Alur Unit UGH: Terima, Grading, QC, Push

Script untuk tim dev Workspace. Fokusnya satu Unit, **UGH (Grading Halus)**, dari
barang dikirim gudang sampai barang di-Push ke Unit berikutnya (UPC). Disusun
**menurut urutan kejadian**; tiap kejadian dijelaskan dengan pola yang sama:
siapa dan di menu mana → aturan → apa yang terjadi di dalam transaksi → tabel
yang ditulis → status sesudahnya.

Ditulis dari kode per 02/12/2026 (sesudah P341–P365: tabel `connect_`,
register No. Stok dua salinan, Production Receipt dibuat dengan *Buat*).
Bagian 02 (buku produksi) tetap bacaan dasarnya; bagian ini merangkum yang
dibutuhkan saja.

---

## 0. Ringkasan satu layar

```
ERP (gudang)                     │ Produksi (Unit UGH)
─────────────────────────────────┼─────────────────────────────────────────────────────────
K1 Stock Issue · Kirim           │
   stok keluar, nilai dibekukan  │
   jurnal Dr WIP / Cr Persediaan │
   tulis connect_log_stock_issue ─┼─► K2 Production Receipt · Buat → Terima
                                 │      No. Stok terdaftar, No. Job lahir,
   Stock Issue = Diterima ◄──────┼──    barang masuk Persiapan Grading (tanpa jurnal)
                                 │   K3 No. Grading · Simpan → Posting
   jurnal biaya Unit ◄───────────┼──    Job diambil utuh → No. Stok baru <asal>-<n>,
   (connect_prd_posting)         │      biaya gram × rate UGH, hasil ke tahap QC Check
                                 │   K4 QC Check · Simpan → Posting (tanpa jurnal)
                                 │      Lulus → Stand By, Balik → Persiapan Grading
                                 │   K5 (bila ada Balik) grading ulang → QC lagi
                                 │   K6 Push · Kirim (langsung diterima, tanpa jurnal)
                                 │      tiap ambilan dapat No. Job baru,
                                 │      barang masuk Persiapan Assign di UPC
```

Satu kalimat per kejadian:

| # | Kejadian | Dokumen (nomor contoh) | Pindah dari → ke | Jurnal |
| --: | --- | --- | --- | --- |
| K1 | Gudang mengirim bahan | Stock Issue `BSTB_UGH_021226_00001` | Gudang → *Dalam Perjalanan* (sudah WIP) | Dr WIP / Cr Persediaan |
| K2 | UGH menerima | Production Receipt `PRC_UGH_021226_00001` | → UGH **Persiapan Grading** | tidak ada |
| K3 | UGH menggrading | No. Grading `NG_UGH_021226_00001` | Persiapan Grading → **QC Check** | biaya Unit (dan WIP bila akun berbeda) |
| K4 | QC memutuskan | QC Check `QCK_UGH_021226_00001` | QC Check → **Stand By** / kembali Persiapan Grading | tidak ada |
| K5 | Grading ulang barang Balik | No. Grading berikutnya | sama dengan K3, biaya ditandai *rework* | biaya Unit lagi |
| K6 | UGH mengirim ke UPC | Dokumen Push `PSH_UGH_021226_00001` | Stand By UGH → UPC **Persiapan Assign** | tidak ada |

---

## 1. Prasyarat (sebelum K1 bisa jalan)

Semua dibuat di ERP; Produksi hanya membaca salinannya (`connect_*`, diisi
trigger dalam transaksi yang sama dengan master aslinya, P343).

| Area | Yang harus ada | Tabel asli (ERP) → salinan (Produksi) | Kalau tidak ada |
| --- | --- | --- | --- |
| Workstation | `BB + PPIC`, berisi UGH dan UPC | `ref_workstation` → `connect_ref_workstation` | Push tidak terbentuk (jadi BSTB) |
| Unit UGH | aktif, proses `Grading`, **Ada QC Check** | `ref_unit`, `ref_unit_step` → `connect_ref_unit(_step)` | *tidak punya proses Grading* / *tidak punya QC* |
| Unit UPC | aktif, proses `Assign` (+QC) | sama | Push ditolak (Unit nonaktif) |
| Routing sebelum partai | `PRA-PARTAI`: UGH → UPC → UPY, **aktif**, `line_id` kosong | `prd_routing(_step)` → `connect_prd_routing(_step)` | Stock Issue ditolak (*lewat Unit pertama routing*); Terima ditolak (*Belum ada routing sebelum partai*) |
| Standard Cost | **satu versi aktif**, baris rate UGH (Rp/gram) | `prd_rate_version(_line)` → `connect_prd_rate_version(_line)` | Terima ditolak (*Belum ada Standard Cost aktif*); UGH tanpa baris = biaya 0 |
| Item | Barang, **Kelola Stok**, item hasil grading aktif; tanda **BJL** benar | `m_item` → `connect_m_item` | *tidak dikelola stok* / output ditolak |
| Akun | Account Kategori Item: **WIP** (tanpa fallback), Persediaan; Account Mapping › Produksi: **Biaya Produksi Dibebankan**, **Beban Pemusnahan Produksi** | `acc_item_category_account`, `sys_setting` | Kirim / Posting grading ditolak dengan pesan *Lengkapi …* |
| Periode | periode fiskal tanggal dokumen **Open**, belum di-costing | `acc_fiscal_period` → `connect_acc_fiscal_period` | semua posting ditolak |
| Stok | No. Stok bahan ada di gudang (Tersedia) | `log_stock_balance`, `log_stock_tracking` | Kirim ditolak menyebut lot dan angkanya |
| Akses user | izin di bawah + **Unit UGH ditugaskan** (`prd_user_unit`) atau `PRODUCTION_UNIT_ALL`; gudang milik user (`log_user_warehouse`) atau `INVENTORY_WAREHOUSE_ALL` | `sys_role_permission`, `prd_user_unit`, `log_user_warehouse` | halaman 403 / action ditolak |

Seed yang menyiapkan semuanya di lokal: `npm run db:seed-walet` (atau
`db:seed-production` + `db:seed-production-showcase` + `db:seed-accounts`).

### Izin per kejadian

| Kejadian | Izin |
| --- | --- |
| K1 | `STOCK_ISSUE_VIEW / _CREATE / _EDIT / _SUBMIT / _CANCEL` (ERP) |
| K2 | `PRODUCTION_RECEIPT_VIEW / _RECEIVE` |
| K3, K5 | `PRODUCTION_GRADING_VIEW / _CREATE / _EDIT / _POST / _CANCEL` |
| K4 | `PRODUCTION_QC_VIEW / _CREATE / _EDIT / _POST / _CANCEL` |
| K6 | `PRODUCTION_TRANSFER_VIEW / _CREATE` |
| Workspace | `MENU_PRODUCTION_ACCESS`, `PRODUCTION_UNIT_VIEW` (+ `PRODUCTION_UNIT_ALL` bila tanpa penugasan Unit) |

Setiap action memanggil `authorizeAction(<izin>)` lalu `assertUnit(actor, unitId)`
(`production-access.ts`) untuk Unit dokumennya.

---

## 2. Peta menu, route, dan kode

| Kejadian | Aplikasi › Menu | Route | Kode (lib) | Action |
| --- | --- | --- | --- | --- |
| K1 | ERP › Persediaan › Pengeluaran Barang › **Stock Issue** | `/inventory/stock-issue` | `stock-issue.ts` (`transitionStockIssue`, `takeIssueReceived`) | `actions/stock-issue.ts` |
| — | Produksi › Pengerjaan › **Workspace Unit** › UGH | `/production/workspace`, `/production/workspace/UGH` | `production-workspace.ts` (`unitCards`, `unitBoard`), `production-transfer.ts` (`incomingTransfers`), `production-receipt.ts` (`waitingShipments`) | — |
| K2 | Produksi › Dokumen › **Production Receipt** | `/production/receipt`, `/production/receipt/new?source=<id>` | `production-receipt.ts` (`takeIssueSent`, `createProductionReceipt`, `receiveProductionReceipt`) | `actions/production-handover.ts` |
| K3, K5 | Produksi › Dokumen › **No. Grading** | `/production/grading/new?job=<id>` · `?bucket=<id>` · `?unit=UGH` | `production-grading.ts` | `actions/production-execution.ts` |
| K4 | Produksi › Dokumen › **QC Check** | `/production/qc-check/new?bucket=<ids>` · `?unit=UGH` | `production-qc.ts` | `actions/production-execution.ts` |
| K6 | Produksi › Dokumen › **Push dan BSTB** | `/production/transfer/new?unit=UGH&bucket=<ids>` | `production-transfer.ts` (`sendTransfer`), `production-route.ts` | `actions/production-transfer.ts` |
| Laporan | Produksi › Laporan › Saldo Produksi, Kartu Produksi, Telusur Produksi | `/production/report/…` | `production-report.ts` | — |

Kode bersama yang dipanggil semua kejadian Produksi:

| File | Isi |
| --- | --- |
| `production-ledger.ts` | **buku produksi**: bucket, ledger, No. Job, No. Stok turunan, biaya Unit |
| `production-doc.ts` | nomor harian (`unitSeries`), `postToErp`, bahan penolong, `Refused` |
| `production-period.ts` | `holdProductionPeriod`: periode dibaca dari `connect_acc_fiscal_period` |
| `production-execution.ts` | aritmetika murni: `shareGrading`, `shareByWeight`, `shareQty` |
| `handover.ts` | kontrak pesan ERP ↔ Produksi (`IssueSent`, `IssueReceived`, `ProductionPosted`) |
| `production-posting.ts` (sisi ERP) | satu-satunya pintu jurnal dari produksi |

**Aturan batas** (`tests/module-boundaries.test.ts`): modul produksi hanya boleh
menyentuh tabel `prd_*` dan `connect_*`; tidak boleh mengimpor `inventory`,
`journal`, dll. Uang (jurnal) selalu ditulis ERP lewat pesan.

---

## 3. Konsep yang wajib dipahami dulu

### 3.1 Bucket = satu baris `prd_balance`

Kunci unik bucket:

```
tracking_id · unit_id · stage · unit_step_id · partai_id · job_id · qc_check_id · transit_doc_type_id · transit_doc_id
```

Isinya `qty_balance` (satuan dasar item, 6 desimal) dan `value_balance` (rupiah
utuh). Σ `value_balance` = WIP. Bucket dibuat kosong bila belum ada
(`openBucket`, `INSERT … ON CONFLICT DO NOTHING`) lalu dikunci `FOR UPDATE`.

### 3.2 Tahap (`PrdStage`) di UGH

| Tahap | Tab Workspace UGH | `unit_step_id` | Masuk lewat | Keluar lewat |
| --- | --- | --- | --- | --- |
| `Preparation` | **Persiapan Grading** | langkah Grading UGH | K2 Terima, K4 Balik | K3 Posting grading |
| `QcCheck` | **QC Check** | kosong | K3 (UGH punya QC dan Grading adalah langkah terakhir) | K4 Posting QC |
| `StandBy` | **Stand By** | kosong | K4 Lulus | K6 Push |
| `InTransit` | **Dalam Perjalanan** | kosong | hanya BSTB lintas Workstation (bukan Push) | Terima di Unit tujuan |
| `Working` | — | — | tidak dipakai UGH (hanya proses `Work`) | — |

Aturan tahap dijaga di `openBucket`: Persiapan/Working **wajib** punya langkah;
tahap lain **tidak boleh**. Dalam Perjalanan wajib menyebut dokumennya.

Tab **Penerimaan** bukan tahap: isinya kiriman yang belum diterima
(`connect_log_stock_issue` tanpa Production Receipt hidup, dan BSTB masuk).

### 3.3 Ledger = `prd_ledger`, append-only

Setiap perubahan bucket menulis satu baris ledger dalam transaksi yang sama:
`movement` (`Issued`, `Consumed`, `Produced`, `TransferOut`, `TransferIn`,
`Released`), `qty_change`, `value_change`, saldo sesudahnya, dan **satu nomor
`MP/YYYY/MM/NNNN` per posting** (`line_no` 1..n; nomor diambil dari
`sys_number_counter`). Pemindahan antar bucket selalu dua baris: keluar (−) dan
masuk (+).

### 3.4 Rumus nilai saat mengambil

```
diambil q dari bucket (Q, V):   nilai = round_half_up(V × q ÷ Q)
                                 bila q = Q  →  nilai = V seluruhnya
```

Bucket selalu berakhir 0 / 0. Saldo negatif dan "qty 0 tapi bernilai" ditolak.

### 3.5 Identitas

| Identitas | Tabel | Lahir di | Format |
| --- | --- | --- | --- |
| No. Stok | `prd_tracking` (salinan dua arah dengan `log_stock_tracking`, id sama, P346) | gudang (bahan), grading (turunan) | bahan: nomor gudang; turunan: `<asal>-<n>` |
| Info No. Stok | `prd_tracking_info` | K2 Terima (bahan), K3 (turunan, mewarisi) | versi Standard Cost + routing yang dikunci, gram, bentuk |
| No. Job | `prd_job` | K2 Terima, K6 Push (ambilan tanpa Job) | `UGH_ddmmyy_NNNNN` (seri harian per Unit) |
| Silsilah | `prd_tracking_link` | K3 | input → output, qty dan nilai |

UGH ada **sebelum partai**: `partai_id` selalu kosong di seluruh alur ini.

### 3.6 Nomor dokumen

Seri harian per Unit: `<KODE>_<unit>_<ddmmyy>_<NNNNN>` (`dailySeries`,
`nextDailyNumber`), dijaga `pg_advisory_xact_lock` per seri bila perlu.

| Dokumen | Seri | Unit di nomor |
| --- | --- | --- |
| Stock Issue | `BSTB_UGH_…` | Unit penerima |
| Production Receipt | `PRC_UGH_…` | Unit penerima |
| No. Grading | `NG_UGH_…` | Unit |
| QC Check | `QCK_UGH_…` | Unit |
| Dokumen Push | `PSH_UGH_…` | **Unit asal** |
| (BSTB Transfer) | `BST_<tujuan>_…` | Unit tujuan |

Draft yang tanggalnya diganti ke hari lain mendapat nomor baru di seri hari itu.

### 3.7 Layar Produksi tanpa harga (P275)

Nilai tetap dihitung dan disimpan di tabel, tetapi **tidak tampil** di layar
Produksi: tanpa kolom Nilai dan tanpa preview jurnal. Yang tampil: gram, jumlah,
No. Stok, No. Job.

---

## 4. Kejadian berurutan

Contoh yang dipakai sepanjang bagian ini (angka rekaan, tanggal 02/12/2026):

- Bahan **STK-0001**, item *Sarang Mentah* (satuan GR), **1.000 g**, nilai rata-rata gudang **Rp 10.000.000**.
- Rate UGH di Standard Cost aktif **Rp 50/g**.
- Hasil grading: *SM-A* 600 g, *SM-B* 350 g, *Bulu* (BJL) 30 g, susut 20 g.
- Semua item memakai akun WIP yang sama.

---

### K1 — Gudang mengirim bahan ke UGH (ERP · Stock Issue)

**Siapa / menu.** Admin gudang, ERP › Persediaan › Pengeluaran Barang › Stock Issue ›
*Buat Stock Issue*. Tujuan **BSTB Issue · Bahan ke Produksi** (`production_issue`),
Gudang (miliknya), Unit **UGH**, Tanggal, baris per No. Stok + jumlah.
Simpan Draft → **Kirim** (konfirmasi menampilkan jurnal hasil *dry run*).

**Aturan (dicek saat simpan, diulang di dalam transaksi Kirim):**

| Aturan | Sumber |
| --- | --- |
| Bahan hanya ke **Unit pertama routing sebelum partai** (UGH) | `firstProductionUnit` |
| Gudang bukan Gudang Transit, milik user | `stock-issue.ts`, `warehouse-access.ts` |
| Stok Tersedia cukup per No. Stok · lokasi · status | `issueStock` |
| Kategori Item punya akun WIP | `lineAccounts` |
| Periode Open | `holdPostingPeriod` |

**Di dalam transaksi Kirim** (`transitionStockIssue`):

1. Kunci periode; cek ulang semua aturan; status `Draft → InTransit` (`updateMany … where status = Draft`, gagal = sudah berubah).
2. Per No. Stok: `issueStock` → keluar dari `log_stock_balance` dan pool nilai `log_stock_valuation_balance` pada **rata-rata bergerak**; nilai yang dilepas **dibekukan** di `log_stock_issue_tracking.base_cost_amount`.
3. Jurnal per item: **Dr WIP / Cr Persediaan** (nilai 0 = tanpa jurnal). `log_stock_issue.journal_id`, `base_cost_amount`.
4. Pesan **`IssueSent`** → `takeIssueSent` (sisi Produksi) menulis **`connect_log_stock_issue`** + **`connect_log_stock_issue_line`** (No. Stok, item, kedaluwarsa, qty, nilai beku). Unit, gudang, dan item dicari lewat **kode** di tabel `connect_*`; kalau tidak dikenal, Kirim batal seluruhnya.

**Tabel yang ditulis**

| Tabel | Operasi | Kolom penting |
| --- | --- | --- |
| `log_stock_issue` | update | `status = InTransit`, `journal_id`, `base_cost_amount` |
| `log_stock_issue_line` | update | `base_qty`, `base_cost_amount` |
| `log_stock_issue_tracking` | update | `base_qty`, `base_cost_amount` (beku) |
| `log_stock_ledger`, `log_stock_balance` | insert / update | qty keluar |
| `log_stock_valuation_ledger`, `log_stock_valuation_balance` | insert / update | nilai keluar |
| `acc_journal`, `acc_journal_line` | insert | Dr WIP 10.000.000 / Cr Persediaan 10.000.000 |
| `connect_log_stock_issue(_line)` | insert | kiriman yang menunggu di Produksi |
| `audit_log` | insert | event `submit` |

**Sesudahnya.** Stock Issue *Dalam Perjalanan*. Barang **sudah WIP** di buku
besar, tetapi belum ada di `prd_balance`. Di Workspace UGH muncul di tab
**Penerimaan**. Stock Issue yang sudah dikirim tidak bisa dibatalkan.

---

### K2 — UGH menerima (Produksi · Production Receipt)

**Siapa / menu.** Operator UGH. Dua jalan ke form yang sama:

- Workspace › UGH › tab **Penerimaan** › klik kiriman → `/production/receipt/new?source=<connect_log_stock_issue.id>`;
- Dokumen › Production Receipt › *Buat Production Receipt* → pilih Stock Issue yang menunggu untuk Unit user (`waitingShipments`), halaman dimuat ulang dengan `?source=` (P365).

Form: kiriman (diambil **utuh**), **Tanggal Terima**, Catatan. Tombol
*Simpan Draft* atau *Simpan & Terima*. Draft bisa *Terima* atau *Batalkan*
(dengan alasan; kiriman kembali menunggu).

**Aturan**

| Aturan | Pesan |
| --- | --- |
| Satu kiriman hanya satu Production Receipt hidup (indeks unik parsial) | *Kiriman … sudah dibuatkan Production Receipt.* |
| Tanggal ≥ tanggal Kirim, ≤ hari ini | *Tanggal terima tidak boleh …* |
| Unit kiriman milik user | `assertUnit` |
| Ada Standard Cost aktif dan routing sebelum partai aktif | *Belum ada …* |
| Periode Open, belum di-costing | `holdProductionPeriod` |

**Buat** (`createProductionReceipt`): satu baris `prd_receipt` status `Draft`,
nomor `PRC_UGH_021226_00001`, menunjuk `connect_log_stock_issue_id`. Belum ada
barang yang bergerak.

**Terima** (`receiveProductionReceipt`), satu transaksi, untuk **tiap baris kiriman**:

1. `registerReceivedStock` — No. Stok di `prd_tracking`. Karena register dua salinan (P346), STK-0001 biasanya **sudah ada** dengan id yang sama (disalin trigger dari `log_stock_tracking`); kalau nomor sama tetapi item lain → ditolak.
2. `recordTrackingInfo` — **mengunci Standard Cost aktif hari itu dan routing sebelum partai** ke `prd_tracking_info` (sekali saja; P347). Ini yang nanti dipakai menghitung biaya UGH.
3. `issueJob` — **No. Job lahir**: `UGH_021226_00001` di `prd_job` (`tracking_id` = STK-0001, `partai_id` kosong).
4. `enterProduction` — bucket **Persiapan** di langkah pertama UGH (Grading), dengan Job itu; ledger `Issued` +1.000 g / +10.000.000 (nilai beku dari gudang, tidak dihitung ulang).
5. `prd_receipt_line` — baris diterima: No. Stok, Job, bucket.
6. Pesan **`IssueReceived`** → ERP menulis `connect_prd_receipt` dan mengubah Stock Issue menjadi **Diterima** (`received_at`, `received_by`).

**Tidak ada jurnal**: nilainya sudah menjadi WIP saat K1.

**Tabel yang ditulis**

| Tabel | Operasi | Isi |
| --- | --- | --- |
| `prd_receipt` | insert (Buat), update (Terima) | `status` `Draft → Received` |
| `prd_receipt_line` | insert | `tracking_id`, `job_id`, `bucket_id` |
| `prd_tracking` | insert bila belum ada | No. Stok |
| `prd_tracking_info` | insert | `rate_version_id`, `routing_id`, `form = Bulk` |
| `prd_job` | insert | `UGH_021226_00001` |
| `prd_balance` | insert/update | Persiapan Grading · Job 1 · 1.000 g · 10.000.000 · `entered_at` |
| `prd_ledger` | insert | `Issued` +1.000 / +10.000.000, `MP/2026/12/…` |
| `connect_prd_usage` | insert sekali | item, langkah Unit, periode, routing yang dipakai produksi |
| `connect_prd_receipt` (ERP) | insert | tanda terima untuk gudang |
| `log_stock_issue` (ERP) | update | `status = Received` |
| `audit_log` | insert | `create`, `receive` |

**Sesudahnya.** Workspace UGH › **Persiapan Grading**: satu baris Job
`UGH_021226_00001`, 1 No. Stok, 1.000 g.

---

### K3 — UGH menggrading (Produksi · No. Grading)

**Siapa / menu.** Operator UGH. Dari Workspace › **Persiapan Grading**:

- klik baris Job → `/production/grading/new?job=<id>` (Job sudah terisi);
- atau tombol header **Buat Grading** → `/production/grading/new?unit=UGH`, lalu pilih/scan No. Job di baris input.

Bila Job itu sudah ada di Draft lain, form membuka Draft itu.

**Form.** Header: Unit, Tanggal, Karyawan (opsional, boleh banyak), Catatan.
Tabel Job: No. Job · Isi · Item · Gram · Output · Susut · Status
(*Belum ada hasil* / *Lengkap* / *Output melebihi*). Klik baris membuka
**popup timbangan**: pilih Jenis (tetap terpilih), ketik gram, Enter menambah
hasil. Kartu Ringkasan Gram, Bahan Penolong (opsional). Tombol **Simpan**
(Draft) dan **Posting** (simpan + konfirmasi + posting langsung).

**Aturan** (`check` di `production-grading.ts`; *Simpan* longgar, *Posting* ketat)

| Aturan | Kapan |
| --- | --- |
| Unit punya proses Grading, aktif | selalu |
| Baris = **satu Job diambil utuh** (semua bucket Job itu di Persiapan Grading UGH), atau satu No. Stok tanpa Job diambil sebagian (≤ saldo, ≤ 4 desimal) | selalu |
| No. Stok yang ada di dalam Job tidak boleh diambil sendiri | selalu |
| Satu Job sekali per dokumen dan hanya di satu Draft | simpan |
| Satu dokumen satu partai (sebelum partai: tidak berlaku) | selalu |
| Output: Barang aktif ber-Kelola Stok, gram > 0, ≤ 4 desimal | selalu |
| Minimal satu output per baris | Posting |
| **Σ gram output (BJL ikut) ≤ Σ gram input** | Posting (P307) |
| Karyawan aktif | selalu |

**Simpan** menulis `prd_grading` (`Draft`, `NG_UGH_021226_00001`),
`prd_grading_input` (per bucket, `group_no` = baris dokumen, `job_id`),
`prd_grading_output` (item, gram, `group_no`), `prd_aux_use`,
`prd_grading_employee`. Simpan ulang = hapus anak lalu tulis ulang. **Draft tidak
memesan barang**; isi Job dibaca ulang saat Posting.

**Posting** (`transitionGrading`), satu transaksi:

1. `holdProductionPeriod`; `check` ketat; status `Draft → Posted`.
2. **Per input**:
   - `consumeBucket` — keluar dari Persiapan (`Consumed`, −1.000 g / −10.000.000);
   - `gramsOf` — item GR: gram = qty; item lain: qty × gram No. Stok;
   - `lockRateVersion` — versi Standard Cost yang dikunci No. Stok di K2;
   - `chargeUnit` — **biaya UGH = round(gram × rate)**, hanya karena Grading adalah langkah **terakhir** UGH: 1.000 × 50 = **50.000**. `isRework = true` bila bucket berasal dari Balik QC (`qc_check_id` terisi).
3. **Bahan penolong** (bila ada): `consumeBucket` dari saldo bahan penolong Unit, nilainya dibagi ke baris dokumen menurut gram.
4. **Per baris dokumen**: total = Σ nilai input + Σ biaya + bagian bahan penolong = 10.050.000. `shareGrading` membagi total ke output **non-BJL menurut gram** (sisa pembulatan ke sisa terbesar); BJL bernilai 0. Bila semua output BJL, seluruh total menjadi `scrap` (Beban Pemusnahan Produksi).

   | Output | Gram | BJL | Nilai |
   | --- | ---: | --- | ---: |
   | SM-A | 600 | — | 6.347.368 |
   | SM-B | 350 | — | 3.702.632 |
   | Bulu | 30 | ya | 0 |
   | susut | 20 | | — |

5. **Per output**:
   - `registerDerivedStock` — No. Stok baru **`STK-0001-1`, `-2`, `-3`** (n berlanjut dari turunan yang sudah ada; seri dikunci advisory lock), kedaluwarsa ikut induk;
   - `recordTrackingInfo` — gram, bentuk (`Bulk` untuk GR, `Piece` lainnya), **mewarisi** versi rate dan routing input;
   - `produceIntoBucket` — tujuan dari `destinationAfter`: UGH punya QC → tahap **`QcCheck`**; **`job_id` = kosong (grading selalu melepas No. Job)**; ledger `Produced`;
   - `linkTracking` — `prd_tracking_link` dari **setiap** input baris itu ke output, qty dan nilai dibagi menurut gram input;
   - `prd_grading_output` diisi `tracking_id`, `tracking_no`, `is_bjl`, `base_cost_amount`, `to_bucket_id`.
6. `prd_grading_input` ditulis ulang **sebagaimana diambil** (gram, nilai input, biaya).
7. **`postToErp`** → pesan `ProductionPosted` (moves per item, costs, scrap) → ERP `takeProductionPosted`:
   - simpan apa adanya di `connect_prd_posting` + `_move` + `_cost` (biaya Unit per No. Stok = standard cost yang diserap);
   - jurnal **netto per akun**: WIP tiap item (Kategori Item, tanpa fallback) ± moves, **Cr Biaya Produksi Dibebankan** = Σ biaya, **Dr Beban Pemusnahan Produksi** = scrap.
   - Contoh (satu akun WIP): moves −10.000.000 + 6.347.368 + 3.702.632 + 0 = +50.000 → **Dr WIP 50.000 / Cr Biaya Produksi Dibebankan 50.000**.
8. Header `prd_grading`: `grams`, `rate`, `base_input_amount`, `base_process_amount`, `base_aux_amount`, `base_scrap_amount`.

**Tabel yang ditulis (Posting)**

| Tabel | Operasi |
| --- | --- |
| `prd_grading` | update status + angka |
| `prd_grading_input` | delete + insert (sebagaimana diambil) |
| `prd_grading_output` | update (No. Stok, nilai, bucket tujuan) |
| `prd_aux_use` | update `base_cost_amount` |
| `prd_balance` | input → 0/0; 3 bucket baru tahap QcCheck |
| `prd_ledger` | 1 `Consumed` + 3 `Produced` (+ bahan penolong), satu nomor MP |
| `prd_tracking` | 3 No. Stok baru (id ≥ 1.000.000.000, disalin trigger ke `log_stock_tracking`) |
| `prd_tracking_info`, `prd_tracking_link` | insert |
| `connect_prd_posting(_move, _cost)` (ERP) | insert |
| `acc_journal(_line)` (ERP) | insert bila ada yang berpindah akun |
| `audit_log` | `post` |

**Sesudahnya.** Persiapan Grading kosong. Tab **QC Check**: tiga baris tanpa
Job (`STK-0001-1/-2/-3`). Job `UGH_021226_00001` selesai riwayatnya.

*Batalkan* hanya untuk Draft, dengan alasan; tidak ada yang bergerak.

---

### K4 — QC memutuskan (Produksi · QC Check)

**Siapa / menu.** QC UGH. Workspace › tab **QC Check**: klik baris →
`/production/qc-check/new?bucket=<ids>`, atau tombol header **QC Check** →
`/production/qc-check/new?unit=UGH`. Form: Unit, Tanggal, Pemeriksa, Catatan;
satu baris per Job (atau per No. Stok tanpa Job — seperti di UGH sesudah
grading); keputusan **Lulus / Balik** per baris, alasan Balik opsional,
*Lulus Semua*. *Simpan* (Draft) / *Posting* (aktif bila semua baris diputuskan).

**Aturan**

| Aturan | Pesan |
| --- | --- |
| Unit punya QC | *… tidak punya QC.* |
| Baris masih di tahap QcCheck Unit ini, qty > 0 | *Baris ini tidak lagi menunggu QC di unit ini.* |
| Satu dokumen satu partai | |
| **Job diputuskan utuh**: semua baris Job itu ikut, satu keputusan | *No. Job … diperiksa utuh* |
| Semua baris diputuskan | saat Posting |
| Saat Posting qty bucket **sama persis** dengan yang disimpan | *Baris ini sudah berubah … Buat QC Check baru.* |

**Simpan**: `prd_qc_check` (`Draft`, `QCK_UGH_021226_00001`) dan
`prd_qc_check_line` (bucket, qty, keputusan, alasan). Draft tidak memesan.

**Posting** (`transitionQcCheck`): per baris `decideQcBucket` memindahkan
**seluruh** bucket:

| Keputusan | Tujuan | Kunci bucket tujuan |
| --- | --- | --- |
| **Lulus** (`Pass`) | `StandBy` | tanpa langkah, tanpa `qc_check_id` |
| **Balik** (`Return`) | `Preparation` di **langkah pertama** UGH (Grading) | `qc_check_id` = dokumen QC ini (baris tersendiri, ditandai *Balik QC*) |

Nilai ikut apa adanya (termasuk biaya UGH yang sudah dibawanya). Ledger
`Consumed` + `Produced`. `prd_qc_check_line.base_cost_amount` dan
`to_bucket_id` diisi. **Tanpa jurnal, tanpa pesan ke ERP.**

Contoh: `STK-0001-1` Lulus, `STK-0001-3` (Bulu) Lulus, `STK-0001-2` Balik.

---

### K5 — Grading ulang barang Balik (bila ada)

Sama persis dengan K3, dengan perbedaan:

| Hal | Bedanya |
| --- | --- |
| Baris di Persiapan Grading | bucket ber-`qc_check_id`, Keterangan *Balik QC* |
| Cara ambil | tanpa Job → **No. Stok sendiri, boleh sebagian** (`?bucket=<id>`) |
| Biaya UGH | **dibebankan lagi** (gram × rate), `is_rework = true` di `connect_prd_posting_cost` |
| Nomor output | dari No. Stok asal baris: `STK-0001-2-1`, … |
| Tujuan | QC Check lagi → K4 |

Contoh: 350 g → SM-B 345 g; biaya 350 × 50 = 17.500 (rework); nilai
3.702.632 + 17.500 = 3.720.132 ke `STK-0001-2-1`. Jurnal Dr WIP 17.500 /
Cr Biaya Produksi Dibebankan 17.500.

*(Reproses ke Unit lain dan Reject belum dibangun untuk alur ini.)*

---

### K6 — UGH mengirim ke UPC (Produksi · Dokumen Push)

**Siapa / menu.** Operator UGH. Workspace › **Stand By**: klik baris →
`/production/transfer/new?unit=UGH&bucket=<ids>`, atau tombol header **Kirim**.
Form: Unit asal UGH, **Tujuan** (diisi dari routing: UPC), Tanggal, Catatan;
baris dipilih lewat baris input (Job selalu utuh; No. Stok tanpa Job boleh
diketik gramnya), *Ambil Semua*. Judul form mengikuti jenisnya: **Dokumen Push**.
Tidak ada Draft: sekali kirim langsung diposting.

**Menentukan jenis dan tujuan** (`check` + `routeMap` + `placeOn`):

1. Routing barang = routing partainya; sebelum partai = **routing sebelum partai yang dikunci No. Stok** (`partaiRoutingId`, fallback ke segmen aktif).
2. Tujuan **wajib Unit berikutnya** pada routing itu: UGH → **UPC**.
3. Jenis: Workstation asal = Workstation tujuan (`BB + PPIC`) → **Push**; beda → BSTB Transfer; dari Unit terakhir segmen (UPY) → BSTB Penyebaran (membentuk partai, di luar bagian ini).

**Aturan**

| Aturan | Pesan |
| --- | --- |
| Barang di **Stand By** Unit asal, bukan bahan penolong | *Barang ini tidak lagi di Stand By unit ini.* |
| No. Stok tidak dobel | |
| Qty > 0, ≤ saldo, ≤ 4 desimal (Job: seluruh saldo) | *Melebihi saldo …* |
| Job dikirim utuh (semua No. Stok Job itu di Stand By) | *No. Job … dikirim utuh* |
| Satu dokumen satu partai (kecuali sesudah checkpoint terakhir) | |
| Tujuan = Unit berikutnya routing | *Tujuan harus Unit berikutnya …* |
| Unit checkpoint mengirim seluruh partai (UGH bukan checkpoint) | |
| Unit asal dan tujuan aktif, periode Open | |

**Di dalam transaksi** (`sendTransfer`; `check` dijalankan dua kali — di luar
dan di dalam transaksi):

1. Nomor `PSH_UGH_021226_00001` (seri Unit **asal**, advisory lock).
2. `prd_transfer`: `kind = Push`, `status = Received`, `received_at/by` langsung terisi.
3. Per baris:
   - barang **tanpa Job** (semua hasil grading UGH) → `issueJob` di **UGH**: No. Job baru per ambilan (`UGH_021226_00002`, `…00003`), `is_new_job = true`. Barang yang sudah ber-Job membawa Job-nya;
   - `transferBucket` — keluar dari Stand By UGH (`TransferOut`, nilai dengan rumus 3.4), masuk **Persiapan langkah pertama UPC** (Assign) dengan Job itu (`TransferIn`, nilai sama);
   - `prd_transfer_line`: `from_bucket_id`, `tracking_id`, `job_id`, `is_new_job`, `base_qty`, `grams`, `base_cost_amount`, `to_bucket_id`.
4. **Tanpa jurnal** (nilai tetap di WIP) dan tanpa pesan ke ERP.

*(Untuk BSTB lintas Workstation langkah 3 memakai `sendInTransit`: barang
menunggu di tahap **Dalam Perjalanan** Unit asal sampai Unit tujuan menekan
**Terima** — `receiveTransfer`, izin `PRODUCTION_TRANSFER_RECEIVE`. UGH → UPC
tidak melewati ini.)*

**Sesudahnya.** Stand By UGH berkurang. Workspace UPC › **Persiapan Assign**:
Job `UGH_021226_00002` (STK-0001-1, 600 g) dan `UGH_021226_00003`
(STK-0001-3, 30 g). Push tidak bisa dibatalkan; koreksi = dokumen baru.

---

## 5. Pergerakan data per bucket (contoh lengkap)

`prd_balance` sesudah tiap kejadian (q = gram, v = rupiah):

| Sesudah | Bucket (No. Stok · Unit · Tahap · Job) | q | v | Ledger yang menulis |
| --- | --- | ---: | ---: | --- |
| K2 | STK-0001 · UGH · Persiapan Grading · J1 | 1.000 | 10.000.000 | `Issued` |
| K3 | STK-0001 · UGH · Persiapan Grading · J1 | 0 | 0 | `Consumed` |
| | STK-0001-1 · UGH · QC Check · – | 600 | 6.347.368 | `Produced` |
| | STK-0001-2 · UGH · QC Check · – | 350 | 3.702.632 | `Produced` |
| | STK-0001-3 · UGH · QC Check · – | 30 | 0 | `Produced` |
| K4 | STK-0001-1 · UGH · Stand By | 600 | 6.347.368 | `Consumed` + `Produced` |
| | STK-0001-3 · UGH · Stand By | 30 | 0 | idem |
| | STK-0001-2 · UGH · Persiapan Grading · – · *QCK…01* | 350 | 3.702.632 | idem |
| K5 | STK-0001-2-1 · UGH · QC Check | 345 | 3.720.132 | `Consumed` + `Produced` |
| K6 | STK-0001-1 · **UPC** · Persiapan Assign · J2 | 600 | 6.347.368 | `TransferOut` + `TransferIn` |
| | STK-0001-3 · **UPC** · Persiapan Assign · J3 | 30 | 0 | idem |

Neraca WIP (buku besar): 10.000.000 (K1) + 50.000 (K3) + 17.500 (K5) =
**10.067.500** = Σ `value_balance` = 6.347.368 + 0 + 3.720.132.
Susut 20 g + 5 g hilang dari gram, bukan dari nilai (nilainya terbawa output).

Jurnal sepanjang alur (ERP):

| Kejadian | Debit | Kredit | Jumlah |
| --- | --- | --- | ---: |
| K1 | WIP | Persediaan | 10.000.000 |
| K3 | WIP | Biaya Produksi Dibebankan | 50.000 |
| K5 | WIP | Biaya Produksi Dibebankan | 17.500 |
| K2, K4, K6 | — | — | — |

Bila output BJL dan non-BJL beda akun WIP, jurnal K3 juga memindahkan nilai
antar akun WIP. Bila semua output BJL: Dr Beban Pemusnahan Produksi / Cr WIP.

---

## 6. Bagaimana Workspace membaca data

| Layar | Fungsi | Sumber |
| --- | --- | --- |
| Daftar Unit (kartu) | `unitCards` → `unitStageTotals` | `prd_balance` qty > 0 dikelompokkan Unit · tahap · langkah; dibatasi Unit user (`unitIdsOf`) |
| Tab Penerimaan | `waitingShipments(units)`, `incomingTransfers()` | `connect_log_stock_issue` tanpa `prd_receipt` hidup; `prd_transfer` `InTransit` ke Unit ini |
| Tab Persiapan / QC / Stand By / Dalam Perjalanan | `unitBoard(unitId)` | `prd_balance` qty > 0 Unit ini (indeks parsial `prd_balance_held_idx`), dikelompokkan per Job (atau per No. Stok tanpa Job) |
| Keterangan *Ada di Draft* | `gradingDraftBucketIds`, `qcDraftBucketIds` | bucket yang disebut Draft |
| Keterangan *Balik QC* | `qc_check_id` terisi | |
| Tujuan di Stand By | `nextStep(routeMap, …)` | `connect_prd_routing(_step)` |
| Pencarian | Enter pada No. Job / No. Stok persis membuka pekerjaannya | di memori halaman |

Aksi per tab di UGH: Persiapan Grading → **Buat Grading**, QC Check → **QC
Check**, Stand By → **Kirim**; klik baris membuka dokumen dengan baris itu.
Tombol *BSTB Pengeluaran* (keluar ke gudang) juga ada di Persiapan dan Stand By,
di luar lingkup bagian ini.

---

## 7. Integritas dan konkurensi

| Risiko | Penjaga |
| --- | --- |
| Dua orang posting dokumen sama | `updateMany … where status = 'Draft'` → `count !== 1` ditolak |
| Dua dokumen mengambil bucket sama | bucket dikunci `FOR UPDATE`; saldo dicek setelah dikunci |
| Isi Job berubah sejak Draft | grading membaca ulang Job saat Posting; QC menolak bila qty berubah |
| Nomor harian bentrok | `pg_advisory_xact_lock(hashtext(seri))`; MP lewat `sys_number_counter` |
| Periode ditutup di tengah posting | `holdProductionPeriod` (advisory lock periode, shared) |
| Posting setengah jadi | semua satu `prisma.$transaction`; pesan ke ERP ikut transaksi pengirim (satu database) |
| Produksi menyentuh tabel ERP | `tests/module-boundaries.test.ts` |
| Angka menyimpang | `npm run db:reconcile`: bucket = Σ ledger; WIP GL = nilai produksi + Stock Issue dalam perjalanan; posting seimbang (moves = costs − scrap); kedua sisi handover sepakat; grading keluar = masuk |

---

## 8. Ringkasan tabel (MECE per pemilik)

| Pemilik | Tabel | Dipakai di |
| --- | --- | --- |
| **ERP** | `log_stock_issue(_line, _tracking)` | K1 |
| | `log_stock_ledger/_balance`, `log_stock_valuation_ledger/_balance`, `log_stock_tracking` | K1 |
| | `acc_journal(_line)` | K1, K3, K5 |
| | `connect_prd_receipt` (pesan dari Produksi) | K2 |
| | `connect_prd_posting(_move, _cost)` (pesan dari Produksi) | K3, K5 |
| | `connect_prd_usage` | K2–K6 (master yang dipakai produksi) |
| | master asli: `m_item`, `ref_unit(_step)`, `ref_workstation`, `prd_routing(_step)`, `prd_rate_version(_line)`, `acc_fiscal_period` | prasyarat |
| **Produksi** | `connect_log_stock_issue(_line)` (pesan dari ERP) | K1 → K2 |
| | salinan master: `connect_m_item`, `connect_ref_unit(_step)`, `connect_ref_uom`, `connect_ref_warehouse`, `connect_prd_routing(_step)`, `connect_prd_rate_version(_line)`, `connect_acc_fiscal_period` | semua |
| | `prd_receipt(_line)` | K2 |
| | `prd_grading`, `prd_grading_input`, `prd_grading_output`, `prd_grading_employee`, `prd_aux_use` | K3, K5 |
| | `prd_qc_check(_line)` | K4 |
| | `prd_transfer(_line)` | K6 |
| | **buku**: `prd_balance`, `prd_ledger` | K2–K6 |
| | **identitas**: `prd_tracking`, `prd_tracking_info`, `prd_tracking_link`, `prd_job` | K2, K3, K5, K6 |
| | akses: `prd_user_unit`, `m_employee` | semua |
| **Bersama** | `sys_doc_type`, `sys_number_counter`, `audit_log` | semua |

---

## 9. Di luar bagian ini

- Proses UPC (Assign), UPY dan BSTB Penyebaran yang membentuk partai: bagian 05 dan 08.
- Reproses ke Unit lain dan Reject (BSTB Pengeluaran): bagian 10.
- Grading dengan Job yang memegang beberapa partai, Job Order: bagian 07.
- Laporan: Saldo Produksi (per Unit/tahap), Kartu Produksi, Telusur Produksi (silsilah `prd_tracking_link`).
- Untuk menguji alur ujung ke ujung: `tests/simulasi-po-sampai-finish-goods.test.ts` (melewati UGH dengan fungsi yang sama).
