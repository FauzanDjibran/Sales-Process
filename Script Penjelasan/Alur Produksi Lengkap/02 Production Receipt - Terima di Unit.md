# Alur Produksi 02 — Production Receipt: Terima di Unit

Pintu masuk barang ke **aplikasi Produksi**. Unit membuat Production Receipt dari satu
kiriman Stock Issue yang menunggu, lalu menekan **Terima**. Di sini lahir No. Stok
Produksi, **cap Line dan routing**, dan **No. Job pertama**; barang mendarat di
**Persiapan** Unit pada nilai yang dibekukan gudang. Tidak ada jurnal: nilainya sudah
menjadi WIP saat Stock Issue dikirim (file 01).

| Bagian | File / fungsi |
| --- | --- |
| Kiriman menunggu | `production-receipt.ts` → `takeIssueSent`, `waitingShipments` |
| Buat dan Terima | `createProductionReceipt`, `receiveProductionReceipt`, `cancelProductionReceipt` |
| Buku | `production-ledger.ts` → `registerReceivedStock`, `stampReceived`, `issueJob`, `enterProduction` |
| Balasan ke ERP | `handover.ts` → `IssueReceived`; `stock-issue.ts` → `takeIssueReceived` |
| Izin | `PRODUCTION_RECEIPT_VIEW`, `PRODUCTION_RECEIPT_RECEIVE`; hanya Unit milik pengguna |

---

## 1. Konsep

- **Dokumen dibuat dengan *Buat*, tidak lahir sendiri.** Kiriman dari ERP hanya menunggu
  di `connect_log_stock_issue`; Unit memilih satu kiriman, mengisi **Tanggal Terima**, lalu
  *Simpan & Terima* atau Simpan Draft.
- **Satu kiriman, satu Production Receipt hidup** (kiriman diambil utuh). Draft boleh
  dibatalkan dengan alasan; kiriman lalu menunggu lagi.
- **Produksi tidak menghitung nilai.** Nilai tiap No. Stok = nilai beku dari Stock Issue.
- Siklus: **Draft → Terima → Diterima** (atau Dibatalkan). Nomor
  `PRC_<unit>_<ddmmyy>_<NNNNN>`.

---

## 2. Aturan Buat

| Aturan | Pesan |
| --- | --- |
| Kiriman dipilih dan belum punya Production Receipt hidup | *Pilih kiriman yang menunggu* / *sudah dibuatkan Production Receipt* |
| Tanggal terima terisi | *Isi tanggal terima* |
| Tidak sebelum tanggal kirim | *Tanggal terima tidak boleh sebelum tanggal kirim* |
| Tidak di masa depan | *…tidak boleh di masa depan* |

---

## 3. Yang terjadi saat Terima (satu transaksi)

`receiveProductionReceipt(id)`:

1. Pegang periode produksi (`holdProductionPeriod`); status `Draft → Received` bersyarat.
2. Untuk **setiap baris kiriman**, berurutan:
   1. `registerReceivedStock`: cari No. Stok di `prd_tracking`; **kalau belum ada**
      dibuat (nomor, barang, kadaluarsa, tanggal, sumber = nomor receipt). Nomor yang
      sudah dikenal dipakai lagi bila barangnya sama; barang lain → ditolak
      (*sudah dipakai barang lain di Produksi*).
   2. **Cap (hanya *Bahan ke Produksi*)** `stampReceived`: mengunci pada No. Stok
      **Line dari Stock Issue** dan **routing aktif Line itu hari ini**
      (`prd_tracking_info`). Kiriman tanpa Line ditolak. No. Stok yang **masih dipegang
      produksi untuk Line lain** ditolak (*barang antar Line tidak boleh dicampur*);
      yang sudah keluar dari produksi dicap ulang.
   3. **No. Job** (hanya *Bahan ke Produksi*) `issueJob`: **satu ambilan satu No. Job**
      di Unit penerima, format `<unit>_<ddmmyy>_<NNNNN>`, urut harian; `prd_job.tracking_id`
      = No. Stok yang diambil (dipakai menamai hasil grading, file 04). Bahan penolong
      **tidak** mendapat No. Job.
   4. `enterProduction`: bucket **Persiapan** Unit (`auxiliary` untuk bahan penolong),
      ledger `Issued` `+qty`, `+nilai beku`, nomor `MP/…`.
   5. Baris `prd_receipt_line` mencatat baris kiriman, No. Stok, Job, bucket.
