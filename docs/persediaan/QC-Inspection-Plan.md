# QC Inspection — Mengubah Status Stok

> Status: **disetujui user 15/12/2026 dengan semua rekomendasi OD-1–OD-7** (P391).
> Langkah 1–3 dibangun; langkah 4 (OD-4 karantina otomatis, OD-5 pemusnahan
> dari Diblokir) dan OD-6 (Kartu Stok) belum.
>
> Dasar: `sys_stock_status` (Tersedia, Karantina, Diblokir), bucket stok
> gudang · lokasi · No. Stok · status (P120, P136), `inventory.ts`
> (`issueStock`, `receiveStock`), Transfer Kirim yang memindah bucket tanpa
> mengubah MAC (P300 OD-6), Stock Adjustment *Pilih Stok* (P357).

---

## 1. Masalah

Status stok sudah ada di bucket sejak P120, tetapi **tidak ada dokumen yang
mengubahnya**. Status hanya ditentukan saat barang masuk (Receipt Note retur
memilih status, P289; Stock Receipt memilih status per No. Stok, P340) dan
sesudah itu terkunci. Barang Karantina tidak bisa dilepas ke Tersedia, barang
Tersedia yang ternyata rusak tidak bisa ditahan.

Yang diminta: satu menu di Persediaan yang **mengambil barang dan mengubah
statusnya saja** — qty tetap, nilai tetap, gudang, lokasi dan No. Stok tetap.

## 2. Perbandingan ERP mainstream

| ERP | Cara menangani | Nilai |
| --- | --- | --- |
| **SAP S/4HANA** | Stok punya tiga jenis: *Unrestricted*, *Quality Inspection*, *Blocked*. Pindah jenis = **transfer posting** (MIGO, movement 321 QI→Unrestricted, 343/344 Blocked↔Unrestricted, 349/350 Blocked↔QI). Dengan modul QM: *inspection lot* lalu **Usage Decision**, yang memposting movement itu | Tidak ada jurnal: plant dan material sama, pool valuasi sama |
| **NetSuite** | Dokumen sendiri **Inventory Status Change**: lokasi, item, lot, *From Status* → *To Status*, qty. Status (Good, Damaged, QC…) master yang bisa ditambah, tiap status punya flag *Make Inventory Available* | Tanpa jurnal |
| **Dynamics 365 SCM** | **Inventory status** adalah dimensi stok; diubah lewat *Inventory status change* / *Transfer journal* antar status; status diberi flag *Inventory blocking* | Tanpa jurnal |
| **Business Central** | Tidak ada status di bucket; lot diblokir lewat *Lot No. Information → Blocked*, atau barang dipindah ke bin/lokasi QC dengan *Item Reclassification Journal* | Tanpa jurnal bila lokasi sama |
| **Odoo** | Quality Check / Quality Alert; barang yang ditahan dipindah ke **lokasi** QC atau Scrap lewat transfer internal | Tanpa jurnal (lokasi internal) |
| **ERPNext** | **Quality Inspection** (hasil Accepted / Rejected, bacaan parameter) terkait Purchase Receipt; yang ditolak masuk *Rejected Warehouse* | Tanpa jurnal |

**Pola yang sama di semuanya:**

1. Status adalah **dimensi stok**, bukan atribut barang. Mengubahnya =
   memindah qty dari satu bucket ke bucket lain di tempat yang sama.
2. **Nilai tidak bergerak dan tidak ada jurnal**, karena pool valuasi tidak
   peduli status (di ERP ini pool per item, P114).
3. Ada **dokumen bernomor** yang meninggalkan jejak (SAP material document,
   NetSuite Inventory Status Change), bukan sekadar mengedit kolom.
4. Hanya status yang **bisa dijual / dipakai** yang ditawarkan ke dokumen
   keluar (flag *Make Inventory Available* / *Unrestricted*). Di ERP ini sudah
   ada: `sys_stock_status.is_issuable`.

