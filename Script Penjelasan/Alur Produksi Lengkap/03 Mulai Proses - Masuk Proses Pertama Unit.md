# Alur Produksi 03 — Mulai Proses: masuk proses pertama Unit

Jembatan antara **Persiapan** dan **proses**. Barang yang sudah diterima (atau didorong
dari Unit sebelumnya) menunggu di Persiapan; **Mulai Proses** memasukkannya ke proses
pertama Unit. Sesudah itu barang dikerjakan oleh dokumen proses (file 04–08, 11).

| Bagian | File / fungsi |
| --- | --- |
| Dokumen | `production-transfer.ts` → `startProcessDoc`, `startOptions` |
| Buku | `production-ledger.ts` → `startProcess`, `issueJob` |
| Tabel | `prd_transfer` (`kind = Start`), `prd_transfer_line` |
| Izin | `PRODUCTION_TRANSFER_CREATE`; hanya Unit milik pengguna |
| Nomor | `MPS_<unit>_<ddmmyy>_<NNNNN>` |

---

## 1. Konsep

Satu Unit punya **daftar proses berurutan** (`ref_unit_step`: Grading, Assign, Cabut,
Mixing, Job Order, Packing), dan opsi **QC**. Persiapan **tidak menyebut proses**: ia
hanya "sudah ada di Unit". Barang baru berada *di proses* (stage `Working` dengan
`unit_step_id`) setelah Mulai Proses.

- **Selalu masuk proses pertama Unit**, tidak boleh memilih proses lain.
- **Tidak ada biaya dan tidak ada jurnal di sini.** Tarif Unit baru dibebankan oleh
  dokumen proses pertama saat ia diposting (file 04–08, 11).
- Dokumen dibuat **dan diposting dalam satu langkah**, tidak ada Draft, tidak ada
  pembatalan. Satu-satunya jalan kembali ke Persiapan adalah **Balik QC** (file 09).

---

## 2. Aturan

| Aturan | Pesan |
| --- | --- |
| Unit aktif dan **sudah punya proses** | *Unit … belum punya proses.* |
| Tanggal terisi | *Isi tanggal.* |
| Barang harus di **Persiapan unit ini**, bukan bahan penolong, qty > 0 | *Barang ini tidak lagi di Persiapan unit ini.* |
| Satu bucket sekali | *…dipilih lebih dari sekali.* |
| **No. Job diambil utuh**: semua No. Stok Job itu di Persiapan ikut | *No. Job … masuk proses utuh: … belum ikut.* |
| **No. Stok tanpa Job** boleh sebagian; qty ≤ saldo, paling banyak 4 desimal | *Melebihi saldo* / *4 angka desimal* |

Partai dokumen = partai barangnya bila semua sama.

---

## 3. Yang terjadi (satu transaksi)

`startProcessDoc`:

1. Pegang periode produksi; cek ulang aturan di dalam transaksi.
2. Buat `prd_transfer` jenis **Start**, `status = Received`, Unit asal = tujuan.
3. Untuk tiap baris:
   - bila barang **tanpa Job**: `issueJob` memberi **No. Job baru** (satu ambilan satu
     Job) dan baris ditandai `is_new_job`;
   - `startProcess`: ambil `q` dari bucket Persiapan dan taruh di bucket **Working** di
     proses pertama (partai, Job, tanda QC ikut), ledger `Consumed` lalu `Produced`
     pada nilai yang dilepas.
4. Audit `create`.

Tanda QC (`qc_check_id`) ikut ke proses: barang hasil **Balik QC** yang dimulai lagi
tetap tahu ia barang kerja ulang, sehingga dokumen prosesnya menandai biaya Unit sebagai
*rework* (file 09).

---

## 4. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `prd_transfer` | header `MPS_…`, `kind = Start` |
| `prd_transfer_line` | bucket asal, No. Stok, Job, `is_new_job`, qty, `base_cost_amount`, bucket tujuan |
| `prd_job` | hanya untuk barang tanpa Job |
| `prd_balance` | bucket Persiapan turun, bucket Proses naik |
| `prd_ledger` | dua baris per bucket: `Consumed −` dan `Produced +`, nilai sama |

## 5. Rumus

```
nilai dilepas = round( V × q ÷ Q )      V utuh bila q = Q
bucket Proses menerima persis nilai itu
```

Σ nilai Unit tidak berubah; hanya tahapnya.

## 6. Jurnal

**Tidak ada.** Hanya memindahkan barang di dalam WIP Unit.

## 7. Contoh (cerita)

`MPS_UGH_081226_00001`: Job `UGH_081226_00001` (SM, 1.000 g, 12.000.000), seluruhnya.

| Bucket | Sebelum | Sesudah |
| --- | --- | --- |
| STK-0001 · UGH · Persiapan · Job …00001 | 1.000 / 12.000.000 | 0 / 0 |
| STK-0001 · UGH · **Working (Grading)** · Job …00001 | 0 / 0 | **1.000 / 12.000.000** |

`MPS_UPC_…`, `MPS_UPY_…`, `MPS_UCL_…`, `MPS_UML_…`, `MPS_UP5_…` bekerja sama di Unit
masing-masing; yang beda hanya proses pertama tujuan (Assign, Grading, Cabut, Mixing,
Packing).

---

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Job sebagian** | tidak bisa; semua No. Stok Job ikut atau ditolak |
| **No. Stok tanpa Job diambil sebagian** | tiap ambilan mendapat Job baru; sisanya tetap di Persiapan |
| **Unit dengan beberapa proses** | hanya proses pertama yang menerima; proses berikutnya diterima otomatis lewat hasil proses sebelumnya |
| **Barang masih Persiapan padahal dokumen proses meminta** | dokumen proses menolak (*tidak ada di Proses …*); lakukan Mulai Proses dulu |
| **Bahan penolong** | tidak bisa Mulai Proses; ia dipakai langsung oleh dokumen proses dari Persiapan |
| **Salah Mulai** | tidak ada Batal Mulai (dihapus P367); gunakan jalur QC Balik atau selesaikan prosesnya |
| **Cabut** | Mulai Proses hanya memasukkan barang; *Mulai Cabut* (file 05) mencatat siapa yang bekerja |

## 9. Cek cepat

```sql
SELECT l.line_no, t.tracking_no, l.base_qty, l.base_cost_amount, l.is_new_job
  FROM prd_transfer h JOIN prd_transfer_line l ON l.transfer_id = h.id
  JOIN prd_tracking t ON t.id = l.tracking_id
 WHERE h.transfer_no = 'MPS_UGH_081226_00001';
```
