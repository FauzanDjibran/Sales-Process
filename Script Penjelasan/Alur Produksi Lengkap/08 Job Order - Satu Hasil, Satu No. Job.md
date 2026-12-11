# Alur Produksi 08 — Job Order: satu hasil, satu No. Job

Proses kedua Moulding (UML), sesudah Mixing. Setiap baris Job Order menyatukan hasil
Mixing menjadi **satu No. Stok baru yang punya No. Job sendiri dan satu karyawan**.
Proses ini **dikerjakan sepanjang waktu** (Pola Kerja): *Mulai Job Order* membuat semua
hasil lalu membiarkannya **Sedang Dikerjakan**; tiap baris **diselesaikan sendiri**.

| Bagian | File / fungsi |
| --- | --- |
| Dokumen | `production-job-order.ts` → `check`, `postJobOrder` (Mulai), `finishJobOrderLines` (Selesai) |
| Pembagian nilai | `shareModal` |
| Buku | `consumeBucket`, `chargeUnit`, `registerDerivedStock`, `issueJob`, `produceIntoBucket` (`stay`), `moveWork`, `linkTracking` |
| Izin | `PRODUCTION_JOB_ORDER_VIEW`, `_POST` (Mulai), `_FINISH` |
| Nomor | dokumen `JOD_<unit>_<ddmmyy>_<NNNNN>`; baris `JO_<no. Job>` |

---

## 1. Konsep

- **Tanpa Draft, tanpa Batal.** Barang salah dikembalikan lewat Balik QC.
- **Satu baris = satu hasil = satu karyawan = satu No. Job** (nomor Job Order baris
  `JO_<no Job>`). Satu dokumen boleh banyak baris.
- **Input baris**: bagian dari hasil Mixing (No. Stok tanpa Job, di proses Job Order Unit),
  **boleh sebagian** dan **dari beberapa Mixing**, selama **satu partai**. Jenis hasil
  (target) dipilih per baris.
- **Qty tidak berubah** (Σ input = qty hasil); tidak ada susut di sini.
- **Tarif Unit hanya bila Job Order proses pertama Unit** (di Moulding: bukan; tarif
  sudah dibebankan di Mixing).
- Hasil **bernomor `<induk>-<n>`**, induk = input dengan qty terbesar.

## 2. Aturan

| Aturan | Pesan |
| --- | --- |
| Unit punya proses Job Order | *…tidak punya proses Job Order.* |
| Minimal satu baris | *Buat minimal satu Job.* |
| Target: Barang aktif | *… tidak aktif.* |
| Karyawan aktif wajib per baris | *Pilih karyawan.* |
| Input masih di Proses Job Order unit ini | *Barang ini tidak lagi di Proses Job Order unit ini.* |
| Qty > 0, ≤ saldo, 4 desimal | *… melebihi saldo* |
| Satu baris punya input | *Pilih No. Stok yang dicampur.* |
| **Selesai**: baris masih berjalan; tanggal tidak sebelum Mulai; bucket tidak berubah | *Sebagian Job tidak lagi Sedang Dikerjakan.* / *berubah sejak dimulai.* |

---

## 3. Mulai Job Order (satu transaksi)

`postJobOrder`:

1. Pegang periode, cek, buat `prd_job_order` (`JOD_…`).
2. **Tiap baris**:
   - **tiap bagian input**: `consumeBucket`; `chargeUnit` (nol bila bukan proses pertama);
     `moves −nilai`;
   - **induk** = bagian dengan qty terbesar; `qty hasil = Σ qty input`;
   - **pool**: `shareModal(Σ nilai + Σ tarif, [satu hasil])` → nilai hasil = seluruh modal
     (atau scrap bila item target BJL);
   - `registerDerivedStock(induk)`: **No. Stok baru**; `inheritStamp`;
   - `issueJob`: **No. Job baru** di Unit; nomor Job Order baris `JO_<no Job>`;
   - `produceIntoBucket(stay)`: hasil ditaruh **tetap di proses Job Order, Sedang
     Dikerjakan**, ber-Job, partai dokumen; ledger `Produced +`;
   - silsilah dari tiap bagian input ke hasil (`qty` dan nilai bagian itu sendiri);
   - `moves +nilai hasil`.
3. `postToErp`.

## 4. Selesai per baris

`finishJobOrderLines(bucketIds, tanggal)`: tiap baris yang dipilih **sendirian**:

- `moveWork`: bucket hasil dipindahkan **utuh** ke tahap sesudah Job Order — proses
  berikutnya, **QC Check** bila Unit ber-QC, selain itu **Stand By**; No. Stok, Job dan nilai
  tetap;
- cek qty yang dipindah = qty baris; baris `Finished`; status dokumen mengikuti baris
  (`Running` → `Finished` bila semua selesai).

**Tidak ada jurnal di Selesai** (qty, nilai dan No. Stok tidak berubah).

## 5. Rumus

```
qty hasil   = Σ qty bagian input
tarif       = round( Σ qty bagian × tarif Unit )  hanya bila Job Order proses PERTAMA Unit; selain itu 0
nilai hasil = Σ nilai bagian input + tarif           (satu hasil → seluruh modal; target BJL → 0 dan scrap)
induk       = bagian dengan qty terbesar → No. Stok <induk>-<n>
```

## 6. Jurnal

Hanya saat **Mulai**. `ProductionPosted` `JOD_… · Job Order <Unit>`: `moves` (− nilai
input, + nilai hasil), tarif (bila ada), scrap (bila target BJL). Bila input dan hasil
berbagi satu akun WIP dan tarif 0 → neto 0 → **tidak ada jurnal**. Bila Kategori Item
input dan hasil memakai akun WIP berbeda, jurnal memindahkan nilai antar akun WIP itu.

## 7. Contoh (cerita)

`JOD_UML_081226_00001`, satu baris, karyawan Eka, target **CTK-1**:

| Bagian input | Qty | Nilai (Rp) |
| --- | --- | --- |
| `STK-0001-1-1-1` (hasil Mixing), seluruhnya | 540 | 8.307.167 |

- tarif: Job Order bukan proses pertama UML (Mixing yang pertama) → **0**
- hasil: **`STK-0001-1-1-1-1`** (CTK-1), **540 g**, nilai **8.307.167**
- **Job `UML_081226_00001`**, baris `JO_UML_081226_00001`, **Sedang Dikerjakan**

`moves`: −8.307.167 (MIX-1) dan +8.307.167 (CTK-1); tanpa tarif → **tidak ada jurnal**.

Selesai (08/12/2026): hasil pindah ke **QC Check** UML. Nilai tetap 8.307.167.

## 8. Tabel yang ditulis

| Tabel | Isi |
| --- | --- |
| `prd_job_order` | header `JOD_…`, status Running / Finished |
| `prd_job_order_line` | target, `job_order_no`, qty, nilai, Job, No. Stok, bucket, karyawan, `finished_at/by`, status |
| `prd_job_order_input` | bagian input per baris |
| `prd_job`, `prd_tracking`, `prd_tracking_info`, `prd_tracking_link` | Job, No. Stok baru, cap, silsilah |
| `prd_balance`, `prd_ledger` | `Consumed` input, `Produced` hasil (Mulai); pindah ke QC / Stand By (Selesai) |
| `connect_prd_posting*`, `acc_journal*` | hanya bila ada tarif / pindah akun / scrap |

## 9. Kasus yang perlu diperhatikan

| Kasus | Yang terjadi |
| --- | --- |
| **Input dari dua partai** | ditolak (satu baris satu partai) |
| **Input sebagian dari bucket Mixing** | boleh; sisa tetap Sedang Dikerjakan di proses Job Order |
| **Salah Mulai** | tidak ada Batal; koreksi lewat Balik QC |
| **Baris selesai satu per satu** | Job lain di dokumen yang sama tidak terganggu |
| **Selesai lintas hari** | tanggal Selesai tidak boleh sebelum tanggal Mulai |
| **Target BJL** | hasil bernilai 0, seluruh modal → scrap (Beban Pemusnahan) |
| **Job Order proses pertama Unit** | tarif dibebankan saat Mulai (bukan saat Selesai) |
| **Bucket bertambah sesudah Mulai** | Selesai ditolak (*berubah sejak dimulai*) |
| **Dua baris, dua No. Job** | tiap hasil punya Job dan `JO_` sendiri |

## 10. Cek cepat

```sql
SELECT l.line_no, l.job_order_no, l.tracking_no, l.base_qty, l.base_cost_amount, l.status
  FROM prd_job_order o JOIN prd_job_order_line l ON l.job_order_id = o.id
 WHERE o.job_order_doc_no = 'JOD_UML_081226_00001';
```