Yang paling dekat dengan permintaan (*hanya ubah status*) adalah **NetSuite
Inventory Status Change** dan **SAP transfer posting 321/343/350**. Pencatatan
hasil uji (parameter, sampel, sertifikat) seperti QM / ERPNext **tidak**
diminta, jadi di luar scope (§6).

## 3. Kesesuaian dengan flow yang ada

| # | Yang sudah ada | Dampak |
| --- | --- | --- |
| K1 | Bucket = gudang · lokasi · No. Stok · status (`log_stock_balance`, unik) | Ubah status = keluar dari bucket A, masuk bucket B di gudang, lokasi dan No. Stok yang sama |
| K2 | Transfer Kirim memindah bucket dengan `issueStock` lalu `receiveStock` pada nilai yang baru dilepas, Q dan V pool kembali persis (P301) | **Dipakai ulang apa adanya**: tidak ada fungsi buku baru, MAC tidak berubah, tanpa jurnal, aturan kembar nilai KB tetap |
| K3 | Stock Adjustment memilih baris dari saldo qty > 0 (*Pilih Stok*, P357) | Dialog yang sama untuk mengambil barang |
| K4 | Gudang per user (`log_user_warehouse`, P301) | QC Inspection hanya di gudang user |
| K5 | Delivery Note `sales_delivery` hanya dari Tersedia; Purchase Return dan Transfer dari status apa pun | Barang Reject otomatis tidak bisa dijual, tetap bisa diretur ke supplier |
| K6 | **Stock Issue Pemusnahan hanya dari Tersedia** (P324, `stock-issue.ts`) | Celah: barang Reject harus bisa dimusnahkan dari Diblokir. Diusulkan dibuka (OD-5) |
| K7 | Receipt Note pembelian selalu masuk Tersedia (P342) | Tanpa perubahan, QC hanya bisa *menahan* sesudah barang tersedia. Usulan karantina otomatis di OD-4 |
| K8 | Kartu Stok membaca pergerakan bucket | Ubah status muncul dua baris (status lama −, status baru +), netto gudang 0 (OD-6) |

Tidak ada konsep KB yang dilanggar: nilai tidak berubah, buku stok ditulis
hanya oleh `inventory.ts`, dokumen tidak memposting jurnal.

## 4. Usulan

### 4.1 Dokumen

**QC Inspection** — `log_qc_inspection(_line)`, `QCI/YYYY/MM/NNNN`,
Persediaan › Operasi Gudang, `/inventory/qc-inspection`.

- **Header:** Gudang (milik user, bukan Gudang Transit), Tanggal, Pemeriksa
  (teks bebas, opsional), Catatan. Gudang terkunci begitu ada baris.
- **Baris:** *Pilih Stok* membuka saldo gudang itu (Barang · No. Stok · Lokasi
  · Status · Qty, qty > 0, bisa dicari). Tiap baris menyimpan bucket asal
  (No. Stok, lokasi, status lama), **Qty** yang diubah, **Status Baru** dan
  **Alasan** (opsional).
  - Boleh sebagian: dari 10 kg Karantina, 8 kg → Tersedia, 2 kg → Diblokir =
    dua baris dari bucket yang sama (*Bagi*). Σ qty baris satu bucket ≤ saldo
    bucket.
  - Status Baru ≠ status lama.
  - Qty empat desimal, kecuali baris yang mengambil seluruh sisa bucket (P359).
- **Lifecycle:** Draft → *Posting* → Diposting; *Batalkan* Draft dengan alasan.
  Tanpa Ajukan / persetujuan (seperti Stock Adjustment, P357).
  *Simpan Draft* / *Simpan & Posting* (P309).

### 4.2 Posting

Satu transaksi, periode ditahan (`holdPostingPeriod`, P222):

1. Kunci pool item yang disentuh.
2. Tiap baris: `issueStock` dari bucket asal (status lama), lalu `receiveStock`
   ke gudang, lokasi dan No. Stok yang sama dengan **status baru** dan **nilai
   yang baru dilepas**. Q dan V pool kembali persis; MAC tetap.
3. Bucket yang berubah sejak dipilih atau kurang qty ditolak, menyebut No. Stok
   dan kedua angka.
