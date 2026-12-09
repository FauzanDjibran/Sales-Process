# Rencana Moulding dan Packing

> **Status:** disepakati user 08/12/2026. **Moulding** (Mixing dan Job Order): P374, W163. **Packing**: P375, W164. **Moulding dibangun 09/12/2026** (langkah 0, A1–A3, B1–B4); **Packing dibangun 09/12/2026** (C1–C4).
> Rencana utama ini menggantikan `Moulding-Mixing-Plan.md` dan rencana Packing yang belum ditulis sebagai file.
> **Urutan pembangunan: Mixing → Job Order → Packing** (§7). Tandai setiap langkah saat selesai.
> Ketiga dokumen mengikuti `Production-Process-Convention.md` (P376): Mixing dan Packing **Pola Hasil**, Job Order **Pola Kerja**.

## 1. Gambaran

Dua Unit di ujung routing Reguler berubah:

```
UML (Moulding)  Persiapan ─Mulai Proses─► Mixing ─► (menunggu) ─► Job Order ─Selesai─► QC Check / Stand By
UP5 (Packing)   Persiapan ─Mulai Proses─► Packing ─Posting─► Stand By        (Job Order: Mulai Job Order lalu Selesai per baris)
```

Ketiga dokumen memakai satu bahasa:

| | Mixing | Job Order | Packing |
|---|---|---|---|
| Proses (`PrdStepProcess`) | `Mixing` (baru) | `JobOrder` | `Packing` (ganti nama `Assembly`) |
| Baris dokumen | Input dan Output terpisah, **tanpa** hubungan baris | **1 baris = 1 output**, inputnya dipilih di modal | **1 baris = 1 barang jadi**, inputnya dipilih di modal |
| Silsilah | Setiap output ↔ **setiap** input | Output ↔ input **barisnya** saja | Barang jadi ↔ input **barisnya** saja |
| Kolam nilai (`shareModal`, P370) | Satu kolam satu dokumen | Per baris (nilai tetap) | Per baris |
| Partai | Header, satu partai | Header, satu partai | **Tidak di header**; boleh campur |
| Biaya Unit (P370) | Ya, proses pertama UML | Tidak | Ya, proses pertama UP5 |
| Bahan Penolong | Tab, satu kolam | — | Tab, dibagi ke semua baris menurut gram |
| Karyawan | Tab opsional (QM3) | Wajib per baris | — |
| Pola (P376) | Hasil | Kerja | Hasil |
| Siklus | Draft → Posting | *Mulai Job Order* → Sedang Dikerjakan → Selesai per baris | Draft → Posting |
| Nomor dokumen | `MIX_<unit>_<ddmmyy>_<NNNNN>` | `JOD_<unit>_<ddmmyy>_<NNNNN>` | `PCK_<unit>_<ddmmyy>_<NNNNN>` |
| No. Stok hasil | `<input bergram terbesar>-<n>`, tanpa No. Job | `<input bergram terbesar>-<n>` + No. Job baru | `PCK-<ddmmyy>-<nnn>`, tanpa No. Job |
| Ke mana hasilnya | Proses Job Order (menunggu) | Sedang Dikerjakan → QC Check / Stand By | Stand By |

Aturan yang sama di ketiganya:
- **Input diambil dari proses dokumen itu**, yaitu barang yang sudah masuk lewat Mulai Proses (P367), lewat baris input (P285): Job utuh, No. Stok tanpa Job boleh sebagian (W96).
- **BJL** bernilai 0 tetapi gramnya dihitung; bila semua output BJL, nilainya ke Beban Pemusnahan Produksi (W32, P370).
- **Gram output tidak melebihi gram input**, dicek saat Posting (P307).
- **Ke ERP** lewat `ProductionPosted` (P318); journal dibuat ERP. Layar Produksi tanpa harga dan journal (P275).

## 2. Keputusan user (08/12/2026)

### Moulding (P374)

| # | Keputusan |
|---|---|
| MX1 | **UML hanya Mixing dan Job Order. Tidak ada Assign.** Job Order mengambil peran Assign: di Job Order ada orang yang mengerjakan |
| MX2 | **Satu dokumen Job Order boleh banyak output**, seperti No. Grading. **1 baris = 1 output**, inputnya dipilih di modal. Setiap output **diselesaikan sendiri-sendiri**; dokumen hanya pengendali. Karyawan diisi per baris |
| MX3 | **Selesai Job Order tidak mengubah apa pun**: gram, nilai dan No. Stok tetap |
| MX4 | **Job Order belum bisa dibatalkan**, sebelum maupun sesudah Selesai |
| MX5 | **Hasil Mixing boleh diambil sebagian** oleh Job Order |
| MX6 | **Partai di header Mixing dan Job Order**, satu dokumen satu partai. Job Order boleh mengambil hasil beberapa Mixing selama partainya sama |
| MX7 | **Mixing proses baru, bukan Grading.** UML menjadi Mixing → Job Order |
| MX8 | **BJL sama di semua tempat** (W32, P370) |

