# Alur Produksi 06 — Assign: meneruskan No. Stok yang sama

Proses yang **meneruskan**: barang masuk, **barang yang sama keluar**, hanya nilainya
naik (tarif Unit dan bahan penolong). Satu karyawan per Job. Dipakai di Pre Cleaning
(UPC), Pre Wash, CCP-1, Sortir, Wrapping, dan Unit lain bertanda proses *Assign*.

| Bagian | File / fungsi |
| --- | --- |
| Cek dan Posting | `production-assign.ts` → `check`, `transitionAssign` |
| Pembagian nilai | `production-execution.ts` → `shareAssign`, `sharePassThrough`, `shareModal` |
| Buku | `consumeBucket`, `chargeUnit`, `produceIntoBucket` di `production-ledger.ts` |
| Izin | `PRODUCTION_ASSIGN_VIEW / _CREATE / _EDIT / _POST / _CANCEL` |
| Nomor | `ASG_<unit>_<ddmmyy>_<NNNNN>` |

---

## 1. Konsep

- **Pola Hasil**: Draft → Posting → Diposting; Batalkan hanya Draft, dengan alasan.
- **Beda inti dengan Grading**: Grading *memecah* (satu pool → banyak No. Stok baru);
  Assign *meneruskan* (No. Stok, Job, partai, qty **tidak berubah**; nilai naik).
- **Satu baris = satu No. Job** diambil **utuh** (semua No. Stok-nya), atau satu No. Stok
  tanpa Job sebagian; masing-masing **satu karyawan**, dan **satu Job satu karyawan**.
- Satu dokumen satu partai dan satu Line. Header punya *Catatan Hasil* (catatan lapangan,
  bukan angka).
- Barang diambil dari **proses Assign Unit** (stage `Working`), jadi **Mulai Proses dulu**
  (file 03). **Bahan penolong** diambil dari Persiapan Unit (bucket `auxiliary`).
- Hasil menuju **langkah berikutnya**, atau **QC Check** bila Unit ber-QC, atau
  **Stand By**.

## 2. Aturan

| Aturan | Pesan |
| --- | --- |
| Unit punya proses Assign dan aktif | *…tidak punya proses Assign.* |
| Barang ada di Proses Assign unit ini | *Barang tidak ada di Proses Assign unit ini.* |
| Satu bucket sekali | *…dipilih lebih dari sekali.* |
| Satu partai, satu Line | *Satu dokumen hanya untuk satu partai.* / pesan Line |
| Qty > 0, ≤ saldo, 4 desimal | *Melebihi saldo* |
| Karyawan wajib dan aktif; satu Job satu karyawan | *Pilih karyawan untuk … / Satu No. Job satu karyawan* |
| **Job dikerjakan utuh** | *No. Job … dikerjakan utuh: … qty …* |
| Posting: minimal satu No. Job | *Pilih minimal satu No. Job.* |

---

## 3. Yang terjadi saat Posting (satu transaksi)

`transitionAssign(id, "post")`:

1. Pegang periode, cek ulang, `Draft → Posted` bersyarat.
2. **Tiap baris**: `consumeBucket` mengambil input (nilai dilepas `round(V×q÷Q)`);
   `chargeUnit` menghitung tarif bila Assign proses **pertama** Unit (rework bila barang
   dari Balik QC).
3. **Bahan penolong**: `consumeBucket` dari Persiapan; nilainya dicatat per Job (atau
   dokumen) dan menjadi `moves −`.
4. `shareAssign` memutuskan nilai akhir tiap baris dan bagian bahan penolongnya (§4).
5. **Hasil = No. Stok yang sama**: `produceIntoBucket` menaruhnya di tahap berikut
   dengan **Job dan partai yang sama**, qty sama, nilai baru. Tidak ada No. Stok baru,
   tidak ada silsilah baru.
6. `moves` tiap barang = nilai akhir − nilai input; `postToErp`.

## 4. Rumus

