# Alur Produksi 10 — Push dan BSTB: pindah Unit, partai dan checkpoint

Cara satu Unit mengirim barang **dari Stand By ke Persiapan Unit berikutnya** menurut
routing. Tiga jenis dokumen satu tabel (`prd_transfer`), **jenisnya ditentukan otomatis**
dari routing, bukan dipilih pengguna.

| Bagian | File / fungsi |
| --- | --- |
| Dokumen | `production-transfer.ts` → `check`, `sendTransfer`, `receiveTransfer` |
| Aturan routing | `production-route.ts` → `routeMap`, `nextStep` |
| Buku | `production-ledger.ts` → `transferBucket`, `sendInTransit`, `formPartai`, `joinPartai`, `issueJob` |
| Izin | `PRODUCTION_TRANSFER_VIEW / _CREATE / _RECEIVE` |
| Nomor | Push `PSH_<unit asal>_…`; BSTB dan BSTB Penyebaran `BST_<unit tujuan>_…` |

---

## 1. Konsep

| Jenis (`kind`) | Kapan | Perilaku | Status |
| --- | --- | --- | --- |
| **Push** | Unit asal dan tujuan **satu Workstation** | barang **langsung** masuk Persiapan tujuan | langsung *Diterima* |
| **BSTB** | **beda Workstation** | barang tetap di Unit asal sebagai **Dalam Perjalanan** sampai Unit tujuan menekan *Terima* | *Dalam Perjalanan* → *Diterima* |
| **BSTB Penyebaran** (`BstbPartai`) | BSTB yang keluar dari langkah bertanda **Buat Partai** | sama dengan BSTB, **partai lahir saat Terima** | sama |

(Satu Push yang keluar dari langkah *Buat Partai* membentuk partai **seketika**.)

- **Tujuan = Unit berikutnya pada routing barang itu** (routing partainya, atau routing
  yang dikunci cap No. Stok sebelum partai lahir). Tujuan lain ditolak.
- **Hanya barang di Stand By** yang bisa dikirim. Barang Persiapan belum dikerjakan.
- **Tanpa Draft dan tanpa jurnal**: nilai tetap di WIP.
- **Job keluar utuh.** **No. Stok tanpa Job keluar sebanyak qty yang diketik, dan setiap
  ambilan mendapat No. Job baru** di Unit pengirim (satu ambilan satu Job, W92) — kecuali
  bila tujuannya Unit **Packing**.
- **Satu dokumen satu partai**, kecuali **sesudah checkpoint terakhir** routing.
- **Checkpoint**: Unit bertanda checkpoint mengirim **seluruh isi partai bersama**.

## 2. Aturan

| Aturan | Pesan |
| --- | --- |
| Unit asal dan tujuan aktif; tujuan ≠ asal | *… nonaktif.* / *Tujuan sama dengan Unit asal.* |
| Baris masih di Stand By Unit asal (bukan bahan penolong) | *Barang ini tidak lagi di Stand By unit ini.* |
| Job: semua No. Stok Job ikut | *No. Job … dikirim utuh: … belum ikut.* |
| Qty tanpa Job: > 0, ≤ saldo, 4 desimal | *Melebihi saldo* |
| Barang satu routing | *Barang mengikuti routing yang berbeda: kirim dalam dokumen terpisah.* |
| Tujuan = Unit berikutnya | *Tujuan harus Unit berikutnya pada routing barang ini.* |
| Unit terakhir routing tidak punya tujuan | *… adalah Unit terakhir routing* (gunakan file 12) |
| Satu partai (kecuali sesudah checkpoint terakhir) | *Satu dokumen hanya untuk satu partai.* |
| **Buat Partai**: barang belum berpartai; satu Line | *Hanya barang yang belum berpartai yang membentuk partai baru.* / *Satu partai hanya untuk satu Line* |
| **Checkpoint**: seluruh isi partai ikut | *… adalah checkpoint: seluruh isi partai dikirim bersama. Masih ada n baris …* |

## 3. Yang terjadi

### Push (satu transaksi, selesai seketika)

`sendTransfer`: 

1. Pegang periode, cek ulang, buat `prd_transfer` (`PSH_…`, `Received`).
2. Bila langkah asal bertanda *Buat Partai*: `formPartai` (partai `P_<ddmmyy>_<NNNNN>`
   untuk Line dan routing barang) dan **Job yang dibawa bergabung** ke partai (`joinPartai`).
3. Tiap baris: bila tanpa Job (dan tujuan bukan Packing) `issueJob` memberi No. Job baru;
   `transferBucket`: **Stand By asal → Persiapan tujuan** (ledger `TransferOut −`,
   `TransferIn +`, nilai sama); baris `prd_transfer_line`.

### BSTB — Kirim

Sama seperti Push, tetapi barang dipindah ke bucket **Dalam Perjalanan di Unit asal**
(`sendInTransit`, ledger `TransferOut`/`TransferIn` di Unit asal, dokumen transit dicatat
di bucket). Status dokumen *Dalam Perjalanan*. Partai belum lahir.