3. Kirim balasan **`IssueReceived`**: ERP menulis `connect_prd_receipt` dan mengubah
   Stock Issue menjadi **Diterima** (`received_at`, `received_by`). Balasan yang sama
   dua kali tidak mengubah apa pun.
4. Audit `receive`.

Satu baris yang ditolak (cap Line bentrok, barang lain memakai nomor itu, periode
tertutup) **membatalkan seluruh Terima**; tidak ada setengah terima.

---

## 4. Tabel yang ditulis

| Tabel | Saat | Isi |
| --- | --- | --- |
| `prd_receipt` | Buat / Terima | `receipt_no`, kiriman, Unit, tanggal, status `Draft / Received / Cancelled`, `status_reason` |
| `prd_receipt_line` | Terima | satu per baris kiriman: No. Stok, Job, bucket |
| `prd_tracking` | Terima | register No. Stok Produksi (salinan ke ERP oleh trigger bila dibuat di sini) |
| `prd_tracking_info` | Terima | cap: `line_id`, `routing_id` |
| `prd_job` | Terima | No. Job baru |
| `prd_balance` | Terima | bucket Persiapan bertambah |
| `prd_ledger` | Terima | `Issued` `+qty` `+nilai` |
| `connect_prd_receipt` | Terima | balasan di sisi ERP |
| `log_stock_issue` | Terima | status `Received` |

---

## 5. Rumus

Tidak ada perhitungan baru: `nilai bucket = nilai beku baris kiriman`, `qty = qty kiriman`.
Aturan selalu: **qty bucket ≥ 0, nilai ≥ 0, bucket kosong tidak boleh bernilai**.

## 6. Jurnal

**Tidak ada.** WIP sudah didebit di Stock Issue; Terima hanya memindahkan barang
dari "di jalan" ke saldo Unit. Cek keselarasannya: WIP di GL harus sama dengan Σ nilai
`prd_balance` ditambah nilai Stock Issue yang masih `InTransit`.

## 7. Contoh (cerita)

`PRC_UGH_081226_00001` dari `BSTB_UGH_081226_00001`:

| Langkah | Hasil |
| --- | --- |
| No. Stok | `STK-0001` didaftarkan di `prd_tracking` (barang SM) |
| Cap | Line contoh, routing aktifnya hari itu |
| No. Job | **UGH_081226_00001**, `tracking_id = STK-0001` |
| Bucket | `STK-0001 · UGH · Persiapan · Job UGH_081226_00001` — qty **1.000**, nilai **12.000.000** |
| Ledger | `Issued +1.000 / +12.000.000`, saldo 1.000 / 12.000.000 |
| ERP | Stock Issue `BSTB_UGH_081226_00001` → **Diterima** |

`PRC_UP5_081226_00001` (bahan penolong BOX 5 pcs, nilai 10.000): bucket
`auxiliary`, Persiapan UP5, **tanpa Job, tanpa cap**.

---

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Kiriman sudah punya receipt hidup** | tidak muncul lagi; satu kiriman satu receipt |
| **Batalkan Draft** | alasan wajib; kiriman menunggu lagi; Stock Issue tetap `InTransit` |
| **Kiriman tidak pernah diterima** | barang tetap `InTransit`; nilainya tetap WIP di GL tetapi tidak ada di bucket mana pun — selisih ini yang dilihat `db:reconcile` |
| **Tanggal Terima beda hari dengan Kirim** | boleh (tidak sebelum kirim, tidak di masa depan); ledger produksi bertanggal Terima |
| **No. Stok sama datang dua kali** | dipakai lagi bila barang sama; cap hanya ditulis sekali kalau masih dipegang untuk Line yang sama |
| **Line lain** | No. Stok yang masih ada di produksi untuk Line A ditolak masuk untuk Line B |
| **Routing diganti sesudah Kirim** | yang dikunci routing aktif **hari Terima**, bukan hari Kirim |
| **Unit bukan milik pengguna** | ditolak (hak Unit) |
| **Bahan penolong** | tidak dicap dan tidak ber-Job; hanya bucket `auxiliary` yang dipakai proses sebagai bahan penolong |

## 9. Cek cepat

```sql
-- barang yang masih menunggu diterima Unit
SELECT i.issue_no, i.status FROM log_stock_issue i WHERE i.status = 'InTransit';
-- isi Persiapan sebuah Unit
SELECT t.tracking_no, b.qty_balance, b.value_balance, j.job_no
  FROM prd_balance b JOIN prd_tracking t ON t.id = b.tracking_id
  LEFT JOIN prd_job j ON j.id = b.job_id
 WHERE b.stage = 'Preparation' AND b.qty_balance > 0;
```
