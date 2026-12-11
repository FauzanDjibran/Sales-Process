# Alur Produksi 12 — Production Issue: Kirim barang keluar produksi

Cara barang **meninggalkan aplikasi Produksi** menuju gudang. Satu dokumen dua tujuan:
**BSTB ke Finish Goods** (barang jadi) dan **BSTB Pengeluaran** (barang yang dikeluarkan
dari Unit mana pun). Production Issue **tidak membuat jurnal** dan tidak menyentuh stok
gudang; ia membekukan nilai, menahan barang sebagai Dalam Perjalanan, dan mengabari ERP.
Gudang yang menerimanya (file 13).

| Bagian | File / fungsi |
| --- | --- |
| Dokumen | `production-issue.ts` → `check`, `sendProductionIssue`, `takeReceiptReceived` |
| Buku | `production-ledger.ts` → `sendInTransit`, `takeFromBucket` |
| Katalog | `production-handover-shape.ts` → `PRODUCTION_ISSUE_PURPOSES` |
| Pesan | `handover.ts` → `ReceiptSent` (ke ERP), `ReceiptReceived` (dari ERP) |
| Izin | `PRODUCTION_ISSUE_VIEW`, `PRODUCTION_ISSUE_SEND` |
| Nomor | `BFG_<unit>_<ddmmyy>_<NNNNN>` dan `BPG_<unit>_<ddmmyy>_<NNNNN>` |

---

## 1. Konsep

| Tujuan | Dari | Barang | Nilai |
| --- | --- | --- | --- |
| **BSTB ke Finish Goods** (`finish_goods`, `BFG_`) | **Stand By Unit terakhir routing** (`endsLine`) | tiap No. Stok **utuh**, Job beserta isinya; bahan penolong tidak | selalu **terbawa** |
| **BSTB Pengeluaran** (`return`, `BPG_`) | **Persiapan atau Stand By Unit mana pun**, bahan penolong boleh | Job utuh; No. Stok tanpa Job **boleh sebagian**; Job berakhir di sini | dipilih **Unit saat Kirim**: *Nilai terbawa* atau *Tanpa nilai* |

- Tidak ada Draft dan tidak ada Batal: **dibuat dan dikirim sekaligus**.
- Alasan BSTB Pengeluaran (daftar di kode) hanya untuk dibaca.
- **Gudang tujuan**: gudang aktif, bukan Gudang Transit. Gudang tidak harus punya lokasi.
- Nilai **dibekukan di baris** pada saat Kirim; gudang tidak menghitung ulang.
- Setelah Kirim barang menjadi **Dalam Perjalanan di Unit pengirim**, dalam bucket tersendiri
  untuk dokumen ini (kunci bucket memuat dokumen transit), sehingga dua dokumen atas
  No. Stok yang sama menyimpan nilainya masing-masing.

## 2. Aturan

| Aturan | Pesan |
| --- | --- |
| Unit asal aktif; BSTB ke Finish Goods hanya dari **Unit terakhir routing** | *…bukan Unit terakhir routing: kirim lewat Push atau BSTB.* |
| Gudang aktif dan bukan Transit | *Pilih Gudang aktif.* |
| Tanggal terisi | *Isi tanggal.* |
| BSTB Pengeluaran: nilai dipilih; alasan dalam daftar | *Pilih nilai barang: terbawa atau tanpa nilai.* / *Alasan tidak dikenal.* |
| Barang masih di tahap yang boleh (Stand By; Persiapan atau Stand By untuk Pengeluaran) | *Ada barang yang tidak lagi di Stand By unit ini. Muat ulang.* |
| Satu bucket sekali | *…dipilih lebih dari sekali.* |
| Qty: Job dan Finish Goods **utuh**; tanpa Job (Pengeluaran) 4 desimal ≤ saldo | *Melebihi saldo.* |
| **Job utuh**: semua No. Stok Job di tahap yang sama ikut | *No. Job … dikirim utuh: … belum ikut.* |
| Periode produksi terbuka | pesan periode |

## 3. Yang terjadi saat Kirim (satu transaksi)

`sendProductionIssue`:

1. Pegang periode produksi; cek ulang aturan.
2. Nomor harian per Unit pengirim dengan kunci seri (tidak bentrok).
3. Buat `prd_issue` (status *Dalam Perjalanan*).
4. Tiap baris `sendInTransit`: dari bucket Stand By (atau Persiapan) ke bucket **Dalam
   Perjalanan** Unit yang sama; ledger `TransferOut −` lalu `TransferIn +`; nilai dilepas
   `round(V×q÷Q)` (V utuh bila q = Q) dan **dicatat ke `prd_issue_line.base_cost_amount`**.
   Tiap baris menyimpan Job, partai, bucket asal dan bucket transit.
