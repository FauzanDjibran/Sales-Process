# Alur Produksi 13 — Stock Receipt: Terima di gudang

Ujung alur. **Gudang** (ERP) membuat Stock Receipt dari satu kiriman Production Issue
yang menunggu, lalu menerimanya. Di sini **stok gudang bertambah**, **nilai kolam
persediaan bertambah**, dan **jurnal Dr Persediaan / Cr WIP** ditulis. Tiap Stock Receipt
punya nomor sendiri; nomor BFG / BPG dari Produksi menjadi *Dokumen Sumber*-nya.

| Bagian | File / fungsi |
| --- | --- |
| Katalog tujuan | `stock-receipt-purposes.ts` (`finish_goods`, `return`, dan dua lain) |
| Salinan kiriman | `stock-receipt.ts` → `takeReceiptSent` (isi `connect_prd_issue`), `pendingSources` |
| Buat dan Terima | `createStockReceipt`, `receiveStockReceipt`, `cancelStockReceipt` |
| Stok masuk | `inventory.ts` → `receiveStock` |
| Balasan | `handover.ts` → `ReceiptReceived`; Produksi: `takeReceiptReceived` (file 12) |
| Izin | `STOCK_RECEIPT_VIEW / _CREATE / _EDIT / _RECEIVE / _CANCEL`; hanya gudang milik pengguna |
| Nomor | `SRC/YYYY/MM/NNNN` |

---

## 1. Konsep

- **Dibuat dengan *Buat*, bukan lahir sendiri.** Gudang memilih **tujuan**, lalu
  **kiriman yang menunggu** (sumber produksi), mengisi Tanggal Terima dan gudang, dan
  menentukan **lokasi dan status stok tiap No. Stok**. Kiriman diambil utuh.
- **Dua tujuan dari produksi**:

| Tujuan | Nama | Nilai masuk |
| --- | --- | --- |
| `finish_goods` | BSTB ke Finish Goods | selalu nilai beku dari Production Issue |
| `return` | BSTB Pengeluaran | **mengikuti pilihan Unit** saat Kirim: terbawa, atau tanpa nilai |

- **Aturan nilai ditentukan tujuannya (`valueRule: source`)**: layar gudang tidak punya
  kolom nilai yang bisa diubah; server menolak nilai kiriman lain.
- **No. Stok sama dengan di produksi**: barang kembali ke stok dengan nomor yang sudah
  ada (salinan register ada di ERP lewat trigger, P346). Barang lain yang memakai nomor
  itu ditolak; kadaluarsa harus sama dengan yang tercatat.
- Siklus: **Draft → Terima → Diterima**. *Batalkan* hanya Draft, dengan alasan (kiriman
  menunggu lagi). **Satu kiriman satu Stock Receipt hidup.**

## 2. Aturan

| Aturan | Pesan |
| --- | --- |
| Tanggal Terima terisi, tidak di masa depan, **tidak sebelum tanggal kiriman** | *Isi Tanggal Terima.* / *tidak boleh di masa depan* / *Tidak sebelum … (…)* |
| Sumber dipilih dan belum diambil Stock Receipt lain | *Pilih sumber yang akan diterima.* / pesan *sudah diambil* |
| Gudang aktif dan **bukan Gudang Transit** | *Gudang … nonaktif.* / pesan Transit |
| **Lokasi** per No. Stok: wajib dan milik gudang bila gudang punya lokasi; kosong bila tidak | *Pilih lokasi.* / *Gudang ini tanpa lokasi.* |
| **Status stok** per No. Stok dalam daftar | *Pilih status stok.* |
| Kadaluarsa valid | *Tanggal kadaluarsa tidak valid.* |
| Terima: akun Persediaan dan WIP Kategori Item terisi; untuk tanpa nilai: akun Beban Pemusnahan Produksi | *Lengkapi Account Kategori Item dulu …* / *Lengkapi Account Mapping dulu: Account Beban Pemusnahan Produksi.* |
| Terima hari yang sama atau sesudahnya | *Tanggal Terima di masa depan: terima pada hari itu atau sesudahnya.* |

## 3. Yang terjadi saat Terima (satu transaksi)

`receiveStockReceipt(id)` (dengan opsi `dryRun` untuk pratinjau jurnal):

1. Pegang periode posting (`holdPostingPeriod`); status `Draft → Received` bersyarat.
2. **Tiap baris dan tiap No. Stok** (`trackings`):
   - nilai `v` = nilai beku kiriman, **kecuali mode *tanpa nilai* → 0**;
   - `receiveStock` memasukkan barang ke **bucket gudang · lokasi · lot · status** dan ke
     **kolam nilai barang**: `Q ← Q + q`, `V ← V + v`. Nomor No. Stok dipakai lagi
     (bukan nomor baru);
   - baris tracking mencatat `tracking_id`.
3. **Jurnal** (satu per dokumen, tanggal Terima), hanya bila nilai kiriman > 0:
   - **mode terbawa**: `Dr Persediaan (Kategori Item, lalu Account Mapping) / Cr WIP (Kategori Item)`;
   - **mode tanpa nilai**: `Dr Beban Pemusnahan Produksi / Cr WIP`.
4. `base_written_off_amount` = nilai yang dihapus (mode tanpa nilai); `journal_id` diisi.
5. Kirim `ReceiptReceived` → Produksi mengosongkan bucket Dalam Perjalanan dan menandai
   Production Issue *Diterima* (file 12). Gagal di sana (nilai beda) membatalkan seluruhnya.
