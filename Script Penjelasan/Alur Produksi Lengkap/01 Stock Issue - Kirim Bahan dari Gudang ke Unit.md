# Alur Produksi 01 — Stock Issue: Kirim bahan dari gudang ke Unit

Awal dari seluruh alur. Dokumen ini ada di **ERP** (Persediaan › Pengeluaran Barang ›
Stock Issue). Ia mengeluarkan bahan dari gudang dan **memindahkan nilainya dari
Persediaan ke WIP** pada saat Kirim, sehingga barang yang sedang di jalan sudah dihitung
sebagai barang dalam proses.

| Bagian | File / fungsi |
| --- | --- |
| Katalog tujuan | `stock-issue-purposes.ts` |
| Cek dan Kirim | `stock-issue.ts` → `checkStockIssue`, `transitionStockIssue` |
| Pengeluaran stok | `inventory.ts` → `issueStock` |
| Pesan ke Produksi | `handover.ts` → `IssueSent`; diterima `production-receipt.ts` → `takeIssueSent` |
| Izin | `STOCK_ISSUE_VIEW / _CREATE / _EDIT / _SUBMIT` (Kirim) `/ _CANCEL`; hanya gudang milik pengguna |

---

## 1. Konsep

Stock Issue adalah dokumen mandiri berdasarkan **tujuan** (katalog di kode). Yang
masuk alur produksi ada dua:

| Tujuan | Ke mana | Line | Nomor |
| --- | --- | --- | --- |
| **BSTB Issue · Bahan ke Produksi** (`production_issue`) | hanya **Unit pertama routing** Line itu | **wajib**, satu Line per dokumen | `BSTB_<unit>_<ddmmyy>_<NNNNN>` |
| **BSTB Issue · Bahan Penolong** (`auxiliary_issue`) | Unit mana pun yang memakainya | tidak | `BSTB_<unit>_<ddmmyy>_<NNNNN>` |

(Dua tujuan lain, *Pemusnahan* dan *Pengambilan Sampel*, tidak punya Unit: Draft →
Posting, Dr beban / Cr Persediaan, `SIS/YYYY/MM/NNNN`. Tidak dibahas di sini.)

Dua kata kunci:

- **Barang tetap bernomor sama.** Lot gudang menjadi No. Stok yang sama di produksi.
- **Nilai dibekukan di Kirim.** Rupiah yang dilepas gudang ditulis ke baris Stock Issue
  dan dikirim ke Produksi; Produksi tidak menghitung ulang.

Siklus hidup: **Draft → Kirim → Dalam Perjalanan → Diterima** (Diterima ditulis ketika
Unit menerima, file 02). **Batalkan** hanya untuk Draft, dengan alasan. Setelah Kirim
tidak ada jalan kembali: barang yang salah kirim diterima Unit lalu dikembalikan dengan
BSTB Pengeluaran (file 12).

---

## 2. Isi dokumen

| Bagian | Isi |
| --- | --- |
| Header | Tujuan, Gudang asal, **Line** (hanya *Bahan ke Produksi*), Unit tujuan, Tanggal, Catatan |
| Baris | satu **barang** per baris, qty **satuan dasar**, lalu **pilihan lot** (`pick`): lot · lokasi · status stok, masing-masing qty |

Satu barang hanya sekali per dokumen. Pilihan lot sama dengan Delivery Note: tiap pick
adalah satu bucket stok (`log_stock_balance`), jumlah semua pick = qty baris persis
(untuk Kirim; Draft boleh belum lengkap).

---

## 3. Aturan yang dicek (Simpan dan lagi di Kirim)

| Aturan | Pesan bila dilanggar |
| --- | --- |
| Gudang aktif dan **bukan Gudang Transit** | *Gudang tidak ditemukan atau nonaktif* / pesan Gudang Transit |
| Tujuan produksi: Unit aktif dan **Unit pertama routing Line itu** | *Bahan masuk produksi lewat Unit pertama routing Line.* |
| Tujuan produksi: **Line** aktif dan punya routing aktif | *Line tidak ditemukan, nonaktif, atau belum punya routing aktif.* |
| Hanya **Barang dengan Kelola Stok** | *Hanya Barang dengan Kelola Stok yang dapat dikeluarkan.* |
| Qty > 0, paling banyak **4 desimal** | *Paling banyak 4 angka desimal.* |
| Satu barang sekali | *… dipilih lebih dari sekali.* |
| Stok lot cukup di bucket (di Kirim) | *Stok … tidak cukup: tersedia X, diminta Y.* |
| Tanggal dalam periode yang terbuka | pesan periode |
| Akun WIP dan Persediaan lengkap di Kategori Item | *Lengkapi Account Kategori Item … Account WIP…* |

---

## 4. Yang terjadi saat Kirim (satu transaksi)

`transitionStockIssue(id, "submit")`:

1. **Pegang periode** (`holdPostingPeriod`) dan **cek ulang** seluruh dokumen dari
   database (`recheck`); ada yang berubah → ditolak.
2. Status `Draft → InTransit`, hanya bila masih Draft (`updateMany … count = 1`;
   dua Kirim bersamaan: satu menang).
3. Untuk **setiap pick**: `issueStock` mengeluarkan stok dari bucket gudang dan
   mengurangi kolam nilai (§5). Hasilnya `cost` ditulis ke
   `log_stock_issue_tracking.base_cost_amount` dan menjadi nilai beku lot itu.
4. Jumlah `cost` per baris ke `log_stock_issue_line.base_cost_amount`; total ke header.
5. **Jurnal** (§6), bila total nilai > 0.
6. Untuk tujuan ber-Unit: kirim pesan **`IssueSent`** (nomor, tujuan, tanggal, Unit,
   Line, gudang, daftar No. Stok dengan qty dan nilai beku). Pesan ditulis ke
   `connect_log_stock_issue(_line)` di sisi Produksi (`takeIssueSent`), yang
   **menolak** bila Unit, gudang, Line atau barang tidak dikenal di Produksi.
