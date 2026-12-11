# Analisa Produksi vs ERP Umum, dan Model Generik "1 Unit = 1 Proses"

> Analisa, 04/12/2026. **Belum ada keputusan dan belum ada yang dibangun.**
> Pembanding: SAP S/4HANA PP + Digital Manufacturing, Dynamics 365 Business
> Central, Odoo MRP (Shop Floor), ERPNext. Keadaan aplikasi: sampai P368.

---

## 1. Ringkasan

Produksi kita **digerakkan oleh barang, bukan oleh order**. Barang (No. Stok ·
No. Job · Partai) berjalan Unit ke Unit mengikuti routing, dan setiap Unit
mencatat apa yang terjadi padanya. ERP umum digerakkan oleh **production order**
(SAP PO / Odoo MO / BC Prod. Order): order membawa BoM dan routing, operasi
dikonfirmasi, WIP dan biaya menempel di order, varians dihitung per order.

Bentuk kita lebih dekat ke **MES / process manufacturing** (SAP Digital
Manufacturing, Odoo Shop Floor, process order dengan lot genealogy) daripada ke
modul PP klasik. Itu cocok untuk walet (hasil tidak bisa diprediksi, grading
memecah barang), tetapi beberapa hal yang dianggap dasar di ERP umum belum ada:
order produksi, rencana vs aktual, waktu kerja, alasan scrap, dan Closing.

Bila Unit dibuat generik dengan **1 Unit = 1 Proses**, yang hilang terutama
lapisan *langkah dalam Unit* (`ref_unit_step`, `unit_step_id` di bucket, Mulai
Proses, gram masuk Unit). Buku jadi lebih sederhana; harganya adalah lebih banyak
Unit dan lebih banyak perpindahan antar-Unit (§5.3).

---

## 2. Perbandingan per aspek

### 2.1 UI / UX

| Aspek | ERP umum | Kita | Catatan |
| --- | --- | --- | --- |
| Pusat kerja | Daftar order + layar operator per work center (SAP POD, Odoo Shop Floor, BC Output Journal) | **Workspace Unit**: daftar Unit, halaman Unit dengan Alur Proses, satu tabel per tahap, scan No. Job / No. Stok | Setara MES; lebih dekat ke lantai produksi daripada ERP umum |
| Pemisahan peran | Back office (planner, costing) vs operator | Dua aplikasi: Produksi (gram, tanpa harga, P275) dan ERP (nilai, journal) | Lebih tegas dari ERP umum; baik |
| Jumlah form | Satu layar konfirmasi operasi untuk semua jenis kerja | Satu form per jenis: No. Grading, Assign, Pengerjaan, Job Order, Kotak, QC Check, Push/BSTB, Mulai Proses, Production Receipt / Issue | Banyak form; template P368 sudah menyeragamkan header dan tab |
| Input | Qty baik / scrap / waktu per operasi | Baris input scan + gram (P285), pop-up timbangan grading | Lebih cepat untuk barang ber-lot; tanpa waktu dan alasan scrap |
| Navigasi barang | Barang mengikuti order otomatis | Barang ditarik per tahap; Push / BSTB eksplisit | Jejak lebih jelas, langkah lebih banyak |
| Akses | Work center per user (opsional) | Unit per user (P260) | Setara |

### 2.2 Proses

| Aspek | ERP umum | Kita |
| --- | --- | --- |
| Pemicu | Sales Order / MRP → Planned Order → Production Order | BSTB Issue dari gudang; Perintah Produksi direncanakan (P325), **belum dibangun** |
| Routing | Milik Item / order; operasi dengan work center, waktu setup/proses | Milik Line; hanya urutan Unit (P230); tanpa waktu standar |
| Pembawa | Order (satu item jadi, satu qty) | Barang: No. Stok, No. Job (handling unit), Partai (batch) |
| Perpindahan antar operasi | Otomatis, tanpa dokumen (kecuali antar plant) | Push (satu Workstation) / BSTB (lintas) — selalu dokumen (W60) |
| Transformasi | 1 order → 1 output + co/by-product dari BoM | Grading 1 → n No. Stok baru, Job Order n → 1, Assembly (Kotak) n keping → 1 kotak, Assign/Pengerjaan 1 → 1 |
| QC | Inspection lot terpisah (QM) | Fitur Unit: QC Check Lulus / Balik (P281) |
| Rework | Rework order / operasi ulang | QC Balik + Reproses ke Unit sebelumnya (W77–W80) |
| Batch | Batch per order | Partai lahir di BSTB Penyebaran (P353) |
| Penyelesaian | Goods receipt order + settlement | Production Issue → Stock Receipt (P317, P340); Closing **belum dibangun** |

