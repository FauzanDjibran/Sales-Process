# Workspace Unit — Alur Proses (rencana)

> Status: **usulan putaran 4, menunggu user** (03/12/2026). Belum ada yang
> dibangun. Putaran 1 dijawab di §1.1, putaran 2 dan 3 di §6.
> Mockup layar: `Workspace-Alur-Proses-Mockup.html`.

## 1. Yang diminta

Layar Unit memakai **panel Alur Proses di kiri** (bukan tab), dan tahap di
dalam Unit menjadi **Penerimaan → Persiapan → Proses → QC → Stand By**:

- **Penerimaan** — bukan saldo: Stock Issue dan BSTB yang menunggu Terima.
- **Persiapan** — barang sudah di Unit, belum dikerjakan; **satu per Unit**.
- **Proses** — satu bagian per proses Unit (`ref_unit_step`), menampilkan saldo
  produksi barang di proses itu.
- **QC Check** (bila ada), lalu **Stand By**.

### 1.1 Jawaban user putaran 1

| | Jawaban |
| --- | --- |
| Persiapan → Proses | pakai **`prd_transfer`**, bukan tabel baru |
| Biaya | **dibebankan di proses terakhir**, tetapi **qty pengalinya qty saat masuk Proses** (Moulding: 3 proses, biaya di Assign, dikali gram saat masuk Grading) |
| In Transit | **tidak** ditampilkan dulu |
| Saldo produksi | **direset**. *Saat dibangun 03/12/2026 reset ditolak (stok lokal walet sudah dikirim ke customer), maka migrasi `workspace_alur_proses` mengonversi saldo di tempat: Persiapan proses pertama → Persiapan Unit, Persiapan proses berikutnya → Proses itu (Working), gram masuk = gramnya.* |
| Baris tabel | **satu baris per No. Job**, seperti sekarang (W111 / P263) |
| Pengerjaan | tetap dengan caranya (Mulai / Selesai, P282); **dari Persiapan ke Pengerjaan adalah Mulai Kerja itu sendiri**, bukan aksi terpisah |

## 2. Desain

### 2.1 Tahap di buku produksi

`PrdStage` tetap lima nilai; **hanya aturan `unit_step_id` yang dibalik**:

| Tahap | `unit_step_id` | Arti baru |
| --- | --- | --- |
| `Preparation` | **kosong** (sekarang wajib) | Persiapan Unit |
| `Working` | **wajib** | barang di proses itu (Pengerjaan: *Sedang Dikerjakan*) |
| `QcCheck`, `StandBy`, `InTransit` | kosong | tidak berubah |

Yang ikut berubah:

- `destinationAfter`: hasil proses ke-n → **Working proses ke-(n+1)**, proses
  terakhir → QC Check / Stand By. Tanpa Persiapan dan tanpa Mulai Proses di
  antara proses satu Unit.
- Terima Production Receipt, Push, Terima BSTB / BSTB Penyebaran → **Persiapan
  Unit**.
- Dokumen proses (No. Grading, Job Order, Assign, Kotak) mengambil dari
  **Working** prosesnya, bukan dari Persiapan.
- QC Balik → Persiapan Unit (asumsi, Q1).

### 2.2 Mulai Proses = `prd_transfer` jenis baru

`PrdTransferKind` mendapat **`Start`** (*Mulai Proses*): `from_unit_id =
to_unit_id`, langsung `Received` seperti Push, tanpa journal dan tanpa biaya.
Mengambil dari Persiapan ke **Working proses pertama** Unit. Job selalu utuh
(W96); No. Stok tanpa Job boleh sebagian dan tiap ambilan diberi **No. Job
baru** seperti Push (W31, jawaban Q2). Tidak ada Batal Mulai Proses: barang
kembali ke Persiapan hanya lewat QC Balik (Q4). Nomor `MPS_<unit>_<ddmmyy>_<NNNNN>` (W11). Izin dan form Push yang
ada dipakai (`PRODUCTION_TRANSFER_CREATE`, `InputBar`); register *Push dan BSTB*
mendapat filter jenis. Satu-satunya penambahan skema di sini: nilai enum.

**Unit yang proses pertamanya Pengerjaan** (UCL) tidak memakai Mulai Proses:
*Mulai Kerja* mengambil langsung dari Persiapan Unit ke Working langkah
Pengerjaan (= *Sedang Dikerjakan*). *Batal Mulai* dihapus (Q6). Agar
tidak butuh tahap baru, **Pengerjaan hanya boleh menjadi proses pertama Unit**:
dicek di form Unit dan di `unitStepsProblem`; seed sekarang sudah begitu
(UCL = Pengerjaan + QC).