### Packing (P375)

| # | Keputusan |
|---|---|
| PK1 | **Assembly diganti Packing**, di layar dan di kode (`PrdStepProcess.Packing`). Packing tetap satu-satunya proses Unit-nya |
| PK2 | **Tidak ada BoM, kotak, keping, CAIQ, tanda Manual atau rekomendasi.** Yang ada hanya **barang jadi** dan **barang input** |
| PK3 | **Inti: satu barang jadi menjawab dari input apa saja ia dibuat**, per baris |
| PK4 | **Tidak ada Partai di header**: satu dokumen boleh mencampur partai. Partai barang jadi = partai inputnya bila satu, kosong bila campuran |
| PK5 | **Draft**: Simpan Draft → Posting; Draft bisa dibatalkan |
| PK6 | Qty barang jadi **diketik** dalam satuan dasar itemnya, bebas, tidak dibandingkan dengan input (P377: tidak ada gram di samping qty) |
| PK7 | **Bahan Penolong** satu tab untuk seluruh dokumen. Tanpa tab Karyawan |
| PK8 | Kode ikut diganti (`prd_box*` → `prd_packing*`), seperti P217 |

## 3. Mixing

**Dokumen.** Tabel `prd_mixing`, `prd_mixing_input`, `prd_mixing_output`; menu Produksi › Dokumen › **Mixing**; izin `PRODUCTION_MIXING_VIEW / _CREATE / _EDIT / _POST / _CANCEL`. Form template P368: header Tanggal · Unit · Partai · Catatan; tab **Input**, **Output**, **Bahan Penolong**, **Karyawan**; di bawahnya Ringkasan Gram. *Simpan* dan *Posting* dari form (P286); *Batalkan* hanya Draft.

**Input.** Barang di proses Mixing Unit itu, satu partai.

**Output.** Diisi seperti timbangan (Jenis tetap terpilih, gram, Enter). Tiap output No. Stok baru `<No. Stok input bergram terbesar>-<n>`, **tanpa No. Job** (No. Job input lepas, P240), partai tetap.

**Nilai.** Satu kolam: nilai input + rate UML atas gram input + bahan penolong, dibagi ke output non-BJL menurut gram. Barang Balik QC yang masuk Mixing lagi membayar lagi (rework).

**Silsilah.** Setiap output ditautkan ke setiap input (`linkTracking`), jumlah dibagi menurut gram output.

**Hasil.** Masuk proses Job Order (`produceIntoBucket`, `afterStepId` = Mixing) dan menunggu di sana.

## 4. Job Order (diubah)

**Dokumen** tetap `prd_job_order` dengan barisnya (P283). Yang baru:
- `prd_job_order_line`: `employee_id` (wajib), `status` `Running` · `Finished`, `finished_at`, `finished_by`. Baris tetap membawa target, No. Stok baru, `job_id`, `job_order_no` (`JO_<no job>`), `to_bucket_id`; input tetap `prd_job_order_input` per baris.
- Header `status` **diturunkan dari barisnya** (`Running` selama ada baris terbuka, lalu `Finished`), seperti `settleStatus` Cabut.

**Form** (template P368): header Tanggal · Unit · Partai · Catatan; tab **Job Order**, satu baris = Target · Karyawan · gram · No. Stok input. *Tambah Output* atau klik baris membuka **modal** untuk memilih Target, Karyawan dan input (dari hasil Mixing di proses Job Order, boleh sebagian, boleh lintas Mixing satu partai). Satu bucket boleh dipakai beberapa baris selama tidak melebihi saldo. Tanpa Draft: tombolnya ***Mulai Job Order*** (Pola Kerja, P376; izin tetap `PRODUCTION_JOB_ORDER_POST`), lalu *Buat Lagi* / *Selesai*. Register bertab Berjalan · Selesai · Semua.

**Mulai** per baris: `consumeBucket` → No. Stok dan No. Job baru → nilai dan gram = jumlah input baris → barang **tetap di proses Job Order, Sedang Dikerjakan** (`produceIntoBucket` perlu bisa menaruh di langkahnya sendiri) → tanpa biaya Unit → journal hanya bila akun WIP input dan target berbeda.

