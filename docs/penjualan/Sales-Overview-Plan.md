# Rencana Kartu Ringkasan, Daftar dan Tampilan Baris — Penjualan

> **Status: usulan, menunggu user. Belum ada yang dibangun.**
> Tampilan saja: tanpa kolom database baru, tanpa perubahan angka, posting atau izin.
> Ruang lingkup pertama: menu **Penjualan** (Customer Order, Sales Order, Delivery Order,
> Sales Return, Pengajuan Perizinan), dengan Delivery Note `sales_delivery` sebagai opsi (§4.6).
> Dokumen Finance sisi penjualan (Uang Muka, Invoice, Credit Note) menyusul di rencana sendiri.

## 0. Tujuan

User melihat **keadaan operasional** sebelum membuat atau membuka dokumen: barang apa yang
masih harus dijadwalkan, dikirim, diterima kembali atau ditagih, dan mana yang terlambat
atau mendekati tanggal kirim. **Bukan status persetujuan**: tidak ada kartu atau tanda
Draft, Diajukan, Menunggu Persetujuan, Pra-SO, atau "menunggu n hari" (user, 26/11/2026).
Status tetap terbaca di kolom Status dan filternya, seperti sekarang.

Contoh pola yang dimaksud: di Purchase Order, kartu **"Purchase Request Open: 12 dokumen,
37 baris belum di-PO"** — antrean dokumen sumber yang menunggu menu ini.

| Permukaan | Di mana | Menjawab |
| --- | --- | --- |
| **A. Kartu ringkasan** | di atas register (`.kpis`, DC §4.1) | "Ada berapa barang / dokumen yang harus diproses, dan yang mana?" |
| **B. Baris daftar** | kolom dan tanda di `DocumentRegister` | "Seberapa jauh dokumen ini terpenuhi, dan apakah mendesak?" |
| **C. Halaman dokumen** | kartu ringkasan pemenuhan + tampilan baris saat dibaca | "Apa yang masih tersisa dari dokumen ini?" |

## 1. Referensi ERP mainstream

| ERP | Pola yang diambil |
| --- | --- |
| **SAP S/4HANA Fiori** (*Create Purchase Order – Assign Requisitions*, *Sales Order Fulfillment*, *Create Outbound Deliveries*) | Kartu menghitung antrean kerja: *requisitions to be assigned*, *sales orders due for delivery*, *overdue*. Klik kartu = daftar tersaring |
| **Microsoft Dynamics 365 Business Central** (Role Center *cues*) | Ubin operasional: *Ready to Ship*, *Partially Shipped*, *Delayed*, *Shipped Not Invoiced*; berwarna di atas ambang |
| **Odoo Sales / Inventory** | Tag per baris **Delivery Status** dan **Invoice Status**; kartu gudang *To Process*, *Late*, *Back Orders*; tanggal komitmen merah bila lewat |
| **Oracle NetSuite** | Portlet *Reminders*: *Orders to Fulfill*, *Orders to Bill*, *Items to Receive* |
| **ERPNext** | Kolom **% Delivered** dan **% Billed**; filter cepat *To Deliver*, *To Bill*; tanggal kirim lewat ditandai merah |
| **Accurate / Jurnal** | Kolom "Sisa" pada daftar pesanan, status *Sebagian Diproses* |

Yang **tidak** diambil: dashboard grafik (P309), aksi massal (DC §5.3), tombol yang langsung
membuat dokumen berikutnya (T1, P308), kartu atau tanda persetujuan (user).

## 2. Prinsip

- **S1 — Kartu menghitung barang atau dokumen yang harus diproses.** Tiga jenis, dalam urutan ini:
  1. **Antrean masuk** — dokumen sumber yang menunggu dijadikan dokumen menu ini
     (Sales Order ← baris Customer Order belum dijadwalkan).
  2. **Pemenuhan sendiri** — dokumen menu ini yang belum selesai: terlambat, jatuh tempo kirim
     dekat, terpenuhi sebagian.
  3. **Antrean keluar** — yang sudah selesai di sini dan menunggu langkah berikutnya
     (barang terkirim belum ditagih).
  Kartu adalah tombol yang **menyaring daftar** (DC §4.1); untuk antrean masuk yang isinya
  dokumen lain, kartu membuka **Rincian** (dialog daftar baris sumber, tautan ke dokumennya).
  Maksimal 4 kartu per register.
- **S2 — Satu kosakata tanda** (§3), satu modul client-safe yang menghitungnya, satu komponen
  yang menggambarnya. Warna dari kelas tone yang ada (D9).
- **S3 — Dihitung dari angka yang sudah tersimpan** (`qty`, `delivered_qty`, `received_qty`,
  `delivery_date`). Angka dokumen lain disusun halaman dari modul pemiliknya (§3.1 Claude-ERP).
