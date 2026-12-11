# Produksi 14 — Jurnal No. Grading, Assign dan Cleaning (Cabut)

Menjelaskan **jurnal apa yang ditulis** saat No. Grading dan Assign diposting dan Cleaning (Cabut) diselesaikan, dari
mana angkanya, dan cara mengeceknya. Aturan nilai yang dipakai di sini adalah yang
berlaku sekarang (P370, P377): satu kuantitas per barang, tanpa gram terpisah, dan
tarif Unit dibebankan **sekali di proses pertama Unit**.

Layar Produksi tidak menampilkan jurnal (P275). Jurnalnya ditulis ERP dan dibaca di
ERP › Accounting › Journal.

## Kode acuan

| Bagian | File / fungsi |
| --- | --- |
| Pembagian nilai | `production-execution.ts` → `shareModal`, `sharePassThrough`, `shareAssign`, `shareByWeight` |
| No. Grading | `production-grading.ts` → `transitionGrading` (Posting) |
| Assign | `production-assign.ts` → `transitionAssign` (Posting) |
| Tarif Unit | `production-ledger.ts` → `chargeUnit` |
| Cleaning (Cabut) | `production-work.ts` → `closeWork`; tabel `prd_cleaning(_line)` (P372) |
| Jurnal | `production-posting.ts` → `takeProductionPosted`, `journalLines` |

---

## 1. Dari mana jurnal datang

Dokumen produksi **tidak menulis jurnal sendiri**. Saat Posting ia mengirim satu
pesan `ProductionPosted` ke ERP (lewat `postToErp`) berisi tiga hal:

| Isi pesan | Arti | Disimpan di |
| --- | --- | --- |
| `moves` | per barang: nilai WIP yang **bertambah (+)** atau **berkurang (−)** | `connect_prd_posting_move.base_cost_amount` |
| `costs` | tarif Unit yang dibebankan: qty × tarif | `connect_prd_posting_cost.base_process_amount` |
| `scrap` | nilai yang tidak punya penerima (semua hasil BJL) | `connect_prd_posting.base_scrap_amount` |

ERP lalu menjurnal **neto per akun** (`journalLines`):

```
akun WIP tiap barang      += moves          (akun WIP = Kategori Item barang itu, tanpa fallback)
Biaya Produksi Dibebankan -= Σ costs        (kredit)
Beban Pemusnahan Produksi += scrap          (debit)
```

Akun yang netonya 0 dibuang. **Bila tidak ada baris tersisa, tidak ada jurnal**.
Jurnal bertanggal dokumen, berdeskripsi `<No. dokumen> · Grading <Unit>` atau
`· Assign <Unit>`, dan bertipe sumber dokumen itu.

Jadi nilai **berpindah antar barang di dalam WIP** tidak muncul sebagai jurnal bila
akun WIP-nya sama. Yang muncul hanya yang benar-benar menambah atau mengurangi akun:
tarif Unit, bahan penolong yang pindah akun, dan nilai yang dimusnahkan.

---

## 2. Aturan pembagian nilai (satu aturan untuk semua proses)

Setiap dokumen hanya memutuskan **apa itu satu pool**. Pembagiannya sama:

```
modal = nilai bahan + tarif Unit + bahan penolong
modal dibagi ke hasil non-BJL menurut qty (shareByWeight, sisa rupiah ke sisa
pecahan terbesar); hasil BJL selalu 0
bila tidak ada hasil non-BJL: seluruh modal menjadi scrap (Beban Pemusnahan)
```

| Dokumen | Satu pool adalah | Hasilnya |
| --- | --- | --- |
| **No. Grading** | **satu baris dokumen** (satu Job utuh, atau satu No. Stok tanpa Job): input + tarif + bagian bahan penolongnya | No. Stok **baru** `<induk>-<n>`; nilai dibagi menurut qty hasil |
| **Assign** | **tiap No. Stok sendiri**: nilai masuk + tarifnya sendiri; baris BJL menjadi pool satu Job | No. Stok **yang sama** keluar lagi, nilainya bertambah |

Beda inti: Grading **memecah** (satu pool ke banyak No. Stok baru), Assign **meneruskan**
(No. Stok tetap, hanya nilainya naik oleh tarif dan bahan penolong).

### Tarif Unit: hanya di proses pertama

`chargeUnit` menghitung `round(qty yang masuk × tarif)` **hanya bila proses dokumen
itu adalah proses pertama Unit**. Proses sesudahnya membebankan 0. Tarif dibaca dari
Standard Cost yang berlaku pada **tanggal posting** (satu tarif per Unit); tanggal
tanpa versi ditolak. Barang Balik QC yang dikerjakan lagi membayar lagi dan ditandai
`is_rework`.