7. Audit `submit`.

**Tidak ada reservasi.** Draft tidak mengambil stok; dua Draft boleh memilih lot yang
sama dan yang diposting kedua ditolak bila stok sudah habis.

---

## 5. Tabel yang ditulis

| Tabel | Saat | Isi |
| --- | --- | --- |
| `log_stock_issue` | simpan / Kirim | header, status, `journal_id`, `base_cost_amount` |
| `log_stock_issue_line` | simpan / Kirim | barang, `base_qty`, `base_cost_amount` |
| `log_stock_issue_tracking` | simpan / Kirim | pick: lot, lokasi, status, `base_qty`, `base_cost_amount` |
| `log_stock_ledger` | Kirim | satu baris `−qty` per pick (nomor `MS/…`, satu nomor per posting) |
| `log_stock_balance` | Kirim | bucket gudang · lokasi · lot · status berkurang |
| `log_stock_valuation_ledger` | Kirim | satu baris `−qty`, `−nilai` per pick (nomor `MN/…`) |
| `log_stock_valuation_balance` | Kirim | kolam nilai **per barang** (seluruh perusahaan) berkurang |
| `acc_journal`, `acc_journal_line` | Kirim | satu jurnal bertanggal Stock Issue |
| `connect_log_stock_issue`, `_line` | Kirim | salinan kiriman di Produksi, menunggu Terima |

---

## 6. Rumus dan jurnal

### Nilai yang dilepas (`issueStock`, P114)

Kolam nilai per barang menyimpan `Q` dan `V` saja; rata-rata hanya turunan.

```
r = round( V × q ÷ Q )          kalikan dulu, bagi terakhir, bulatkan setengah ke atas
bila q = Q (mengosongkan kolam)  r = V utuh
```

Mengeluarkan melebihi stok bucket ditolak. Tidak ada stok negatif.

### Jurnal

Per baris yang bernilai > 0, dua baris jurnal (tanggal Stock Issue, mata uang dasar):

```
Dr  akun WIP Kategori Item barang           r      (tujuan ber-Unit: tanpa fallback)
    Cr  akun Persediaan Kategori Item barang   r   (bila kosong: Account Mapping)
```

Barang bernilai 0 tidak membuat jurnal; bila seluruh dokumen nol, tidak ada jurnal sama
sekali.

### Contoh (cerita)

`BSTB_UGH_081226_00001`, Line contoh, gudang Bahan Baku, SM lot STK-0001 qty 1.000 g.
Kolam SM `Q = 2.000`, `V = 24.000.000`:

```
r = round(24.000.000 × 1.000 ÷ 2.000) = 12.000.000
Dr  Persediaan Barang Dalam Proses     12.000.000
    Cr  Persediaan Bahan Baku             12.000.000
Kolam SM sesudahnya: Q = 1.000, V = 12.000.000 (rata-rata tetap 12.000/g)
```

`BSTB_UP5_081226_00001` (bahan penolong, tanpa Line), BOX 5 pcs; kolam `Q = 100`,
`V = 200.000`: `r = round(200.000 × 5 ÷ 100) = 10.000`; Dr WIP 10.000 / Cr Persediaan
10.000.

---

## 7. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Stok kurang saat Kirim** | seluruh Kirim ditolak, tidak ada stok bergerak; pesan menyebut lot, lokasi, tersedia dan diminta |
| **Pick belum lengkap** | Draft boleh disimpan; Kirim menolak |
| **Dua pengguna memilih lot yang sama** | Draft tidak mengunci; yang Kirim lebih dulu menang |
| **Line tidak punya routing aktif** | tidak muncul di pilihan; bila routing dinonaktifkan sesudah Draft dibuat, Kirim menolak |
| **Unit bukan Unit pertama routing** | ditolak; barang ke Unit lain masuk lewat Push atau BSTB (file 10), bukan Stock Issue |
| **Barang nilai 0** | masuk produksi tanpa jurnal; nilai 0 terbawa |
| **Unit atau barang belum ada di Produksi** | `IssueSent` ditolak (`HandoverRefusal`) dan **seluruh Kirim dibatalkan**; master harus lengkap di sisi Produksi (`connect_*`) |
| **Periode terkunci** | ditolak |
| **Bahan penolong** | tidak butuh Line; di Terima tidak mendapat No. Job dan tidak dicap Line (file 02) |
| **Salah kirim** | tidak bisa dibatalkan; Unit menerima lalu mengeluarkannya lagi (BSTB Pengeluaran, file 12) |
| **Kirim terulang** | status sudah `InTransit`, ditolak (*berstatus ini tidak dapat di-kirim*) |

## 8. Cek cepat

```sql
-- nilai dibekukan: baris = jumlah pick = jurnal
SELECT i.issue_no, i.status, i.base_cost_amount,
       (SELECT SUM(t.base_cost_amount) FROM log_stock_issue_line l
          JOIN log_stock_issue_tracking t ON t.stock_issue_line_id = l.id
         WHERE l.stock_issue_id = i.id) AS jumlah_pick
  FROM log_stock_issue i WHERE i.issue_no = 'BSTB_UGH_081226_00001';
-- kiriman yang menunggu di Produksi
SELECT issue_no, unit_id FROM connect_log_stock_issue ci
 WHERE NOT EXISTS (SELECT 1 FROM prd_receipt r WHERE r.connect_log_stock_issue_id = ci.id AND r.status <> 'Cancelled');
```
