# Alur Produksi Lengkap 00 — Baca dulu: peta alur, istilah dan cerita contoh

Seri ini menjelaskan satu perjalanan penuh: **bahan keluar gudang (Stock Issue) →
masuk Unit → diproses di tiap Unit → keluar produksi → masuk gudang lagi (Stock
Receipt)**. **Satu proses satu file.** Tiap file menjawab lima hal yang sama:
konsepnya, apa yang terjadi di dalamnya (urutan langkah), tabel yang ditulis,
rumus, jurnal, dan kasus yang perlu diperhatikan.

Ditulis menurut kode per 11/12/2026 (sampai P380). Seri `Produksi/` yang lebih lama
(00–14) dibuat sebelum beberapa keputusan terakhir (Kotak menjadi Packing, Pengerjaan
menjadi Cabut, Mixing, connector `connect_`, Line pada Stock Issue, Standard Cost
menurut tanggal posting), jadi untuk alur ini **pakai seri ini**.

---

## 1. Urutan membaca

| File | Proses | Dokumen / nomor | Aplikasi |
| --- | --- | --- | --- |
| **00** | Peta, istilah, cerita contoh (file ini) | — | — |
| **01** | Stock Issue — Kirim bahan dari gudang | `BSTB_<unit>_<ddmmyy>_<NNNNN>` | ERP |
| **02** | Production Receipt — Terima di Unit | `PRC_<unit>_<ddmmyy>_<NNNNN>` | Produksi |
| **03** | Mulai Proses — masuk proses pertama Unit | `MPS_<unit>_…` | Produksi |
| **04** | No. Grading — memecah menjadi No. Stok baru | `NG_<unit>_…` | Produksi |
| **05** | Cabut — pengerjaan Single atau Team | `CBT_<unit>_…` | Produksi |
| **06** | Assign — meneruskan No. Stok yang sama | `ASG_<unit>_…` | Produksi |
| **07** | Mixing — menyatukan menjadi jenis baru | `MIX_<unit>_…` | Produksi |
| **08** | Job Order — satu hasil, satu No. Job | `JOD_<unit>_…` | Produksi |
| **09** | QC Check — Lulus, Balik, kerja ulang | `QCK_<unit>_…` | Produksi |
| **10** | Push dan BSTB — pindah Unit, partai, checkpoint | `PSH_<asal>_…` / `BST_<tujuan>_…` | Produksi |
| **11** | Packing — barang jadi dari inputnya | `PCK_<unit>_…` | Produksi |
| **12** | Production Issue — Kirim keluar produksi | `BFG_…` / `BPG_<unit>_…` | Produksi |
| **13** | Stock Receipt — Terima di gudang | `SRC/YYYY/MM/NNNN` | ERP |
| **14** | Jurnal ujung ke ujung, query dan cek | — | — |

Baca **00 lalu 01–03** dulu; tiap proses di 04–11 hanyalah cara berbeda memanggil buku
produksi yang sama (§3).

---

## 2. Peta besar

```
 ERP                                    PRODUKSI                                         ERP
 ───                                    ────────                                         ───
 stok gudang ──01 Stock Issue──► connect ──02 Production Receipt──► Persiapan Unit
 (log_stock_*)   Kirim: stok keluar,    │      Terima: No. Stok + No. Job lahir               │
                 Dr WIP / Cr Persediaan │                                                     ▼
                                        │      03 Mulai Proses ► PROSES (04–08, 11) ► QC (09) ► STAND BY
                                        │                                                     │
                                        │                              10 Push / BSTB ◄───────┤ (ke Unit berikut)
                                        │                                                     │
                                        │      12 Production Issue ◄──────────────────────────┘ (Unit terakhir / Pengeluaran)
                                        │      Kirim: Dalam Perjalanan                      
 stok gudang ◄──13 Stock Receipt──── connect_prd_issue
 Terima: stok masuk, Dr Persediaan / Cr WIP
```

Dua aplikasi (ERP dan Produksi) **tidak saling membaca tabel**. Mereka bertemu hanya
lewat tabel `connect_*` yang ditulis pengirim di transaksi miliknya (`handover.ts`,
empat pesan: `IssueSent`, `IssueReceived`, `ReceiptSent`, `ReceiptReceived`). Satu
pesan lain, `ProductionPosted`, dikirim tiap dokumen proses ke ERP agar ERP yang
menulis jurnal (§4).

### Tahap barang di dalam satu Unit