- **S4 — Dokumen menampilkan angkanya sendiri** (DC §4.3). Ringkasan pemenuhan memuat
  **kuantitas** dan tautan dokumen terkait, bukan nilai uang dokumen lain.
- **S5 — Biaya baca tetap**: satu query berkelompok per register, bukan per baris (P102).
- **S6 — Kuantitas dan jumlah dokumen dulu**; nilai uang hanya pada kartu yang soal uang
  (Siap Ditagih, Biaya Belum Dibayar), per currency (P273).

## 3. Kosakata tanda

| Tanda | Aturan | Tone |
| --- | --- | --- |
| **Terlambat n hari** | tanggal kirim < hari ini, sisa > 0 | `t-bad` |
| **Hari ini** | tanggal kirim = hari ini, sisa > 0 | `t-warn` |
| **H-n** | 0 < tanggal kirim − hari ini ≤ ambang (usul **3 hari**) | `t-warn` |
| **Belum / Sebagian n% / Selesai** (dijadwalkan, dikirim, diterima, ditagih) | sisa = qty / 0 < sisa < qty / sisa 0 | muted / `t-info` / `t-ok` |
| **Sedang diproses gudang** | ada Delivery Note atau Receipt Note Draft memegang kuantitasnya | `t-vio` |
| **Selisih realisasi** | Perizinan: realisasi ≠ estimasi | `t-info` |

Tag tipis (pekat hanya status, UI-UX 1.4), di samping sel yang dibicarakannya; angka tepat di tooltip.

## 4. Per menu

### 4.1 Customer Order

**A. Kartu**
| Kartu | Jenis | Isi | Aksi |
| --- | --- | --- | --- |
| Belum Dijadwalkan | pemenuhan | CO Open dengan qty belum masuk Sales Order: n CO, n baris | saring |
| Kirim Terlambat | pemenuhan | CO yang punya Sales Order lewat Tgl Kirim dan belum terkirim | saring |
| Terkirim Sebagian | pemenuhan | 0 < terkirim < qty | saring |
| Siap Ditagih | keluar | baris Delivery Note posted belum ditagih: n CO, nilai per currency | saring |

**B. Baris** — kolom **Dijadwalkan**, **Kirim** dan **Tagih** (tag Belum / Sebagian n% / Selesai,
gaya Odoo / ERPNext) dan **Kirim Berikutnya**: Tgl Kirim Sales Order terdekat yang belum
selesai, dengan tanda H-n / Terlambat.

**C. Dokumen** — kartu **Ringkasan Pemenuhan**: Qty Pesanan · Dijadwalkan · Terkirim ·
Ditagih · Diretur, bar tipis per tahap; tautan Sales Order, Delivery Note, Invoice, Uang Muka.

### 4.2 Sales Order

**A. Kartu**
| Kartu | Jenis | Isi | Aksi |
| --- | --- | --- | --- |
| Customer Order Belum Dijadwalkan | masuk | baris CO Open dengan sisa belum di-SO: n CO, n baris | Rincian |
| Kirim ≤ 7 Hari Belum di-DO | pemenuhan | SO Open, Tgl Kirim ≤ hari ini + 7, qty belum di-DO | saring |
| Terlambat | pemenuhan | Tgl Kirim lewat, sisa kirim > 0 | saring |
| Terkirim Sebagian | pemenuhan | 0 < terkirim < qty | saring |

**B. Baris** — **Tgl Kirim** bertanda Terlambat / Hari ini / H-n; kolom **Kirim**: Belum DO /
DO n% / Terkirim n%. Urutan bawaan: Terlambat dulu, lalu Tgl Kirim terdekat (OD-5).

**C. Dokumen** — Qty SO · Di-DO · Terkirim · Sisa; "n hari lagi" atau "terlambat n hari";
tautan Delivery Order.

### 4.3 Delivery Order

**A. Kartu**
| Kartu | Jenis | Isi | Aksi |
| --- | --- | --- | --- |
| Sales Order Belum di-DO | masuk | baris SO Open dengan sisa belum di-DO: n SO, Tgl Kirim terdekat | Rincian |
| Kirim Hari Ini / Besok | pemenuhan | DO Diterbitkan, Tgl Kirim ≤ besok, sisa > 0 | saring |
| Terlambat | pemenuhan | Tgl Kirim lewat, sisa > 0 | saring |
| Terkirim Sebagian | pemenuhan | 0 < terkirim < qty | saring |

**B. Baris** — Tgl Kirim bertanda; Gudang; **Kirim** n%; tag **Sedang diproses gudang**.

**C. Dokumen** — Qty DO · Terkirim · Sisa; tautan Delivery Note.

### 4.4 Sales Return