6. Audit `receive`.

## 4. Rumus

```
kolam nilai barang :  Q' = Q + q            V' = V + v
rata-rata baru     :  V' ÷ Q'               (turunan; tak pernah disimpan sebagai pengali)
mode terbawa       :  v = nilai beku        → rata-rata naik atau turun sesuai nilai per qty barang yang masuk
mode tanpa nilai   :  v = 0                 → qty masuk tanpa nilai ⇒ RATA-RATA TURUN;
                                              nilai beku → Beban Pemusnahan (jurnal)
nilai jurnal       :  Σ nilai beku tiap No. Stok baris (bukan v)
```

## 5. Jurnal

| Mode | Debit | Kredit |
| --- | --- | --- |
| terbawa | Persediaan (akun Kategori Item; kosong → Account Mapping) | WIP (akun Kategori Item, tanpa fallback) |
| tanpa nilai | **Beban Pemusnahan Produksi** (Account Mapping) | WIP |

Barang bernilai 0 (mis. BJL) tidak membuat baris jurnal; bila seluruh dokumen nol,
tidak ada jurnal. Jurnal per barang (Dr dan Cr), deskripsi `SRC/… · BSTB ke Finish Goods
<unit> → <gudang>`.

## 6. Contoh (cerita)

Tujuan **BSTB ke Finish Goods**, sumber `BFG_UP5_081226_00001` (`PCK-081226-001`, 5 pcs,
8.533.167). `SRC/2026/12/0001`, Tanggal Terima **09/12/2026**, Gudang Finish Goods
(tanpa lokasi), status Tersedia.

| Langkah | Hasil |
| --- | --- |
| Bucket stok | `Finish Goods · PCK-081226-001 · Tersedia` → **+5** |
| Kolam KTK-95 | `Q: 0 → 5`, `V: 0 → 8.533.167`, rata-rata 8.533.167 ÷ 5 = **1.706.633,4** |
| Jurnal | **Dr Persediaan Barang Jadi 8.533.167 / Cr Persediaan Barang Dalam Proses 8.533.167** |
| Produksi | bucket Dalam Perjalanan `PCK-081226-001` dikosongkan (`Released −5 / −8.533.167`); Production Issue → *Diterima* |

**Variasi BSTB Pengeluaran *Tanpa nilai*** (`BPG_UGH_081226_00001`, SH-B 300 g,
4.033.333): stok masuk **+300 dengan nilai 0**; kolam SH-B menambah Q tanpa menambah V
(rata-rata turun); jurnal **Dr Beban Pemusnahan Produksi 4.033.333 / Cr WIP 4.033.333**;
`base_written_off_amount = 4.033.333`.

## 7. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `log_stock_receipt` | header `SRC/…`, tujuan, status, `connect_prd_issue_id`, `base_cost_amount`, `base_written_off_amount`, `journal_id` |
| `log_stock_receipt_line` | barang, qty, nilai |
| `log_stock_receipt_tracking` | No. Stok, lokasi, status, qty, nilai, `connect_prd_issue_line_id`, `tracking_id` |
| `log_stock_ledger`, `log_stock_balance` | `+qty` di bucket gudang |
| `log_stock_valuation_ledger`, `log_stock_valuation_balance` | `+qty`, `+v` di kolam barang |
| `acc_journal(_line)` | jurnal Dr / Cr |
| `connect_log_stock_receipt` (sisi Produksi) | balasan; `prd_issue` → Received |

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Kiriman diambil Draft lain** | tidak muncul; satu kiriman satu Stock Receipt hidup (indeks unik parsial) |
| **Batalkan Draft** | kiriman menunggu lagi; produksi tetap Dalam Perjalanan |
| **Gudang punya lokasi** | wajib memilih lokasi tiap No. Stok; satu No. Stok satu lokasi |
| **Status stok bukan Tersedia** | boleh (mis. Karantina); stok masuk tetapi tidak tersedia bagi Delivery Note |
| **Akun WIP / Persediaan belum diisi** | Terima ditolak sebelum menulis apa pun |
| **Selisih nilai dengan Produksi** | `HandoverRefusal`; Terima batal seluruhnya |
| **Tanggal Terima beda hari dengan Kirim** | WIP tetap saat Dalam Perjalanan; jurnal bertanggal Terima; barang di jalan melewati akhir bulan tetap di WIP bulan itu |
| **Periode ERP terkunci** | ditolak |
| **No. Stok bentrok barang lain** | ditolak (*dipakai barang lain*) |
| **Gudang Transit** | tidak boleh menjadi tujuan |
| **Nilai 0** | stok masuk tanpa jurnal; rata-rata kolam turun |
| **Tidak ada pembatalan sesudah Terima** | koreksi lewat Stock Adjustment (kuantitas) atau Stock Revaluation (nilai) |

## 9. Cek cepat

```sql
SELECT r.receipt_no, r.status, r.base_cost_amount, r.base_written_off_amount, r.journal_id
  FROM log_stock_receipt r WHERE r.receipt_no LIKE 'SRC/2026/12/%';
SELECT j.journal_no, jl.account_id, jl.debit_amount, jl.kredit_amount
  FROM acc_journal j JOIN acc_journal_line jl ON jl.journal_id = j.id
 WHERE j.id = (SELECT journal_id FROM log_stock_receipt WHERE receipt_no = 'SRC/2026/12/0001');
```