```
  Terima / Push / BSTB          Mulai Proses        proses 1 … proses terakhir            QC (bila Unit ber-QC)        Kirim
 ──────────────────────► PERSIAPAN ───────────► SEDANG DIPROSES ─────────────► QC CHECK ──── Lulus ──► STAND BY ──────────► (Unit lain)
                              ▲                  (stage Working)                    │
                              └──────────── Balik (baris sendiri, bertanda QC) ◄────┘
```

| Tahap di layar | `prd_balance.stage` | Artinya |
| --- | --- | --- |
| Persiapan | `Preparation` | sudah diterima, belum masuk proses; bahan penolong juga di sini |
| Proses *(nama proses)* | `Working` + `unit_step_id` | sedang di salah satu proses Unit |
| QC Check | `QcCheck` | proses terakhir selesai, menunggu keputusan QC |
| Stand By | `StandBy` | siap dikirim |
| Dalam Perjalanan | `InTransit` | sudah dikirim, belum diterima tujuan |

---

## 3. Istilah dan buku yang dipakai semua proses

| Istilah | Arti | Tabel |
| --- | --- | --- |
| **Bucket** | satu baris saldo: No. Stok · Unit · tahap · proses · Partai · Job · tanda QC · dokumen transit; menyimpan qty (`Decimal(18,6)`, satuan dasar) dan nilai (rupiah utuh) | `prd_balance` |
| **Ledger** | setiap perubahan bucket satu baris bertanda: `+` naik, `−` turun, beserta saldo sesudahnya; satu nomor `MP/YYYY/MM/NNNN` per posting | `prd_ledger` |
| **No. Stok** | nomor barang; satu nomor satu barang di seluruh sistem. Dua salinan identik: `log_stock_tracking` (ERP) dan `prd_tracking` (Produksi), dijaga trigger (P346) | `prd_tracking` |
| **No. Job** | satu ambilan satu No. Stok; format `<unit>_<ddmmyy>_<NNNNN>`; bergerak utuh | `prd_job` |
| **Partai** | sekumpulan No. Job yang membentuk satu partai di langkah bertanda *Buat Partai*; `P_<ddmmyy>_<NNNNN>` | `prd_partai` |
| **Cap (stamp)** | Line dan routing yang dikunci sebuah No. Stok saat Terima; diwariskan ke semua turunannya | `prd_tracking_info` |
| **Silsilah** | tiap input ke tiap output yang dibuatnya | `prd_tracking_link` |
| **Bahan penolong** | barang pembantu (kotak, stiker) yang masuk Persiapan Unit sebagai bucket `auxiliary`, dipakai proses | `prd_balance.auxiliary`, `prd_aux_use` |
| **BJL** | flag di master Item: selalu bernilai 0 tetapi ikut qty | `m_item.is_bjl` |
| **Standard Cost** | tarif per qty per Unit, versi berlaku menurut **tanggal posting** (`effective_from`) | `prd_rate_version(_line)` |

### Satu aturan nilai untuk semua proses (P370, P377)

Setiap dokumen hanya memutuskan **apa itu satu pool**; pembagiannya sama (`shareModal`):

```
modal = nilai bahan + tarif Unit + bahan penolong
modal dibagi ke hasil non-BJL menurut qty (sisa rupiah ke sisa pecahan terbesar)
hasil BJL = 0; bila tidak ada hasil non-BJL, seluruh modal menjadi scrap
```

**Tarif Unit dibebankan sekali, di proses pertama Unit**: `round(qty yang masuk
proses itu × tarif)`. Proses berikutnya di Unit yang sama tidak membebankan lagi.

**Mengambil dari bucket** (`release`): `round(V × q ÷ Q)`; bila `q = Q` diambil `V` utuh,
sehingga bucket selalu berakhir 0 / 0 dan tidak ada rupiah nyasar.

---

## 4. Dari mana jurnal produksi datang

Layar Produksi **tidak menampilkan harga atau jurnal** (P275). Dokumen proses tidak
menulis jurnal sendiri; ia mengirim `ProductionPosted` ke ERP (`production-posting.ts`):

| Isi pesan | Arti |
| --- | --- |
| `moves` | per barang: nilai WIP yang bertambah (+) atau berkurang (−) |
| `costs` | tarif Unit yang dibebankan (qty × tarif) |
| `scrap` | nilai tanpa penerima (semua hasil BJL) |

