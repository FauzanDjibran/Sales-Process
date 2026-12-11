# Alur Produksi 07 — Mixing: menyatukan menjadi jenis baru

Proses pertama Moulding (UML). Beberapa barang **satu partai** dituang menjadi satu
tumpukan lalu dipilah menjadi jenis baru. **Input dan output tidak dipasangkan satu
lawan satu**: seluruh dokumen adalah **satu pool**. Hasilnya menunggu di proses
berikutnya, **Job Order** (file 08).

| Bagian | File / fungsi |
| --- | --- |
| Cek dan Posting | `production-mixing.ts` → `check`, `transitionMixing` |
| Pembagian nilai | `production-execution.ts` → `shareModal`, `shareByWeight`, `shareQty` |
| Buku | `consumeBucket`, `chargeUnit`, `registerDerivedStock`, `produceIntoBucket`, `linkTracking` |
| Izin | `PRODUCTION_MIXING_VIEW / _CREATE / _EDIT / _POST / _CANCEL` |
| Nomor | `MIX_<unit>_<ddmmyy>_<NNNNN>` |

---

## 1. Konsep

- **Pola Hasil**: Draft → Posting → Diposting; Batalkan hanya Draft.
- **Input**: No. Job utuh atau No. Stok tanpa Job (sebagian), dari **proses Mixing**
  Unit (stage `Working`; Mulai Proses dulu). **Satu dokumen satu partai.**
- **Output**: baris item + qty (bisa banyak jenis). **Tidak ber-No. Job**; langsung
  menunggu di proses berikutnya (Job Order).
- **Satu pool**: modal seluruh dokumen dibagi ke output non-BJL menurut qty.
- **Tarif Unit dibebankan di sini** bila Mixing proses pertama Unit (di Moulding: ya).
- Karyawan (boleh banyak) dan bahan penolong adalah tab di dokumen.

## 2. Aturan

| Aturan | Pesan |
| --- | --- |
| Unit punya proses Mixing | *…tidak punya proses Mixing.* |
| Job ada di proses Mixing unit ini; belum di Draft lain | *…tidak ada di proses Mixing unit ini.* / *…sudah ada di Draft …* |
| No. Stok ber-Job diambil lewat Jobnya (utuh) | *…ada di No. Job …: Mixing mengambil Job itu utuh.* |
| Qty ≤ saldo, 4 desimal | *Melebihi saldo* |
| Satu partai | *Satu dokumen hanya untuk satu partai.* |
| Output = Barang aktif Kelola Stok, qty > 0 | *… bukan Barang aktif dengan Kelola Stok* |
| **Posting:** output ≥ 1 | *Isi minimal satu output.* |
| **Posting:** Σ output ≤ Σ input | *Output X melebihi input Y.* |

---

## 3. Yang terjadi saat Posting (satu transaksi)

`transitionMixing(id, "post")`:

1. Pegang periode, cek ketat, `Draft → Posted` bersyarat.
2. **Tiap input**: `consumeBucket`; `chargeUnit` (tarif `qty × rate`, karena Mixing proses
   pertama; rework bila Balik QC); `moves −nilai`.
3. **Bahan penolong**: dikonsumsi dari Persiapan Unit; `moves −`.
4. **Satu pool**: `total = Σ nilai input + Σ tarif + nilai bahan penolong`; `shareModal`
   membagi ke output non-BJL menurut qty (semua BJL → scrap).
5. **Induk No. Stok**: input dengan **qty terbesar** (yang pertama bila seri). Tiap
   output = `registerDerivedStock(induk)` → `<induk>-<n>`; `inheritStamp` (satu Line).
6. Output ditaruh di **langkah berikutnya** (stage `Working` di Job Order) tanpa Job,
   partai dokumen.
7. **Silsilah**: tiap output ditautkan ke **setiap input**; qty tautan dibagi menurut
   qty input (`shareQty`), nilai menurut `shareByWeight` terhadap qty input.