### 2.3 Input & Output

| Aspek | ERP umum | Kita |
| --- | --- | --- |
| Bahan | BoM per item, backflush atau goods issue per order | BSTB Issue bebas (tanpa BoM) kecuali BoM Packing untuk Kotak |
| Hasil | Ditetapkan BoM; selisih = varians | Bebas (hasil grading tidak diprediksi); BJL bernilai 0 (W32) |
| Satuan | Bebas per item | Gram dipakai sebagai dasar bobot nilai dan biaya (`gramsOf`, `entry_grams_*`) |
| Susut / scrap | Scrap qty + alasan per operasi | Susut tersirat (input − output); BJL-only → Beban Pemusnahan; Reject lewat BSTB Pengeluaran |
| Tenaga kerja | Jam per operasi → biaya aktivitas | Karyawan dicatat (Assign, Grading, Pengerjaan) tanpa jam dan tanpa biaya |

### 2.4 Pencatatan

| Aspek | ERP umum | Kita |
| --- | --- | --- |
| WIP | Per order (nilai) | Per bucket No. Stok · Unit · tahap · langkah · Partai · Job, gram dan nilai (`prd_balance`, `prd_ledger`) — **lebih rinci** |
| Genealogy | Batch where-used | `prd_tracking_link` per transformasi; Telusur maju/mundur — **lebih kuat** |
| Biaya konversi | Tarif aktivitas × waktu, dari routing | Standard Cost per gram per Unit, dibebankan di proses terakhir Unit (P281, P367) |
| Varians | Per order saat settlement | Satu akun global per periode (P347); Closing belum ada |
| Journal | Saat GI / GR / settlement | Per dokumen proses lewat `connect_prd_posting` (P352) — tepat waktu, rapi |
| Rencana vs aktual | Standar dalam order | Belum ada (menunggu Perintah) |

### 2.5 Kesimpulan

**Kuat:** jejak lot, WIP per lokasi barang, pemisahan nilai dari lantai produksi,
kontrak antar-aplikasi (`connect_`), workspace operator.
**Kurang:** order produksi, rencana vs aktual, BoM bahan, waktu kerja, alasan
scrap, Closing / varians, dan **aturan proses tersebar di tiap modul** (lihat §4).

---

## 3. Arti "generik" di sini

- **Routing** = urutan Unit per Line (sudah, P230).
- **1 Unit = 1 Proses**: Unit adalah work center yang mengerjakan satu jenis
  proses. Tidak ada lagi langkah di dalam Unit; urutan kerja seluruhnya di routing.
- **Perilaku proses dari katalog**, bukan dari kode per Unit: setiap jenis proses
  menyatakan aturan masukan, keluaran, No. Job, biaya dan apakah butuh Mulai/Selesai.

Catatan sejarah: P239 sudah "satu Unit satu proses" (`ref_unit.process`);
P274/P276 mengubahnya menjadi banyak langkah per Unit karena di lapangan satu
ruang (mis. Moulding) mengerjakan Grading → Job Order → Assign tanpa dokumen di
antaranya. Model generik membalik itu; argumen untuk desain sekarang ada di §5.3.

---

## 4. Katalog proses (yang perlu dibuat)

Satu modul client-safe, mis. `production-process-catalog.ts`, menggantikan aturan
yang sekarang tersebar di `production-grading.ts`, `-assign.ts`, `-work.ts`,
`-job-order.ts`, `-box.ts`, `production-master-shape.ts`:

| Proses | Masukan | Keluaran | No. Stok | No. Job | Mulai/Selesai | Biaya Unit |
| --- | --- | --- | --- | --- | --- | --- |
| Grading | Job utuh / No. Stok sebagian | n jenis | baru `<asal>-<n>` | lepas bila Unit *Lepas No. Job* | tidak | gram masuk × rate |
| Assign (pass through) | Job utuh / No. Stok sebagian | sama | tetap | tetap | tidak | gram × rate |
| Pengerjaan | Job utuh | sama | tetap | tetap | **ya** | gram × rate saat Selesai |
| Job Order (mix) | beberapa No. Stok | 1 | baru | baru + `JO_` | tidak | gram × rate (boleh 0) |
| Assembly (Kotak) | keping + bahan penolong (BoM) | 1 kotak | baru `KTK-` | tidak ada | tidak | gram keping × rate |

Kolom tambahan yang wajar di katalog: *butuh karyawan*, *boleh BJL*, *ubah satuan*.

---

## 5. Yang harus dibuat / diubah

Ukuran: **S** < 1 hari, **M** 1–3 hari, **L** > 3 hari.

### 5.1 Master

| # | Perubahan | Ukuran |
| --- | --- | --- |
| M1 | `ref_unit.process` (enum `PrdStepProcess`, tanpa langkah) menggantikan `ref_unit_step`; drop `ref_unit_step` dan `connect_ref_unit_step` + trigger copy | M |
| M2 | Pecah Unit yang punya > 1 langkah menjadi beberapa Unit (mis. UML Grading › Job Order › Assign → UMG, UMJ, UMA), urutannya masuk routing; `has_qc` hanya di Unit terakhir | S (seed) + migrasi data M |
| M3 | Form Unit: tab *Proses* hilang, satu pilihan Proses; aturan P367 (Pengerjaan pertama, Job Order bukan terakhir) pindah ke routing: validasi urutan Unit di `production-master-shape.ts` | S |
| M4 | Standard Cost tetap per Unit — artinya sekarang per proses; Unit baru dari M2 perlu rate (boleh 0) | S |
| M5 | (Opsional) langkah routing *Lanjut otomatis* untuk pasangan Unit satu Workstation, lihat §5.3 | M |

### 5.2 Buku produksi (`production-ledger.ts`)

| # | Perubahan | Ukuran |
| --- | --- | --- |
| B1 | Drop `prd_balance.unit_step_id`, `prd_ledger.unit_step_id`; kunci bucket kembali No. Stok · Unit · tahap · Partai · Job (· transit doc) | M |
| B2 | Drop `entry_grams_balance` / `entry_grams_change` (P367): gram yang dibebani = gram masukan dokumen proses itu sendiri | M |
| B3 | `destinationAfter` jadi satu aturan: hasil → QC Check bila `has_qc`, selain itu Stand By | S |
| B4 | `recordCostEntry` tanpa `isLastStep`: setiap posting proses membebankan rate Unit | S |
| B5 | `unitStepsOf`, `stepOfProcess`, `isLastStep` dihapus; `connect_prd_usage` tanpa sumber `ref_unit_step` | S |
| B6 | Tahap `Working` hanya dipakai Pengerjaan (proses ber-Mulai) | S |

### 5.3 Dokumen dan perpindahan

| # | Perubahan | Ukuran |
| --- | --- | --- |
| D1 | **Mulai Proses (`PrdTransferKind.Start`, `MPS_…`) dihapus**: dokumen proses mengambil langsung dari Persiapan; hanya Pengerjaan yang punya Mulai/Selesai | M |
| D2 | Grading, Assign, Job Order, Kotak membaca Persiapan Unit (bukan "Persiapan proses X") | S per dokumen |
| D3 | Job Order: hasil ke QC/Stand By, lalu Push ke Unit berikutnya (sekarang: ke Persiapan langkah berikutnya) | S |
| D4 | QC Balik: kembali ke Persiapan Unit yang sama (sekarang: proses pertama Unit) | S |
| D5 | Reproses tetap ke Unit sebelumnya di routing; kini bisa tepat ke proses yang salah | — |