ERP menjurnal **neto per akun**: akun WIP tiap barang (dari Kategori Item, tanpa
fallback) `+= moves`; **Biaya Produksi Dibebankan** dikredit sebesar Σ tarif; **Beban
Pemusnahan Produksi** didebit sebesar scrap. Akun bernilai neto 0 dibuang; bila tak ada
baris tersisa, **tidak ada jurnal**. Jadi pindah nilai antar barang yang akun WIP-nya
sama tidak membuat jurnal — hanya tarif dan scrap yang muncul. Pesannya disimpan di
`connect_prd_posting`, `connect_prd_posting_move`, `connect_prd_posting_cost`.

Dua dokumen di luar jalur itu menjurnal sendiri: **Stock Issue** (Dr WIP / Cr
Persediaan) dan **Stock Receipt** (Dr Persediaan / Cr WIP).

---

## 5. Cerita contoh yang dipakai di semua file

> **Catatan jujur:** angka di bawah dihitung dengan rumus yang sama dengan kode
> (`shareByWeight`, pembulatan setengah ke atas), bukan hasil menjalankan database.
> Routingnya **ringkas** agar cerita pendek; routing sebenarnya (REG-1) punya Unit lain di
> antaranya (UPW, UC1, USR, UDA, UDB, UWP, UBC) yang mekanismenya sama. Semua barang
> memakai **satu akun WIP** (Kategori Item menunjuk akun yang sama, seperti bagan akun
> awal), sehingga jurnal hanya menampakkan tarif dan scrap.

**Routing contoh** (satu Line, satu routing aktif):

| Urut | Unit | Workstation | Proses | QC | Tarif / qty | Buat Partai |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | UGH Grading Halus | BB + PPIC | Grading | ya | 100 | |
| 2 | UPC Pre Cleaning | BB + PPIC | Assign | ya | 50 | |
| 3 | UPY Penyebaran | BB + PPIC | Grading | tidak | 30 | **ya** |
| 4 | UCL Cleaning | CL | Cabut | ya | 200 | |
| 5 | UML Moulding | ML | Mixing → Job Order | ya | 150 | |
| 6 | UP5 Packing 95 | WP | Packing | tidak | 400 | |

Satu Workstation → **Push**; beda Workstation → **BSTB** (file 10). Satuan dasar
barang mentah gram; kotak dalam pcs.

**Awal:** gudang Bahan Baku memegang Sarang Mentah (SM) lot **STK-0001**; kolam nilai
SM seluruh perusahaan **Q = 2.000 g, V = Rp 24.000.000** (rata-rata Rp 12.000/g). Bahan
penolong Kotak Kosong (BOX): kolam **Q = 100 pcs, V = Rp 200.000** (Rp 2.000/pcs).

**Jalan cerita** (semua 08/12/2026, kecuali Terima gudang 09/12/2026):