```
modal baris        = nilai input + tarif
tarif baris        = round( qty baris × tarif Unit )    (hanya bila Assign = proses pertama Unit)

sharePassThrough:
  baris non-BJL    nilai akhir = modal sendiri
  baris BJL        nilai akhir = 0, modalnya satu POOL untuk JOB-nya: dibagi ke baris
                   non-BJL Job yang sama menurut qty; Job semuanya BJL → scrap

bahan penolong     bernama Job   → dibagi ke baris non-BJL Job itu menurut qty
                   bukan bagian Job / Job tanpa penerima → seluruh dokumen menurut qty
                   tak ada penerima sama sekali → scrap
nilai akhir        = modal + bagian bahan penolong
```

## 5. Jurnal

`ProductionPosted` deskripsi `ASG_… · Assign <Unit>`: neto per akun WIP; **Cr Biaya
Produksi Dibebankan = Σ tarif**; **Dr Beban Pemusnahan Produksi = scrap**. Satu akun WIP:
`Dr WIP = tarif`, `Cr Biaya Produksi Dibebankan = tarif` (bahan penolong yang pindah ke
barang yang sama-sama WIP tidak menggeser neto).

## 6. Contoh (cerita)

`ASG_UPC_081226_00001`; satu baris: Job `UGH_081226_00002` (STK-0001-1 SH-A, 600 g,
8.066.667), karyawan Eka. Tarif UPC 50.

```
tarif = 600 × 50 = 30.000
nilai akhir = 8.066.667 + 30.000 = 8.096.667       (qty tetap 600, No. Stok tetap)
```

Hasil ke **QC Check** UPC. Jurnal: `Dr WIP 30.000 / Cr Biaya Produksi Dibebankan 30.000`.

**Variasi BJL** (tidak di cerita utama): satu baris BJL 50 g bernilai 0 di Job yang
hanya berisi BJL. Tarif 50 × 50 = 2.500; modal 2.500; tak ada baris non-BJL di Job itu →
**scrap 2.500**. Jurnal: `Dr WIP 0` (nilai akhir 0, input 0) · `Dr Beban Pemusnahan
Produksi 2.500 / Cr Biaya Produksi Dibebankan 2.500`.

## 7. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `prd_assign` | header, status, `rate`, `base_process_amount`, `base_aux_amount`, `base_scrap_amount`, catatan hasil |
| `prd_assign_line` | bucket, Job, karyawan, qty, `base_input_amount`, `base_process_amount`, `base_aux_amount`, `base_cost_amount` (akhir), bucket tujuan |
| `prd_aux_use` | bahan penolong terpakai |
| `prd_balance`, `prd_ledger` | `Consumed −` dan `Produced +` |
| `connect_prd_posting*`, `acc_journal*` | ke ERP |

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Job sebagian** | tidak boleh; semua No. Stok Job ikut |
| **Satu Job dua karyawan** | ditolak |
| **Baris BJL dalam Job bercampur non-BJL** | modalnya jatuh ke baris non-BJL Job itu; nilai total Job tetap |
| **Job semuanya BJL** | tarif menjadi scrap (Beban Pemusnahan), bukan WIP |
| **Assign bukan proses pertama Unit** | tarif 0; hanya bahan penolong yang menambah nilai |
| **Bahan penolong kurang** | `consumeBucket` menolak (saldo bahan penolong tidak cukup) |
| **Qty tidak berubah** | selisih qty tidak mungkin; susut hanya terjadi di Grading / Mixing |
| **Barang Balik QC** | tarif dibebankan lagi, ditandai *rework* |
| **Tanggal posting tanpa Standard Cost berlaku** | ditolak |

## 9. Cek cepat

```sql
SELECT l.line_no, l.base_qty, l.base_input_amount, l.base_process_amount, l.base_aux_amount, l.base_cost_amount
  FROM prd_assign a JOIN prd_assign_line l ON l.assign_id = a.id
 WHERE a.assign_no = 'ASG_UPC_081226_00001';
-- nilai akhir = input + tarif + bahan penolong (non-BJL)
```
