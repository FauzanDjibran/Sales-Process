# Alur Produksi 11 — Packing: barang jadi dari inputnya

Proses terakhir di Unit pengemas (UP5 Packing 95). Setiap baris adalah **satu barang
jadi** yang dibuat dari input yang dipilih; sistem **menelusuri input mana menjadi
barang jadi mana**. **Tidak ada BoM, kotak per keping, CAIQ atau rekomendasi**; hanya
barang jadi, qty yang diketik, dan inputnya.

| Bagian | File / fungsi |
| --- | --- |
| Cek dan Posting | `production-packing.ts` → `check`, `transitionPacking` |
| Pembagian nilai | `shareModal`, `shareByWeight`, `shareQty` |
| Buku | `consumeBucket`, `chargeUnit`, `registerAssembledStock`, `inheritStamp`, `produceIntoBucket`, `linkTracking` |
| Izin | `PRODUCTION_PACKING_VIEW / _CREATE / _EDIT / _POST / _CANCEL` |
| Nomor dokumen | `PCK_<unit>_<ddmmyy>_<NNNNN>`; No. Stok barang jadi `PCK-<ddmmyy>-<nnn>` |

---

## 1. Konsep

- **Pola Hasil**: Draft → Posting → Diposting; Batalkan hanya Draft.
- **Satu baris = satu barang jadi = satu pool**: nilai inputnya + tarif Unit + bagian bahan
  penolong dokumen. **Qty barang jadi diketik bebas** dalam satuan barang itu
  (mis. 5 pcs dari 540 g); sistem **tidak membandingkannya dengan qty input** (satu qty per
  barang, P377).
- **Input baris**: satu No. Job **utuh** atau No. Stok tanpa Job **sebagian**, dari **proses
  Packing** Unit (Mulai Proses dulu). **Partai boleh bercampur** dalam satu dokumen;
  partai barang jadi = partai inputnya bila semuanya sama, selain itu kosong. **Satu Line.**
- **Bahan penolong** (kotak, stiker) milik **seluruh dokumen**; nilainya dibagi ke baris
  menurut qty input baris.
- **Tarif Unit** dibebankan di sini bila Packing proses pertama Unit (UP5: satu-satunya).
- Barang jadi menjadi **No. Stok baru** di **Stand By tanpa No. Job** (Push berikutnya atau
  BSTB ke Finish Goods memberinya Job bila perlu).

## 2. Aturan

| Aturan | Pesan |
| --- | --- |
| Unit punya proses Packing | *…tidak punya proses Packing.* |
| Minimal satu barang jadi | *Isi minimal satu barang jadi.* |
| Barang jadi = Barang aktif Kelola Stok; qty > 0, 4 desimal | *… bukan Barang aktif dengan Kelola Stok* |
| Posting: tiap baris punya input | *Pilih input barang jadi ini.* |
| Job ada di proses Packing unit ini; belum di Draft lain | *…tidak ada di proses Packing unit ini.* |
| No. Stok ber-Job diambil lewat Jobnya | *…ada di No. Job …: Packing mengambil Job itu utuh.* |
| Qty input kumulatif ≤ saldo | *Melebihi saldo* |
| Satu Line | pesan `ONE_LINE` |

## 3. Yang terjadi saat Posting (satu transaksi)

`transitionPacking(id, "post")`:

1. Pegang periode, cek ketat, `Draft → Posted` bersyarat.
2. **Tiap input** (semua baris): `consumeBucket`; `chargeUnit` (tarif `qty input × rate`);
   `moves −nilai`.
3. **Bahan penolong**: dikonsumsi dari Persiapan Unit; `moves −`; ditulis ke `prd_aux_use`.
4. Hitung per baris `lineQty = Σ qty input`; bagian bahan penolong = `shareByWeight(total
   bahan penolong, lineQty semua baris)`.
5. Per baris: `shareModal(Σ nilai input + Σ tarif + bagian bahan penolong, [barang jadi])`
   → nilai barang jadi (atau scrap bila item BJL).
6. `registerAssembledStock` → **No. Stok `PCK-<ddmmyy>-<nnn>`** (urut per hari);
   `inheritStamp` dari input; `produceIntoBucket`: Stand By (atau QC bila Unit ber-QC),
   **tanpa Job**, partai seperti §1, qty = qty barang jadi, nilai = hasil bagi.
7. **Silsilah hanya ke input barisnya sendiri**, dibagi menurut qty input (`shareQty` dan
   `shareByWeight`).
8. `postToErp`; ringkasan header.