**Selesai per baris** (`PRODUCTION_JOB_ORDER_FINISH`, diberikan ke pemegang `PRODUCTION_JOB_ORDER_POST`): bucket satu baris pindah ke QC Check (UML ber-QC) atau Stand By, tanpa journal dan tanpa biaya (perpindahan Selesai Cabut tanpa biaya). Baris lain tidak terpengaruh. Dari Workspace boleh dicentang beberapa lalu *Selesaikan (n)*; dari halaman dokumen *Selesai* per baris. Status header dihitung ulang.

**Tidak ada Batal** (MX4); barang yang salah dikembalikan lewat QC Balik.

## 5. Packing (menggantikan Kotak)

**Dokumen.** `prd_packing` (nomor, tanggal, Unit, status, catatan, nilai), `prd_packing_line` (barang jadi: item, qty, gram, No. Stok hasil, partai, nilai), `prd_packing_input` (`line_no`, bucket, Job, qty, gram, nilai); `prd_aux_use.packing_id`. Menu Produksi › Dokumen › **Packing**; izin `PRODUCTION_PACKING_VIEW / _CREATE / _EDIT / _POST / _CANCEL`, diberikan ke pemegang `PRODUCTION_BOX_*`.

**Form** (template P368 tanpa Partai): header Tanggal · Unit · Catatan, **tanpa Partai karena di proses ini partai boleh tercampur** (PK4); tab **Packing** (satu baris = satu barang jadi: item target dan qty; klik baris membuka modal untuk memilih input dari proses Packing lewat baris input) dan tab **Bahan Penolong**; di bawahnya Ringkasan Gram. *Simpan Draft* / *Posting* (P286).

**Posting** per baris:
1. `consumeBucket` atas input barisnya.
2. No. Stok hasil `PCK-<ddmmyy>-<nnn>` (pengganti `KTK-…`), qty diketik, gram = Σ gram input baris.
3. Nilai baris = nilai input + rate UP5 × gram input + bagian bahan penolong (dibagi ke semua baris menurut gram); BJL mengikuti §1.
4. `linkTracking` **hanya ke input barisnya**.
5. Partai = partai input bila satu, kosong bila campuran.
6. Masuk **Stand By tanpa Job**; No. Job diberikan Push berikutnya (W92).

**Yang dihapus:** `prd_bom`, `prd_bom_component`, `connect_prd_bom(_component)` dan trigger-nya; `prd_box`, `prd_box_piece`, `prd_box_component`; menu BoM Packing (ERP) dan Master ERP › BoM (Produksi); izin `BOM_PACKING_*`, `PRD_BOM_VIEW`, `PRODUCTION_BOX_*`; `production-box*.ts`, `nearestBox`; seed BMK50-V1 / BMK100-V1.

## 6. Workspace, master, laporan

**Proses Unit.** `PrdStepProcess` mendapat `Mixing`; `Assembly` menjadi `Packing`. Aturan Unit: Packing tetap berdiri sendiri; Mixing bebas seperti Grading.

**Seed `db:seed-production`.** UML = Mixing → Job Order + QC (Grading dan Assign dihapus); UP5 = Packing.

**Workspace.**
| Unit · Langkah | Isi | Aksi |
|---|---|---|
| UML · Persiapan | — | *Mulai Proses* ke Mixing |
| UML · Proses Mixing | Barang belum dimixing | *Buat Mixing*; klik baris membuka Mixing dengan baris itu |
| UML · Proses Job Order | Hasil Mixing yang menunggu | *Buat Job Order* |
| UML · Proses Job Order | Sedang dikerjakan, satu baris per output: No. Job, `JO_…`, karyawan, sejak | Centang, *Selesaikan (n)* |
| UP5 · Persiapan | — | *Mulai Proses* ke Packing |
| UP5 · Proses Packing | Barang input | *Buat Packing* |
| QC Check / Stand By | — | Seperti sekarang |

Barang Running dibedakan dari yang menunggu lewat baris Job Order `Running` yang menunjuk bucket-nya (pola `runningByBuckets` Cabut).

**Laporan.** Saldo dan Kartu Produksi membaca *Proses Mixing* / *Proses Job Order* / *Proses Packing* dari langkahnya. Telusur memakai `prd_tracking_link` dan bisa menjawab barang jadi Packing → inputnya per baris.

## 7. Langkah pembangunan (urutan prioritas)