**Konsekuensi yang harus diputuskan:** antar-Unit selalu lewat Push (W60). UML
yang tadinya tiga langkah tanpa dokumen menjadi dua Push tambahan per Job. Kasus
untuk desain sekarang: lapangan bekerja per ruang, dan dokumen di dalam ruang
adalah beban. Jalan tengah yang dipakai ERP umum (operasi dalam satu order
berpindah otomatis): **M5 *Lanjut otomatis*** — posting proses di Unit A langsung
menaruh hasil di Persiapan Unit B bila keduanya satu Workstation dan langkah
routing ditandai, dengan baris `TransferOut/In` di buku tetapi tanpa form Push.
Rekomendasi: ambil M5 bersama M1, kalau tidak model generik terasa mundur di lantai.

### 5.4 Workspace (UI)

| # | Perubahan | Ukuran |
| --- | --- | --- |
| W1 | Panel Alur Proses rata: Penerimaan · Persiapan · (Sedang Dikerjakan) · QC Check · Stand By, tanpa sub-proses | S |
| W2 | Satu aksi utama per Unit (Buat Grading / Catat Assign / Mulai Pengerjaan / Buat Job Order / Buat Kotak) dari katalog §4 | S |
| W3 | Kartu Unit dan daftar Unit menampilkan proses; urut routing per Workstation sudah ada | S |
| W4 | Laporan: Lokasi = Unit + tahap; "Persiapan Grading" → "Persiapan" (`stageText`) | S |

### 5.5 Pengujian dan dokumen

| # | Perubahan | Ukuran |
| --- | --- | --- |
| T1 | `db:reconcile`: cek gram masuk Unit (P367) dan cek langkah dihapus; cek Lanjut otomatis bila M5 | S |
| T2 | `tests/simulasi-po-sampai-finish-goods.test.ts` dan suite produksi mengikuti Unit baru | M |
| T3 | Keputusan baru di `Claude-ERP.md` §12 yang membalik P274, P276 (langkah), P281 (biaya di proses terakhir), P367 (Alur Proses bertingkat, Mulai Proses, gram masuk); `Produksi Walet (Real).md` §5 diperbarui | S |
| T4 | P367 menawarkan panel Alur Proses ke KB (jawaban B); bila sudah dipanen, versi rata perlu dicatat di sana | S |

**Data:** produksi lokal bisa direset (`db:reset-production`); Neon perlu
dicek dulu apakah ada barang di Unit multi-langkah.

### 5.6 Yang tidak berubah

Workstation, Line, routing sebagai urutan Unit, pra-partai dan partai, No. Job,
BSTB/Push, QC sebagai fitur Unit, Production Receipt / Issue, `connect_`,
`connect_prd_posting`, BJL, Standard Cost per Unit, akses Unit per user.

---

## 6. Generik lebih jauh (di luar 1 Unit = 1 Proses)

Bukan syarat, tetapi yang membedakan kita dari ERP umum:

1. **Perintah Produksi** sebagai pembawa rencana dan qty target (P325) — paling penting untuk rencana vs aktual.
2. **Satuan bobot dari Item**, bukan gram tetap: `gramsOf` → berat per satuan dasar Item.
3. **Waktu kerja** di Pengerjaan (Mulai/Selesai sudah ada) → dasar biaya aktivitas.
4. **Alasan scrap / susut** per dokumen proses.
5. **Istilah generik di kode** (partai = batch, No. Job = handling unit, BJL = by-product tanpa nilai), layar tetap memakai kata walet.
6. **Closing + varians** (W23, P347) untuk menutup siklus biaya.

---

## 7. Keputusan yang dibutuhkan

1. Jalankan 1 Unit = 1 Proses (membalik P274/P276/P367)? 
2. Kalau ya, pakai *Lanjut otomatis* (M5) antar-Unit satu Workstation?
3. Urutan terhadap Perintah Produksi (P325): sebelum atau sesudah?