---

## 3. Jurnal No. Grading

### 3.1 Cara menghitung

Per baris dokumen:

```
total      = Σ nilai input + Σ (qty input × tarif)  + bagian bahan penolong baris itu
bahan penolong dibagi ke baris menurut qty yang diambil tiap baris
nilai hasil = shareModal(total, hasil)
```

Yang dikirim ke ERP:

```
moves:  − nilai tiap input        (barang input)
        − nilai bahan penolong    (barang penolong)
        + nilai tiap hasil        (barang hasil)
costs:  tarif Unit tiap input     (0 bila Grading bukan proses pertama)
scrap:  Σ total baris yang semua hasilnya BJL
```

### 3.2 Contoh: `NG_UGH_…00001`, Grading di UGH (proses pertama, tarif 10 per qty)

Satu baris: Job `UGH_…00001`, No. Stok LOT-A, qty 60, nilai 60.000. Bahan penolong
pakai 500.

| Komponen | Hitungan | Nilai |
| --- | --- | ---: |
| Nilai input | | 60.000 |
| Tarif Unit | 60 × 10 | 600 |
| Bahan penolong | | 500 |
| **Total (modal)** | | **61.100** |

| Hasil | Qty | Bobot | Hitungan | Nilai |
| --- | ---: | ---: | --- | ---: |
| `LOTA-1` HALUS | 38 | 38 | 61.100 × 38 ÷ 55 = 42.214,55 | **42.215** |
| `LOTA-2` HALUS-B | 17 | 17 | 61.100 × 17 ÷ 55 = 18.885,45 | **18.885** |
| `LOTA-3` BJL | 3 | **0** | BJL | **0** |
| | | | Σ | 61.100 |

Dasar dibulatkan ke bawah (42.214 + 18.885 = 61.099); sisa 1 rupiah diberikan ke sisa
pecahan terbesar (0,545 milik `LOTA-1`). Susut tidak berharga sendiri: 2 qty hilang,
nilainya sudah terbagi ke qty hasil yang ada.

**Pesan ke ERP:** moves: LOT-A −60.000, penolong −500, HALUS +42.215, HALUS-B
+18.885, BJL 0. costs: 600. scrap: 0.

**Jurnal** (semua barang satu akun WIP):

| Akun | Debit | Kredit |
| --- | ---: | ---: |
| WIP | 600 | |
| Biaya Produksi Dibebankan | | 600 |

WIP: −60.000 − 500 + 42.215 + 18.885 = **+600**. Hanya tarif yang tersisa.

### 3.3 Varian jurnal No. Grading

| Keadaan | Hasil jurnal |
| --- | --- |
| Input dan hasil **akun WIP berbeda** (kategori berbeda) | nilai ikut pindah akun. Contoh: input di WIP-A, hasil di WIP-B: Dr WIP-B 61.100 / Cr WIP-A 60.500 (60.000 + 500 penolong) / Cr Biaya Dibebankan 600 |
| **Semua hasil BJL** | hasil bernilai 0, seluruh total jadi scrap: Dr Beban Pemusnahan Produksi 61.100 / Cr WIP 60.500 / Cr Biaya Dibebankan 600 |
| Grading **bukan proses pertama** Unit | tarif 0; bila akun WIP sama dan tanpa penolong, **tidak ada jurnal sama sekali** |
| Beberapa baris dokumen | tiap baris pool sendiri; jurnal adalah **neto semua baris** |

---

## 4. Jurnal Assign

### 4.1 Cara menghitung

Assign meneruskan No. Stok yang sama. Fungsi `shareAssign`:

1. **Tiap baris** membawa `modal = nilai masuk + tarif Unit` (tarif = qty × tarif
   Unit, hanya bila Assign proses pertama).
2. Baris **non-BJL** menyimpan modalnya sendiri.
3. Baris **BJL** nilainya 0, tetapi modalnya (tarif) menjadi **satu pool yang dibagi ke
   baris non-BJL dalam Job yang sama** menurut qty. Bila Job itu hanya berisi BJL,
   modalnya menjadi scrap.
4. **Bahan penolong** tiap Job dibagi ke baris non-BJL Job itu menurut qty; yang tanpa
   Job dibagi ke seluruh dokumen. Tanpa penerima: scrap.

Yang dikirim ke ERP, per baris: `moves = nilai keluar − nilai masuk` (selisihnya saja,
karena No. Stok-nya sama), ditambah `− nilai bahan penolong`, `costs` tarif, `scrap`.

### 4.2 Contoh: Assign di UPC (proses pertama, tarif 4 per qty)