5. Kirim `ReceiptSent` ke ERP: nomor, tujuan, tanggal, Unit, gudang, catatan (alasan +
   catatan), **mode nilai**, dan per No. Stok: qty, **nilai beku**, kadaluarsa, No. Job,
   partai. ERP menyalinnya ke `connect_prd_issue(_line)` (`takeReceiptSent`), menolak bila
   gudang, Unit atau barang tidak dikenal.
6. Audit `send`.

### Saat gudang menerima (`ReceiptReceived`)

ERP (file 13) mengirim balasan; Produksi menjalankan `takeReceiptReceived`:

1. Tulis `connect_log_stock_receipt` (nomor penerimaan, tanggal); balasan ganda diabaikan.
2. Status Production Issue → **Diterima**.
3. Untuk tiap bucket transit (baris satu No. Stok dari dua tahap digabung satu): `takeFromBucket`
   mengosongkan bucket (ledger **`Released −`**); nilai yang keluar **harus sama** dengan nilai
   beku saat Kirim, kalau tidak `HandoverRefusal` (*membawa X, bukan Y seperti saat dikirim*) dan
   penerimaan gudang dibatalkan.

## 4. Rumus

```
nilai baris (beku) = round( V × q ÷ Q )  dari bucket pengirim;  V utuh bila q = Q
BSTB ke Finish Goods : mode = carried
BSTB Pengeluaran     : mode = carried | none (pilihan Unit)     — mode none mengirim barang tetap membawa nilai beku;
                       gudang yang membukukannya sebagai tanpa nilai (file 13)
```

## 5. Jurnal

**Tidak ada** di Kirim. WIP tetap mencatat nilai barang selama Dalam Perjalanan. Jurnal
muncul di Stock Receipt (file 13), saat gudang menerima.

## 6. Contoh (cerita)

**`BFG_UP5_081226_00001`** (UP5 → Gudang Finish Goods):

| No. Stok | Qty | Nilai beku | Job | Partai |
| --- | --- | --- | --- | --- |
| `PCK-081226-001` (KTK-95) | 5 pcs | 8.533.167 | — | P_081226_00001 |

Bucket: `PCK-081226-001 · UP5 · Stand By` 5 / 8.533.167 → 0 / 0; `… · UP5 · **Dalam
Perjalanan** (dokumen BFG_…)` 5 / 8.533.167. Status *Dalam Perjalanan*. Tidak ada jurnal.

**Variasi `BPG_UGH_081226_00001`** (BSTB Pengeluaran dari Stand By UGH): SH-B `STK-0001-2`,
300 g, nilai beku 4.033.333, alasan "rusak", **Tanpa nilai**. Pesan ke ERP:
`valueMode = none`; Unit tetap melepas 4.033.333 dari bucketnya saat gudang menerima.

## 7. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `prd_issue` | header (`BFG_`/`BPG_`), `purpose`, `reason`, `value_mode`, unit, gudang, status, `received_at/by` |
| `prd_issue_line` | barang, No. Stok, Job, partai, qty, **`base_cost_amount` beku**, bucket asal dan transit |
| `prd_balance`, `prd_ledger` | `TransferOut/In` saat Kirim; `Released` saat diterima |
| `connect_prd_issue(_line)` | salinan di ERP, menunggu Stock Receipt |
| `connect_log_stock_receipt` | balasan dari ERP |

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Gudang tidak menerima** | barang tetap Dalam Perjalanan di Unit pengirim, nilainya tetap WIP; tidak bisa dipakai proses |
| **Job di BSTB Pengeluaran** | Job berakhir di sini; semua No. Stok Job itu di tahap yang sama ikut utuh |
| **Barang Persiapan dikeluarkan** | hanya lewat BSTB Pengeluaran (Finish Goods hanya dari Stand By) |
| **Nilai 0 (BJL)** | tidak ada jurnal di gudang; stok masuk senilai 0 menurunkan rata-rata |
| **Salah pilih mode nilai** | tidak ada pembatalan; mode beku sejak Kirim |
| **Unit bukan terakhir routing** | BFG ditolak; gunakan Push / BSTB |
| **Balasan ganda** | diabaikan (diterima sekali) |
| **Nilai tidak cocok saat diterima** | `HandoverRefusal`: penerimaan gudang batal seluruhnya |
| **Periode produksi terkunci** | Kirim ditolak |
| **Dua pengguna mengirim bucket yang sama** | yang kedua gagal: bucket sudah kosong |

## 9. Cek cepat

```sql
SELECT i.issue_no, i.purpose, i.value_mode, i.status, l.base_qty, l.base_cost_amount
  FROM prd_issue i JOIN prd_issue_line l ON l.issue_id = i.id
 WHERE i.issue_no = 'BFG_UP5_081226_00001';
-- barang dalam perjalanan keluar produksi
SELECT unit_id, tracking_id, qty_balance, value_balance FROM prd_balance
 WHERE stage = 'InTransit' AND transit_doc_id IS NOT NULL AND qty_balance > 0;
```