### 2.3 Biaya: qty masuk, dibebankan di akhir

Bucket produksi membawa **qty masuk** (`entry_grams`, gram), takaran kedua yang
bergerak persis seperti nilai:

- Diisi saat barang masuk Proses (Mulai Proses / Mulai Kerja): `entry_grams` =
  qty yang dipindah.
- Ambilan sebagian melepas `round(E × q ÷ Q)` (6 desimal), habis = seluruh E —
  aturan P114 untuk nilai.
- Transformasi (Grading, Job Order) meneruskan E input ke outputnya: Grading
  dibagi menurut gram output **non-BJL** seperti nilai (Q3), Job Order
  menjumlahkannya.
- **Proses terakhir** membebankan `round(E dikonsumsi × rate Unit)` lewat
  `chargeUnit` (yang sekarang dipanggil dengan gram dikonsumsi), lalu output
  ber-E 0. Rate tetap yang terkunci per No. Stok / partai (P353).
- Unit satu proses (UGH, UPC, Assign, Kotak): E = gram yang dikonsumsi, jadi
  angkanya sama dengan sekarang.
- QC Balik membayar lagi saat masuk Proses berikutnya (rework, P281).

Skema: `prd_balance.entry_grams_balance`, `prd_ledger.entry_grams_change`
(`Decimal(18,6)`, default 0). `db:reconcile`: E bucket = Σ barisnya, dan
**E > 0 hanya di Working**.

### 2.4 Layar Unit

- Kiri: kartu **Alur Proses** (§6.2): *Penerimaan* · *Persiapan* · *Proses*
  (proses Unit bersarang di bawahnya) · *QC Check* (bila ada) · *Stand By*.
  Tiap node hanya nama dan lencana jumlah baris. Node terpilih di `?tab=`
  (sudah ada, P286).
- Kanan: **tabel Workspace yang ada sekarang, tidak berubah** — baris per
  No. Job, *lihat isi*, tanpa harga (P275), Pager; Persiapan mendapat centang
  untuk Mulai Proses. Gram Masuk tidak ditampilkan.
- Aksi header per node: Persiapan → **Mulai Proses** (UCL: *Mulai Kerja*);
  Grading → *Buat Grading*; Job Order → *Buat Job Order*; Assign → *Catat
  Assign*; Pengerjaan → *Selesaikan*; Assembly → *Buat Kotak*;
  QC → *QC Check*; Stand By → *Kirim*. BSTB Pengeluaran netral di kiri, dari
  Persiapan dan Stand By (P304).
- **Kartu daftar Unit menjadi kartu informasi, tanpa angka per tahap** (user
  03/12/2026): kode + nama, Workstation; urutan prosesnya
  (*Grading › Job Order › Assign › QC*), tanpa Dari / Ke; tanda Line atau *Sebelum Partai*,
  checkpoint, lahir partai, Reproses. Pengelompokan per Workstation dan tab
  Line tetap. `unitStageTotals` tidak lagi dibaca daftar Unit (Q9).
- Laporan (P366): Lokasi *Persiapan* atau *Proses <proses>*.

## 3. Langkah bangun

| # | Langkah | File utama |
| --- | --- | --- |
| 1 | migrasi yang mengonversi saldo (bukan reset, lihat §1.1): enum `Start`, `entry_grams_*`; buku: aturan `unit_step_id`, `destinationAfter`, Terima / Push / BSTB / QC Balik ke Persiapan, E dibawa di take / produce / transfer; `db:reconcile` | `production-ledger.ts`, `production-receipt.ts`, `production-transfer.ts`, `production-qc.ts`, DBML |
| 2 | Mulai Proses lewat `prd_transfer` `Start`; Mulai Kerja dari Persiapan; aturan Pengerjaan proses pertama | `production-transfer*.ts`, `production-work.ts`, `production-master-shape.ts` |
| 3 | Dokumen proses membaca Working; `chargeUnit` dikali E | grading, job-order, assign, box |
| 4 | Layar Alur Proses dan kartu Unit | `unit-board.tsx`, `unit-cards.tsx`, `production-workspace.ts`, additions CSS |
| 5 | Lokasi di laporan, tes (termasuk `simulasi-po-sampai-finish-goods`), `Produksi Walet (Real).md`, P-baru, `Script Penjelasan/Produksi`, `db:map` | — |

## 4. Tidak berubah

Production Receipt, Push, BSTB, QC per baris, Stand By, Kirim, BSTB ke Finish
Goods, BSTB Pengeluaran, Standard Cost per Unit (P281), journal lewat
`ProductionPosted` (P318), layar tanpa harga (P275).