| # | Langkah | Selesai |
|---|---|---|
| 0 | **Reset data produksi sekali** (`db:reset-production`, lokal; Neon dicek dulu). Kotak dan Job Order yang ada tidak dikonversi | dibangun 09/12/2026 |
| **A** | **Mixing** | |
| A1 | Migrasi `moulding_mixing` (juga memuat B1): enum `Mixing`, tabel Mixing, izin, jenis dokumen, DBML Bagian C | dibangun 09/12/2026 |
| A2 | `production-mixing.ts` (simpan, posting, batalkan, baca; satu kolam; tautan semua-ke-semua). Test: nilai, BJL semua, gram melebihi input, sebagian, beda partai ditolak | dibangun 09/12/2026 |
| A3 | Layar Mixing: form, register, Workspace *Buat Mixing*, master Unit menampilkan Mixing | dibangun 09/12/2026 |
| **B** | **Job Order** | |
| B1 | Migrasi `job_order_running`: status header dan baris, `employee_id`, `finished_at` / `finished_by`; menolak database yang masih punya Job Order | dibangun 09/12/2026 |
| B2 | Buku produksi: `produceIntoBucket` bisa menaruh di langkahnya sendiri; Selesai tanpa biaya | dibangun 09/12/2026 |
| B3 | Job Order: *Mulai* ke Running, Selesai per baris, karyawan wajib, status header diturunkan. Test: sebagian, satu input dua baris, lintas Mixing satu partai, beda partai ditolak, Selesai satu baris tidak menyentuh baris lain, Selesai tanpa journal | dibangun 09/12/2026 |
| B4 | Layar Job Order (keranjang per baris: No. Stok, Jenis dan Karyawan lalu *Buat Job*, bukan modal; *Selesai* per baris), Workspace UML; seed UML; `db:reconcile` (Mixing masuk = keluar + scrap; Running = bucket Sedang Dikerjakan); `Produksi Walet (Real).md` | dibangun 09/12/2026 |
| **C** | **Packing** | |
| C1 | Migrasi `packing`: rename `Assembly` → `Packing`; drop BoM dan `prd_box*` dengan salinan dan trigger-nya; tabel `prd_packing*`, `prd_aux_use.packing_id`, izin baru, izin lama dihapus | dibangun 09/12/2026 |
| C2 | `production-packing.ts` mengikuti pola `production-grading.ts` (kolam per baris, `chargeUnit`, `linkTracking` per baris, `postToErp`); `production-box*` dihapus. Test: dua barang jadi dari partai berbeda satu dokumen, tautan per baris, bahan penolong menurut gram | dibangun 09/12/2026 |
| C3 | Layar Packing: form, register, Workspace *Buat Packing*, label proses; menu BoM dihapus | dibangun 09/12/2026 |
| C4 | Seed UP5, `seed-walet-ledger` / `simulate-walet`, tes simulasi PO→Finish Goods, `db:reconcile` (barang jadi = input + biaya + bahan penolong; tautan hanya ke input barisnya), DBML, `db:map`, skrip penjelasan | dibangun 09/12/2026 |
| D | Verifikasi: build, lint, test, reconcile; di browser dari Persiapan UML sampai Packing diposting, lalu Telusur dari barang jadi | — |

Mixing lebih dulu karena Job Order membaca hasilnya; Job Order sebelum Packing karena barang yang masuk UP5 melewati UML. Tes simulasi PO→Finish Goods baru hijau lagi setelah C4.

## 8. Masih terbuka

- **QM1 Nama "Mixing"** sementara; dipakai bila tidak ada nama lain.
- **QM2 Batal Job Order** ditunda (MX4).
- **QM3 Karyawan di Mixing** opsional; tab dihapus bila tidak dibutuhkan.
- **QP1 No. Stok Packing `PCK-<ddmmyy>-<nnn>`**: dipakai; tidak bentrok, karena nomor dokumennya `PCK_<unit>_…` (garis bawah) dan No. Stok lain tidak memakai `PCK-`.
- ~~**Barang jadi bersatuan gram**: qty-nya tidak diketik, mengikuti gram inputnya (PK6).~~ Dihapus oleh P377: qty barang jadi selalu diketik.
- **Skrip penjelasan Packing** (bagian C4) belum ditulis.

## 9. Yang diubah

- **P283 / W138:** Job Order tidak lagi langsung selesai; tiap baris berjalan lalu diselesaikan sendiri, dengan satu karyawan.
- **W69:** Job Order lahir di dokumen Job Order sendiri, bukan di Push.
- **P284, P248–P252, W139:** BoM Packing, Kotak, CAIQ, Manual dan rekomendasi diganti Packing barang jadi ↔ input.
- **§5 `Produksi Walet (Real).md`:** UML = Mixing → Job Order + QC; UP5 = Packing.