4. **Tanpa jurnal.** Konfirmasi Posting menulis
   *"Mengubah status n baris. Qty dan nilai persediaan tidak berubah, tidak ada
   journal."*

### 4.3 Penjaga dan laporan

- `db:reconcile`: tiap baris posted punya pasangan baris ledger (−q status
  lama, +q status baru) dengan nilai saling meniadakan, dan tidak ada jurnal.
- Saldo Stok sudah menampilkan status (*Tidak Tersedia*, P326); tidak perlu
  diubah.
- Permission: `QC_INSPECTION_VIEW / _CREATE / _EDIT / _POST / _CANCEL`,
  diberikan migrasi ke pemegang `STOCK_ADJUSTMENT_*` yang sepadan.

### 4.4 Skema

Tabel baru saja, tidak ada kolom berubah:

```
log_qc_inspection       id, inspection_no, inspection_date, warehouse_id,
                        inspector, note, status (QcInspectionStatus),
                        status_reason, created_*/updated_*
log_qc_inspection_line  id, qc_inspection_id, seq, item_id, tracking_id,
                        location_id?, from_stock_status_id, to_stock_status_id,
                        base_qty, base_cost_amount (diisi saat Posting,
                        informasi), reason
```

## 5. Langkah bangun

1. Migrasi, DBML, permission, tipe dokumen, modul `qc-inspection.ts` +
   workflow + action + test (posting, sebagian, bucket berubah, pool tetap).
2. Register (`DocumentRegister`) dan form (header → tab *Inspeksi* → Riwayat),
   dialog *Pilih Stok* dipakai bersama Stock Adjustment.
3. `db:reconcile`, Kartu Stok (OD-6), dokumen di §1.1 dan §12.
4. (Bila disetujui) OD-4 karantina otomatis dan OD-5 pemusnahan dari Diblokir.

## 6. Di luar scope

- Mencatat hasil uji (parameter, sampel, sertifikat, AQL) — SAP QM / ERPNext.
- Memindah lokasi (C34) atau gudang (Transfer Kirim) dalam dokumen yang sama.
- Status di produksi (`prd_balance` tidak punya status; QC produksi sudah ada
  sebagai QC Check per Unit).
- Inspeksi berbasis aturan (otomatis per supplier / item / frekuensi).

## 7. Pertanyaan untuk user

| # | Pertanyaan | Rekomendasi |
| --- | --- | --- |
| OD-1 | Nama status. Sekarang **Tersedia · Karantina · Diblokir**. Anda menyebut *Release / Reject*. | Tetap tiga status seperti SAP (Unrestricted · QI · Blocked): **Release = Tersedia, Reject = Diblokir**, Karantina = menunggu QC. Tidak menambah status baru. Alternatif: ganti nama Diblokir → *Reject* (hanya label) |
| OD-2 | Status boleh ditambah user (master seperti NetSuite) atau tetap data sistem? | Tetap data sistem; tambah lewat seed bila perlu |
| OD-3 | Nama menu: *QC Inspection* atau *Ubah Status Stok*? | **QC Inspection** sesuai permintaan, nomor `QCI/…` |
| OD-4 | Barang pembelian otomatis masuk **Karantina** bila item ditandai *Perlu QC* (`m_item.requires_qc`), seperti SAP "post to inspection stock"? | Ya, sebagai langkah 4 — tanpa ini QC hanya menahan barang yang sudah tersedia. Bonus pembelian ikut |
| OD-5 | Stock Issue *Pemusnahan* boleh mengambil dari Diblokir / Karantina? | Ya (sekarang hanya Tersedia), agar barang Reject bisa dimusnahkan |
| OD-6 | Di Kartu Stok, ubah status dihitung Masuk / Keluar? | Tidak: ditampilkan dua baris tetapi dikeluarkan dari headline Masuk / Keluar (sama dengan pindah tahap di produksi, P366) |
| OD-7 | Perlu persetujuan (Ajukan → Setujui) sebelum Posting? | Tidak, seperti Stock Adjustment; izin `_POST` yang membatasi |