## 5. Risiko

- Semua dokumen proses berubah sumber tahap — tes yang ada akan gagal sampai
  langkah 3 selesai; langkah 1–3 sebaiknya satu commit.
- Rework yang balik ke Persiapan lalu Mulai Proses lagi tetap membayar dua kali
  (perilaku sekarang, belum dikonfirmasi user sejak P281).

## 6. Jawaban user putaran 2 (03/12/2026)

| # | Jawaban | Akibat di rencana |
| --- | --- | --- |
| Q1 | QC Balik → **Persiapan** | seperti §2.1 |
| Q2 | **Ya**: No. Stok tanpa Job boleh diambil sebagian, dan tiap ambilan mendapat **No. Job baru** seperti Push (W31) | §2.2 diubah: Mulai Proses memberi No. Job per ambilan |
| Q3 | Anggap **tidak semua output BJL**; nilai (dan E) hanya dibagi ke output **non-BJL**, BJL tetap jadi stok bernilai 0 | E mengikuti nilai (§2.3); kasus semua output BJL tidak dibahas sekarang, aturan lama (Beban Pemusnahan) dibiarkan |
| Q4 | Barang yang sudah masuk Proses **kembali ke Persiapan hanya lewat QC Balik** | tidak ada Batal Mulai Proses |
| Q5 | Buat **desain baru panel kiri** yang bisa menjadi konvensi; visualisasikan dulu | mockup: `Workspace-Alur-Proses-Mockup.html` (artifact *Workspace Unit — Alur Proses*) |

### 6.1 Jawaban user putaran 3 (03/12/2026)

| # | Jawaban |
| --- | --- |
| Q6 | **Hanya QC Balik** yang mengembalikan ke Persiapan: **Batal Mulai Pengerjaan (P282) dihapus** |
| Q7 | Panel: tahap besar saja (**Penerimaan · Persiapan · Proses · QC Check · Stand By**), proses Unit bersarang di bawah *Proses*; **tanpa teks keterangan** di bawah nama; **Gram Masuk tidak ditampilkan**; **tabel kanan sama dengan tabel Workspace sekarang** |
| Q8 | **Masuk KB sebagai pola baru** (jawaban **B**) |

Akibat di rencana: langkah 2 juga menghapus *Batal Mulai* dari Workspace,
`moveWork` (`cancel`) dan halaman Pengerjaan; `entry_grams` tetap disimpan dan
dipakai biaya, hanya tidak tampil. Langkah 6 baru: mengajukan pola ini ke
`design-convention` di KB lewat protokol (versi, changelog, `REGISTRY.md`,
baris adopsi di `KNOWLEDGE.md`).

### 6.1a Masih terbuka

| # | Pertanyaan | Asumsi |
| --- | --- | --- |
| Q9 | Kartu Unit tanpa angka sama sekali, atau tetap satu penanda kecil bila ada barang menunggu di QC / Stand By (agar supervisor tahu Unit mana yang perlu didatangi)? | tanpa angka sama sekali |
| Q10 | Isi kartu: Workstation, urutan proses, tanda — tanpa Dari / Ke (user 03/12/2026) | dijawab |

### 6.2 Konvensi panel *Alur Proses* (untuk KB)

- **Kapan:** satu objek (Unit, gudang, dokumen berlangkah) yang isinya berpindah
  melalui tahap berurutan, dan pengguna bekerja per tahap. Bukan pengganti tab
  form (P38) atau menu.
- **Bentuk:** kartu kiri 220 px (lipat 64 px: titik + angka), judul *Alur …*
  dengan tombol lipat. Node tahap berurutan disambung garis vertikal; tahap
  yang punya langkah sendiri menampilkan langkahnya bersarang di bawahnya
  (titik lebih kecil, bernomor), dan node induknya hanya judul dengan jumlah
  gabungan, tidak bisa dipilih. Tiap node: titik (ikon atau nomor), **nama
  saja**, lencana jumlah baris. Node berisi: titik bergaris brand; terpilih:
  latar `--accent-50`, titik terisi brand, lencana brand.
- **Kanan:** satu kartu dengan tabel tahap terpilih **apa adanya** (toolbar,
  tabel, Pager — bentuk tabel tidak ikut berubah karena panel). **Aksi utama
  tahap di `.ph-act`** header halaman. Tahap terpilih di URL (`?tab=`).
- **Keyboard:** node adalah tombol; Tab / Enter; lipat lewat tombol berlabel.
- **Sempit (< 900 px):** panel di atas tabel, lebar penuh.