| # | File | Dokumen | Yang terjadi | Qty | Nilai (Rp) |
| --- | --- | --- | --- | --- | --- |
| 1 | 01 | `BSTB_UGH_081226_00001` | SM keluar gudang ke UGH, Dr WIP / Cr Persediaan | 1.000 g | 12.000.000 |
| 1b | 01 | `BSTB_UP5_081226_00001` | BOX keluar ke UP5 (bahan penolong) | 5 pcs | 10.000 |
| 2 | 02 | `PRC_UGH_081226_00001` | Terima di UGH; lahir **Job UGH_081226_00001** | 1.000 g | 12.000.000 |
| 3 | 03 | `MPS_UGH_081226_00001` | Job masuk proses Grading | 1.000 g | 12.000.000 |
| 4 | 04 | `NG_UGH_081226_00001` | tarif 1.000 × 100 = 100.000; hasil **STK-0001-1** (SH-A) 600 g, **-2** (SH-B) 300 g, **-3** (SH-BJL) 50 g | 950 g | 12.100.000 |
| 5 | 09 | `QCK_UGH_081226_00001` | ketiganya Lulus → Stand By | | |
| 6 | 10 | `PSH_UGH_081226_00001` | hanya SH-A pindah ke UPC; lahir **Job UGH_081226_00002** | 600 g | 8.066.667 |
| 7 | 03/06 | `MPS_UPC_…`, `ASG_UPC_081226_00001` | tarif 600 × 50 = 30.000 | 600 g | 8.096.667 |
| 8 | 09/10 | `QCK_UPC_…`, `PSH_UPC_081226_00001` | Lulus, Push ke UPY | 600 g | 8.096.667 |
| 9 | 03/04 | `MPS_UPY_…`, `NG_UPY_081226_00001` | tarif 600 × 30 = 18.000; hasil **STK-0001-1-1** (MK) 400 g, **-1-2** (SG) 150 g | 550 g | 8.114.667 |
| 10 | 10 | `BST_UCL_081226_00001` | BSTB Penyebaran; Terima membentuk **partai P_081226_00001**; Job UPY_081226_00001 (MK), _00002 (SG) | 550 g | 8.114.667 |
| 11 | 03/05 | `MPS_UCL_…`, `CBT_UCL_081226_00001` | Cabut Single; tarif 400×200 = 80.000 dan 150×200 = 30.000 | 550 g | 8.224.667 |
| 12 | 09/10 | `QCK_UCL_…`, `BST_UML_081226_00001` | Lulus, BSTB ke UML | 550 g | 8.224.667 |
| 13 | 03/07 | `MPS_UML_…`, `MIX_UML_081226_00001` | tarif 550 × 150 = 82.500; hasil **STK-0001-1-1-1** (MIX-1) 540 g | 540 g | 8.307.167 |
| 14 | 08 | `JOD_UML_081226_00001` | Job Order: **STK-0001-1-1-1-1** (CTK-1) 540 g, Job UML_081226_00001, JO_UML_081226_00001 | 540 g | 8.307.167 |
| 15 | 09/10 | `QCK_UML_…`, `BST_UP5_081226_00001` | Lulus, BSTB ke UP5 | 540 g | 8.307.167 |
| 16 | 03/11 | `MPS_UP5_…`, `PCK_UP5_081226_00001` | tarif 540 × 400 = 216.000 + BOX 10.000; **PCK-081226-001** (KTK-95) | 5 pcs | 8.533.167 |
| 17 | 12 | `BFG_UP5_081226_00001` | Kirim ke Gudang Finish Goods | 5 pcs | 8.533.167 |
| 18 | 13 | `SRC/2026/12/0001` | Terima; Dr Persediaan / Cr WIP | 5 pcs | 8.533.167 |

SH-B (300 g, Rp 4.033.333) dan SH-BJL (50 g, Rp 0) **tetap di Stand By UGH** sepanjang
cerita; file 09 dan 12 memakainya untuk kasus Balik dan BSTB Pengeluaran.

**Cek besar cerita** (dipakai lagi di file 14):

```
masuk WIP   : 12.000.000 + 10.000                         = 12.010.000
tarif Unit  : 100.000 + 30.000 + 18.000 + 80.000 + 30.000
              + 82.500 + 216.000                           =    556.500
                                                             ───────────
                                                             12.566.500
keluar WIP  : kotak ke gudang 8.533.167 + SH-B tertinggal 4.033.333 = 12.566.500  ✔
```

---

## 6. Hal yang berlaku di semua proses

| Hal | Aturan |
| --- | --- |
| **Periode** | tiap posting memegang periode (`holdProductionPeriod`): tahun buku harus terbuka, periode tidak Terkunci / Closed, belum ditutup biayanya; kalau tidak ditolak |
| **Satu transaksi** | dokumen menulis semua bucket, ledger, silsilah, dan pesan ke ERP dalam satu transaksi database; gagal di tengah = tidak ada yang tertulis |
| **Status dokumen** | dokumen *Hasil* (Grading, Assign, Mixing, QC, Packing): Draft → Posting → Diposting, Batalkan hanya Draft dengan alasan. Dokumen *Kerja* (Cabut, Job Order): Mulai → Selesai per baris, tanpa Draft |
| **Satu dokumen satu partai** | hampir semua proses; pengecualian: sesudah checkpoint terakhir (file 10) dan Packing (partai boleh campur) |
| **Satu Line** | barang dua Line tidak boleh dicampur dalam satu dokumen (`ONE_LINE`) |
| **Job utuh** | satu No. Job selalu diambil utuh; No. Stok tanpa Job boleh sebagian |
| **Empat desimal** | qty yang diketik paling banyak 4 desimal; hasil hitung memakai 6 |
| **Hak Unit** | pengguna hanya membuka Unit miliknya (`prd_user_unit`, izin `PRODUCTION_UNIT_ALL` membuka semua) |
| **Tanpa pembatalan setelah posting** | koreksi lewat dokumen lain: Balik QC, BSTB Pengeluaran, Reproses (belum ada) |