**A. Kartu**
| Kartu | Jenis | Isi | Aksi |
| --- | --- | --- | --- |
| Menunggu Barang Kembali | pemenuhan | retur Open, diterima < qty: n retur, qty | saring |
| Diterima Sebagian | pemenuhan | 0 < diterima < qty | saring |
| Perlu Credit Note | keluar | barang kembali atas baris yang sudah ditagih, belum dikredit | saring |

**B. Baris** — **Terima** (Belum / Sebagian / Selesai), **Credit Note** (*Tidak perlu* — belum
ditagih (P291) / *Perlu* / *Sudah*), Alasan, tag **Sedang diproses gudang**.

**C. Dokumen** — Qty Retur · Diterima · Dikredit; tautan Receipt Note dan Credit Note.

### 4.5 Pengajuan Perizinan

**A. Kartu**: Belum Direalisasi (n pengajuan, estimasi) · Siap Ditagih (Terealisasi tanpa
Invoice Perizinan) · Biaya Belum Dibayar (realisasi DPP − biaya dibayar) · Uang Muka Belum Lunas.

**B. Baris** — Realisasi dengan tanda **Selisih realisasi**; tag **Uang Muka** dan **Biaya** n%.

**C. Dokumen** — Estimasi · Realisasi · Uang Muka · Biaya dibayar · Ditagih, tautan.

### 4.6 Delivery Note `sales_delivery` (opsi — menu Persediaan)

Kartu: **Delivery Order Belum Dikirim** (masuk: DO Diterbitkan dengan sisa, Tgl Kirim terdekat,
Rincian) · Kirim Hari Ini · Lot Belum Lengkap (Draft yang belum bisa diposting, P95) ·
**Belum Ditagih** (keluar). Baris: tag Ditagih Belum / Sebagian / Sudah.

## 5. Data dan bentuk teknis

| Kebutuhan | Dari mana |
| --- | --- |
| Terkirim, diterima | `delivered_qty` / `received_qty` di baris dokumen sendiri |
| Antrean masuk (sisa CO belum di-SO, sisa SO belum di-DO) | modul sumber, fungsi berkelompok |
| Ditagih | modul invoice (`invoiceSourceLines`), disusun halaman |
| Credit Note perlu / sudah | modul Credit Note, disusun halaman |
| Hari ini | `todayIso()` |

Bagian bersama:
1. `DocumentRegister` mendapat prop **`tiles`**, memakai `KpiTile` yang ada; kartu menulis
   filter ke URL, atau membuka dialog **Rincian** untuk antrean masuk.
2. `sales-signals.ts` (client-safe, dengan tes): `deliverySignal`, `progressState`; ambang konstanta.
3. `SignalTag` — satu tag dengan tooltip angka.
4. `FulfilmentCard` — ringkasan pemenuhan di halaman dokumen.

## 6. Langkah

| # | Isi |
| --- | --- |
| 1 | Bagian bersama §5 |
| 2 | Sales Order dan Delivery Order (antrean dan tanggal kirim) |
| 3 | Customer Order |
| 4 | Sales Return |
| 5 | Pengajuan Perizinan |
| 6 | Kartu Ringkasan Pemenuhan di halaman dokumen |
| 7 | Tampilan baris saat dibaca (OD-1) |
| 8 | (opsi) Delivery Note |
| 9 | Pola yang sama untuk Pembelian (PO ← Purchase Request Open, Receipt Note ← PO belum diterima) |

Tiap langkah: `npm run build`, `lint`, `test`, dicek di browser dan dengan `ui-audit`.

## 7. Keputusan terbuka

| # | Pertanyaan | Usul |
| --- | --- | --- |
| **OD-1** | Saat dokumen dibaca, boleh baris mendapat satu kolom **Pemenuhan** (bar kecil, angka di tooltip)? DC §8.8 dan P81 / P82: baris hanya memuat yang dikerjakan user | Ya, hanya saat dibaca; perlu cek deviasi KB (A/B/C/D) sebelum dibangun |
| **OD-2** | Rincian antrean masuk menaut ke dokumen sumber saja, tanpa tombol membuat dokumen baru (T1)? | Ya |
| **OD-3** | Ambang H-n: konstanta atau System Default? | Konstanta 3 hari dulu |
| **OD-4** | Delivery Note masuk rencana ini? | Ya, langkah 8 |
| **OD-5** | Urutan bawaan Sales Order dan Delivery Order menurut kedesakan? DC §5.5 *Variation* | Ya; register lain tetap tanggal |
| **OD-6** | Kartu memuat nilai uang? | Hanya yang soal uang (Siap Ditagih, Biaya), per currency |
| **OD-7** | Kapan dibangun (memori: kenyamanan setelah proses selesai) | User menentukan |