8. `postToErp`, simpan ringkasan header.

## 4. Rumus

```
tarif          = round( Σ qty input × tarif Unit )                      (proses pertama Unit)
total pool     = Σ nilai input + tarif + bahan penolong
nilai output i = floor( total × qty_i ÷ Σ qty non-BJL ), sisa rupiah ke sisa pecahan terbesar
output BJL     = 0       tanpa non-BJL → scrap
tautan (input k → output i):  qty = shareQty(qty_i, qty input)    nilai = shareByWeight(nilai_i, qty input)
```

## 5. Jurnal

`ProductionPosted` `MIX_… · Mixing <Unit>`: `moves` neto per akun WIP + tarif ke
**Cr Biaya Produksi Dibebankan** + scrap ke **Dr Beban Pemusnahan Produksi**. Satu akun
WIP: `Dr WIP = tarif`, `Cr Biaya Produksi Dibebankan = tarif`.

## 6. Contoh (cerita)

`MIX_UML_081226_00001`; tarif UML **150**.

| Input (Job) | No. Stok | Qty | Nilai (Rp) |
| --- | --- | --- | --- |
| UPY_081226_00001 | STK-0001-1-1 (MK) | 400 | 5.981.576 |
| UPY_081226_00002 | STK-0001-1-2 (SG) | 150 | 2.243.091 |
| tarif | 550 × 150 | 550 | 82.500 |
| **total pool** | | | **8.307.167** |

Output satu baris: **MIX-1 540 g** (susut 10 g) → seluruh **8.307.167**. Induk = input
terbesar (STK-0001-1-1) sehingga No. Stok hasil **`STK-0001-1-1-1`**, tanpa Job, di
proses Job Order.

Silsilah (qty 540 dibagi 400 : 150): dari STK-0001-1-1 **392,727273** g, nilai
**6.041.576**; dari STK-0001-1-2 **147,272727** g, nilai **2.265.591**.

Jurnal: `Dr WIP 82.500 / Cr Biaya Produksi Dibebankan 82.500`.

## 7. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `prd_mixing` | header, status, `base_input_amount`, `base_process_amount`, `base_aux_amount`, `base_scrap_amount` |
| `prd_mixing_input` | bucket, Job, qty, nilai, tarif |
| `prd_mixing_output` | item, qty, `is_bjl`, No. Stok, nilai, bucket tujuan |
| `prd_mixing_employee`, `prd_aux_use` | karyawan, bahan penolong |
| `prd_tracking`, `prd_tracking_info`, `prd_tracking_link` | No. Stok baru, cap, silsilah |
| `prd_balance`, `prd_ledger`, `connect_prd_posting*`, `acc_journal*` | seperti Grading |

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Dua partai dalam satu Mixing** | ditolak |
| **Output total melebihi input** | Draft boleh, Posting ditolak |
| **Susut** | nilai terbagi ke qty yang tersisa (nilai per qty naik) |
| **Semua output BJL** | seluruh modal scrap |
| **Output tanpa Job** | normal: No. Job baru lahir di Job Order, bukan di Mixing |
| **Dua input sama qty terbesar** | induk = input yang paling awal di dokumen |
| **Mixing bukan proses pertama Unit** | tarif 0; hanya bahan penolong menambah nilai |
| **Dibatalkan** | hanya Draft; setelah posting koreksi lewat Balik QC pada hasil akhir Unit |

## 9. Cek cepat

```sql
SELECT o.tracking_no, o.base_qty, o.base_cost_amount
  FROM prd_mixing m JOIN prd_mixing_output o ON o.mixing_id = m.id
 WHERE m.mixing_no = 'MIX_UML_081226_00001';
SELECT from_tracking_id, to_tracking_id, base_qty, base_cost_amount
  FROM prd_tracking_link WHERE source_no = 'MIX_UML_081226_00001';
```