### BSTB — Terima (Unit tujuan)

`receiveTransfer` (tanggal Terima = **hari ini**, tidak diketik):

1. Status `InTransit → Received` bersyarat; pegang periode.
2. **BSTB Penyebaran**: `formPartai` lalu `joinPartai` untuk semua Job di dokumen.
3. Tiap baris `transferBucket` dari **Dalam Perjalanan** ke **Persiapan tujuan** dengan
   partai (bila lahir) dan Job yang sama.

## 4. Rumus

```
nilai dipindah = round( V × q ÷ Q )   (V utuh bila q = Q)    — sama di Push, Kirim dan Terima
tidak ada perhitungan tarif, tidak ada pembagian nilai
```

## 5. Jurnal

**Tidak ada**, untuk Push maupun BSTB: nilai hanya berpindah Unit di dalam WIP.

## 6. Contoh (cerita)

| Dokumen | Jenis | Isi | Hasil |
| --- | --- | --- | --- |
| `PSH_UGH_081226_00001` | Push UGH → UPC | SH-A `STK-0001-1`, 600 g, 8.066.667, tanpa Job | **Job baru `UGH_081226_00002`**; Persiapan UPC |
| `PSH_UPC_081226_00001` | Push UPC → UPY | Job `UGH_081226_00002`, 600 g, 8.096.667 | Job terbawa; Persiapan UPY |
| `BST_UCL_081226_00001` | **BSTB Penyebaran** UPY → UCL (UPY = *Buat Partai*) | MK 400 g, SG 150 g, tanpa Job | **Job baru `UPY_081226_00001` (MK), `_00002` (SG)**; Kirim: Dalam Perjalanan di UPY; **Terima: partai `P_081226_00001` lahir**, kedua Job bergabung, barang di Persiapan UCL |
| `BST_UML_081226_00001` | BSTB UCL → UML | dua Job, 550 g, 8.224.667 | Terima: Persiapan UML |
| `BST_UP5_081226_00001` | BSTB UML → UP5 | Job `UML_081226_00001`, 540 g, 8.307.167 | Terima: Persiapan UP5 |

Ledger satu baris contoh (Terima `BST_UCL_…`): `TransferOut −400 / −5.901.576` di UPY
(Dalam Perjalanan) dan `TransferIn +400 / +5.901.576` di UCL (Persiapan, partai P_081226_00001,
Job UPY_081226_00001).

Nilai yang dibawa tiap dokumen adalah nilai bucket pada saat dikirim: `BST_UCL_…` membawa
8.114.667 (sebelum tarif Cabut), `BST_UML_…` 8.224.667 (sesudah Cabut menambah 110.000).

## 7. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `prd_transfer` | `transfer_no`, `kind` (Push / Bstb / BstbPartai / Start), unit asal dan tujuan, status, `partai_id`, `line_id` dan `routing_id` (hanya saat lahir partai) |
| `prd_transfer_line` | bucket asal, No. Stok, Job, `is_new_job`, qty, nilai, bucket transit dan tujuan |
| `prd_job` | Job baru bila barang tanpa Job |
| `prd_partai` | partai yang lahir |
| `prd_balance`, `prd_ledger` | pindah bucket |

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **BSTB tidak pernah di-Terima** | barang menunggu *Dalam Perjalanan* di Unit asal; tetap WIP dan terlihat di Saldo Produksi |
| **Partai lahir saat Terima, bukan Kirim** | untuk BSTB Penyebaran; barang Dalam Perjalanan belum berpartai |
| **Push yang keluar dari Buat Partai** | partai lahir seketika |
| **Barang tanpa Job dikirim sebagian** | tiap ambilan satu Job baru; sisa tetap di Stand By |
| **Tujuan Packing** | barang tanpa Job tidak diberi Job baru (Packing bukan proses ber-Job) |
| **Checkpoint** | satu baris partai tertinggal di Unit lain → ditolak sampai semua baris partai siap |
| **Dua routing berbeda** | dokumen terpisah |
| **Routing diganti setelah partai lahir** | partai tetap memakai routingnya |
| **Unit terakhir routing** | tidak dikirim dengan dokumen ini; pakai BSTB ke Finish Goods (file 12) |
| **Terima beda periode dengan Kirim** | Terima dibukukan pada tanggal hari itu; periode terkunci menolak Terima |
| **Barang Balik QC / Persiapan** | tidak bisa dikirim (bukan Stand By) |

## 9. Cek cepat

```sql
-- BSTB yang masih di jalan
SELECT transfer_no, from_unit_id, to_unit_id FROM prd_transfer WHERE status = 'InTransit';
-- isi sebuah partai dan di mana barangnya
SELECT b.unit_id, b.stage, t.tracking_no, b.qty_balance FROM prd_balance b
  JOIN prd_tracking t ON t.id = b.tracking_id
 WHERE b.partai_id = (SELECT id FROM prd_partai WHERE partai_no = 'P_081226_00001') AND b.qty_balance > 0;
```