Satu Job `J1` berisi tiga No. Stok hasil grading di atas. Bahan penolong Job itu: 110.

| Baris | Qty | Nilai masuk | Tarif (× 4) | Modal |
| --- | ---: | ---: | ---: | ---: |
| A `LOTA-1` HALUS | 38 | 42.215 | 152 | 42.367 |
| B `LOTA-3` BJL | 3 | 0 | 12 | 12 |
| C `LOTA-2` HALUS-B | 17 | 18.885 | 68 | 18.953 |

**Modal BJL (12) dibagi ke A dan C menurut qty 38 : 17:** 12 × 38 ÷ 55 = 8,29;
12 × 17 ÷ 55 = 3,71. Dasar 8 + 3 = 11, sisa 1 ke pecahan terbesar (C, 0,71): **A +8, C +4**.

**Bahan penolong 110** menurut qty (BJL tidak menerima): A 110 × 38 ÷ 55 = **76**, C **34**.

| Baris | Modal sendiri | + dari BJL | + penolong | **Nilai keluar** |
| --- | ---: | ---: | ---: | ---: |
| A | 42.367 | 8 | 76 | **42.451** |
| B (BJL) | 12 | → dibagi | | **0** |
| C | 18.953 | 4 | 34 | **18.991** |

Cek: nilai masuk 61.100 + tarif 232 + penolong 110 = 61.442 = 42.451 + 18.991 ✓.

**Pesan ke ERP:**

| `moves` | Nilai |
| --- | ---: |
| A: 42.451 − 42.215 | +236 |
| B: 0 − 0 | 0 |
| C: 18.991 − 18.885 | +106 |
| Bahan penolong | −110 |

costs: 232 (152 + 12 + 68). scrap: 0.

**Jurnal:**

| Akun | Debit | Kredit |
| --- | ---: | ---: |
| WIP | 232 | |
| Biaya Produksi Dibebankan | | 232 |

WIP: +236 + 106 − 110 = **+232**. Sama seperti Grading: sesudah semua dibagi, yang
tersisa di jurnal hanyalah tarif Unit.

### 4.3 Varian jurnal Assign

| Keadaan | Hasil jurnal |
| --- | --- |
| Job **hanya BJL** | modal BJL (tarif) tanpa penerima → scrap: Dr Beban Pemusnahan Produksi / Cr Biaya Dibebankan sebesar tarif |
| Assign **bukan proses pertama** Unit | tarif 0; tanpa penolong dan akun sama: **tidak ada jurnal** |
| Bahan penolong beda akun WIP | selisihnya muncul sebagai Cr WIP penolong / Dr WIP barang |
| Barang **Balik QC** dikerjakan lagi | tarif dibebankan lagi, `is_rework = true` |

---

## 4A. Jurnal Cleaning (Cabut)

*Cleaning* adalah nama tabel (`prd_cleaning`); di layar namanya **Cabut** (P371, P372).
Aturan nilainya **sama dengan Assign**: No. Stok keluar sebagai dirinya sendiri, hanya
nilainya naik oleh tarif Unit. Bedanya: **kapan jurnal lahir**, dan tidak ada bahan
penolong.

| | Cleaning (Cabut) |
| --- | --- |
| Mulai | **tidak berjurnal** dan tidak memindah barang; hanya mencatat siapa mengerjakan Job apa |
| Selesai | memindah bucket Sedang Dikerjakan ke tahap berikut, membebankan tarif, dan **posting ke ERP saat itu**: satu jurnal per dokumen Cabut yang diselesaikan |
| Tarif | `chargeUnit` pada qty yang masuk; Cabut selalu **proses pertama Unit**, jadi selalu dibebankan |
| Pool | tiap No. Stok (bucket) memegang modalnya sendiri; modal BJL dibagi ke non-BJL **Job-nya** menurut qty (`sharePassThrough`); Job hanya BJL: scrap |
| Bahan penolong | tidak ada |
| Tanggal jurnal | tanggal Selesai (tidak boleh sebelum tanggal Mulai) |

Single boleh menyelesaikan sebagian baris, jadi satu dokumen Cabut bisa punya beberapa
jurnal (satu per Selesai). Team selesai bersama, satu jurnal. Kode: `closeWork` di
`production-work.ts`.

### Contoh: Cabut di UCL (tarif 4 per qty), Selesai satu Job

Job `J1` berisi tiga No. Stok seperti contoh Assign, tanpa bahan penolong.

| Bucket | Qty | Nilai masuk | Tarif (× 4) | Modal |
| --- | ---: | ---: | ---: | ---: |
| A HALUS | 38 | 42.215 | 152 | 42.367 |
| B BJL | 3 | 0 | 12 | 12 |
| C HALUS-B | 17 | 18.885 | 68 | 18.953 |