## 4. Rumus

```
tarif baris      = round( Σ qty input baris × tarif Unit )        (Packing proses pertama Unit)
bagian aux baris = shareByWeight( total bahan penolong, qty input tiap baris )
nilai barang jadi = Σ nilai input + tarif + bagian aux           (item BJL → 0 dan scrap)
tautan input k   = shareByWeight(nilai, qty input) ; shareQty(qty barang jadi, qty input)
```

## 5. Jurnal

`ProductionPosted` `PCK_… · Packing <Unit>`: `moves` (− input, − bahan penolong, +
barang jadi), tarif ke **Cr Biaya Produksi Dibebankan**, scrap ke **Dr Beban Pemusnahan
Produksi**. Satu akun WIP: `Dr WIP = tarif / Cr Biaya Produksi Dibebankan = tarif` (nilai
bahan penolong yang ikut ke barang jadi tidak menggeser neto).

## 6. Contoh (cerita)

`PCK_UP5_081226_00001`; satu baris: barang jadi **KTK-95, qty 5 pcs**; input Job
`UML_081226_00001` (`STK-0001-1-1-1-1`, 540 g, 8.307.167); bahan penolong **BOX 5 pcs**
(10.000). Tarif UP5 400.

| | Perhitungan | Rp |
| --- | --- | --- |
| nilai input | | 8.307.167 |
| tarif | 540 × 400 | 216.000 |
| bahan penolong | BOX 5 pcs | 10.000 |
| **nilai barang jadi** | | **8.533.167** |

- Hasil **`PCK-081226-001`**, qty **5**, Stand By UP5, tanpa Job, partai `P_081226_00001`.
- Nilai per pcs 8.533.167 ÷ 5 = **1.706.633,4**.
- `moves`: −8.307.167 (CTK-1), −10.000 (BOX), +8.533.167 (KTK-95) → neto **+216.000**.
- Jurnal: **Dr WIP 216.000 / Cr Biaya Produksi Dibebankan 216.000**.
- Silsilah: `STK-0001-1-1-1-1` → `PCK-081226-001`, qty 5, nilai 8.533.167.

## 7. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `prd_packing` | header, status, `base_input_amount`, `base_process_amount`, `base_aux_amount`, `base_scrap_amount` |
| `prd_packing_line` | barang jadi, qty, `is_bjl`, partai, No. Stok, nilai, bucket tujuan |
| `prd_packing_input` | input per baris: Job, bucket, qty, nilai, tarif |
| `prd_aux_use` | bahan penolong terpakai |
| `prd_tracking`, `prd_tracking_info`, `prd_tracking_link` | No. Stok baru, cap, silsilah |
| `prd_balance`, `prd_ledger`, `connect_prd_posting*`, `acc_journal*` | seperti proses Hasil lain |

## 8. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Qty barang jadi tidak sebanding input** | diterima; sistem tidak menegakkan konversi satuan (5 pcs dari 540 g) |
| **Input dari dua partai** | boleh; barang jadi tanpa partai |
| **Dua baris, satu bahan penolong** | dibagi menurut qty input kedua baris |
| **Barang jadi BJL** | nilai 0, seluruh modal scrap |
| **Bahan penolong tidak cukup di Persiapan UP5** | Posting ditolak (saldo kurang) |
| **Input dipakai dua baris** | `Melebihi saldo` pada penjumlahan; satu bucket tidak dibagi dua baris tanpa qty |
| **Unit Packing ber-QC** | barang jadi masuk QC Check dulu |
| **Tidak ada Job di barang jadi** | normal; BSTB / Push berikutnya memberi Job (Push ke Packing tidak) |
| **Barang jadi belum punya master** | tidak bisa dipilih (harus Barang aktif Kelola Stok) |
| **Koreksi setelah posting** | tidak ada Batal; barang keluar lewat BSTB Pengeluaran (file 12) |

## 9. Cek cepat

```sql
SELECT l.line_no, l.tracking_no, l.base_qty, l.base_cost_amount
  FROM prd_packing p JOIN prd_packing_line l ON l.packing_id = p.id
 WHERE p.packing_no = 'PCK_UP5_081226_00001';
SELECT p.base_input_amount + p.base_process_amount + p.base_aux_amount - p.base_scrap_amount AS modal,
       (SELECT SUM(base_cost_amount) FROM prd_packing_line WHERE packing_id = p.id) AS nilai_barang_jadi
  FROM prd_packing p WHERE p.packing_no = 'PCK_UP5_081226_00001';
```