Modal BJL 12 dibagi ke A dan C menurut qty 38 : 17 → **A +8, C +4**. Nilai keluar:
A **42.375**, B **0**, C **18.957**; total 61.332 = 61.100 + 232 ✓.

`moves`: A +160, C +72, B 0. `costs`: 232. Jurnal:

| Akun | Debit | Kredit |
| --- | ---: | ---: |
| WIP | 232 | |
| Biaya Produksi Dibebankan | | 232 |

Job hanya BJL: Dr Beban Pemusnahan Produksi / Cr Biaya Dibebankan sebesar tarif. Barang
Balik QC yang dikerjakan lagi dibebani tarif lagi (`is_rework`). Selesai ditolak bila
bucket bertambah sejak Mulai, atau (Team) bila tidak semua Job dipilih.

---

## 5. Perbandingan

| | No. Grading | Assign | Cleaning (Cabut) |
| --- | --- | --- | --- |
| No. Stok hasil | **baru** `<induk>-<n>` | **sama** dengan input | sama |
| Satu pool | satu baris dokumen | satu No. Stok (BJL: satu Job) | satu No. Stok (BJL: satu Job) |
| Bahan penolong dibagi ke | baris menurut qty diambil, lalu hasil menurut qty | baris non-BJL **dalam Jobnya** menurut qty | tidak ada |
| `moves` | −input, −penolong, +hasil | (keluar − masuk), −penolong | (keluar − masuk) |
| Tarif | proses pertama saja | proses pertama saja | selalu (proses pertama) |
| Scrap | seluruh hasil BJL | Job hanya BJL, atau penolong tanpa penerima | Job hanya BJL |
| Jurnal lahir saat | Posting | Posting | **Selesai** (Mulai tanpa jurnal) |
| Jurnal bila akun WIP sama | hanya tarif | hanya tarif | hanya tarif |

---

## 6. Cek dan query

**Seimbang per dokumen** (nilai tidak hilang dan tidak muncul):

```
Σ moves + scrap = Σ costs
```

Sebab: nilai yang keluar dari WIP lalu masuk lagi sebagai hasil sama besar, selisihnya
persis tarif yang masuk dari luar (kredit Biaya Dibebankan) dan scrap yang pindah ke
beban.

```sql
-- Apakah tiap posting grading / assign seimbang?
SELECT p.source_no,
       COALESCE((SELECT SUM(m.base_cost_amount)    FROM connect_prd_posting_move m WHERE m.prd_posting_id = p.id), 0)
     + p.base_scrap_amount                                   AS moves_plus_scrap,
       COALESCE((SELECT SUM(c.base_process_amount) FROM connect_prd_posting_cost c WHERE c.prd_posting_id = p.id), 0) AS tarif
FROM connect_prd_posting p
WHERE p.description LIKE '%· Grading %' OR p.description LIKE '%· Assign %'
ORDER BY p.id;
```

`moves_plus_scrap` harus sama dengan `tarif` di setiap baris. `npm run db:reconcile`
sudah memeriksa hal ini untuk semua posting produksi (tiap posting seimbang).

| Cek lain | Rumus |
| --- | --- |
| Tarif | Σ `connect_prd_posting_cost.base_process_amount` dokumen = `prd_grading.base_process_amount` / `prd_assign.base_process_amount` |
| Hasil Grading | Σ `prd_grading_output.base_cost_amount` + scrap = input + tarif + penolong |
| Hasil Assign | Σ `prd_assign_line.base_cost_amount` = Σ `base_input_amount` + `base_process_amount` + `base_aux_amount` (tanpa scrap) |
| BJL | semua hasil `is_bjl` bernilai 0 |
| Jurnal | debit = kredit; sumbernya `tipe dokumen *No. Grading* / *Assign* dengan id dokumennya |

---

## 7. Catatan penting

- **Posting ditolak** bila tanggalnya jatuh di periode yang dikunci, di periode yang
  sudah dibiayai, atau tanpa Standard Cost yang berlaku pada tanggal itu (hanya bila
  Unit membebankan tarif). Akun WIP Kategori Item atau Biaya Produksi Dibebankan
  yang belum diisi di Account Mapping juga menolak Posting.
- **Draft tidak berjurnal.** Jurnal baru lahir saat Posting (Cabut: saat Selesai), dalam transaksi yang
  sama dengan perpindahan bucket.
- Dokumen lama sebelum P370 membebankan tarif di proses terakhir dan berdasarkan gram;
  angkanya tidak dikoreksi. Dokumen 04 dan 05 di folder ini masih menyebut aturan
  lama pada bagian tarif dan gram.
