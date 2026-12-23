# Kartu Kerja — Purchase Request, Purchase Order, Receipt Note

> **P414 (23/12/2026):** kartu yang menyaring menurut tanggal (*Dibutuhkan ≤ 7 Hari*, *Terlambat
> Datang*, *Datang ≤ 7 Hari*) sudah diganti. Kartu memuat semua yang masih terbuka; tanggal hanya
> label baris. Yang berlaku sekarang ada di `Kotak-Kerja-Plan.md` §7.

> **Status: dibangun 04/12/2026 (P369).** Tampilan saja: tanpa kolom database baru, tanpa
> perubahan angka, posting atau izin. Pasangan pembelian dari `docs/penjualan/Sales-Overview-Plan.md`.

## 0. Tujuan

Orang yang membuka register langsung tahu **apa yang harus dikerjakan atau dicek**: apa yang
belum dipesan, apa yang belum datang, apa yang sudah lewat tanggal. **Tidak ada kartu hitungan
status** — "PO aktif 12", "Draft belum diposting 3" dan sejenisnya (user, 04/12/2026): status
sudah terbaca di kolom dan filter Status.

Referensi: register Finance SIBA (Penerimaan / Pengeluaran) — kartu *Budget Siap Direalisasi*
menghitung antrean kerja dari dokumen lain dan membuka **Rincian** saat ditekan. Di ERP ini:
`KpiTile`, dan kini `QueueTiles` (`components/ui/queue-tile.tsx`).

## 1. Aturan

- **K1 — Setiap kartu adalah pekerjaan**: antrean masuk (dokumen lain menunggu menu ini),
  tenggat (lewat tanggal atau ≤ 7 hari), atau progres yang belum selesai.
- **K2 — 1 sampai 3 kartu per halaman.**
- **K3 — Kartu membuka Rincian**: daftar baris di balik angkanya, tiap baris bertaut ke dokumennya.
- **K4 — Ambang "dekat" 7 hari** (user, 04/12/2026), `SOON_DAYS` di `purchasing-overview.ts`.
- **K5 — Tanda tanggal**: *Terlambat n hari* (merah), *Hari ini*, *H-n* sampai H-7 (kuning).
- **K6 — Dihitung dari angka tersimpan**; angka modul lain disusun lewat fungsi modul pemiliknya
  (Claude-ERP §3.1). Kartu yang angkanya 0 tetap tampil, `—` (T6).

## 2. Per halaman

### 2.1 Purchase Request Barang / Jasa

Progres tiap barang yang diminta: **Diminta · Di-PO · Diterima** (contoh user, 04/12/2026).
Ketiga kartu memakai kolom Rincian yang sama: PR · Barang · Dibutuhkan (bertanda) · Diminta ·
Di-PO · Diterima.

| Kartu | Isi |
| --- | --- |
| **Belum di-PO** | baris PR Open yang Di-PO < Diminta: n PR, n baris |
| **Di-PO, Barang / Jasa Belum Diterima** | baris yang Diterima < Di-PO: n PR, n baris |
| **Dibutuhkan ≤ 7 Hari** | baris dari dua kartu di atas yang dibutuhkan paling lambat 7 hari lagi; detail *n sudah lewat tanggal* (kartu merah bila ada) |

Halaman PR yang dibaca juga mendapat kolom **Diterima** di samping Dipesan.

**Diterima per baris PR** tidak disimpan: received sebuah baris PO dibagi ke PR-nya **kebutuhan
terdekat lebih dulu**, sama seperti qty pesanannya dibagi (P124); yang melebihi PR tidak milik
PR mana pun (`receivedByRequestLines`).

### 2.2 Purchase Order Barang / Jasa

| Kartu | Isi | Rincian |
| --- | --- | --- |
| **Purchase Request Belum di-PO** | baris PR Open yang masih bersisa: n PR; detail n baris · terdekat dd/mm/yyyy (hanya untuk pemegang `PURCHASE_REQUEST_VIEW`) | PR · Barang · Dibutuhkan · Diminta · Sudah di-PO · Sisa |
| **Terlambat Datang** | PO Open lewat Tgl Kirim, belum diterima seluruhnya: n PO; detail supplier · baris | PO · Supplier · Barang · Tgl Kirim · Dipesan · Diterima |
| **Datang ≤ 7 Hari** | PO Open dengan Tgl Kirim hari ini s.d. 7 hari lagi: n PO; detail *n dijadwalkan hari ini* | sama |

### 2.3 Receipt Note

| Kartu | Isi |
| --- | --- |
| **PO Menunggu Diterima** | semua baris PO Open (Barang dan Jasa) yang belum diterima seluruhnya: n PO; detail supplier · baris |
| **Terlambat Datang** | seperti 2.2 |
| **Datang ≤ 7 Hari** | seperti 2.2 |

Rincian menambah kolom Gudang; nomor PO bertaut hanya bagi pemegang `PURCHASE_ORDER_VIEW`.

## 3. Bentuk teknis

- `purchase-order.ts`: `receivedByRequestLines`, `requestLinesOnRunningOrders`, `orderLinesToReceive`.
- `purchasing-overview.ts`: menyusun kartu dari modul PR dan PO, tanpa menyebut tabel.
- `components/ui/queue-tile.tsx`: `QueueTiles`, kartu + dialog Rincian dari data polos.
- Register memakai `banner` dari `DocumentRegister`.
- Uji di `tests/purchase-order.test.ts` (pembagian received, tanda tanggal, hitungan kartu PR).

## 4. Belum

- Uang Muka Pembelian, Invoice Pembelian dan Pengeluaran (usulan sebelumnya) — bila diminta.
- Kartu tidak menyaring daftar di bawahnya; semua lewat Rincian.
- Rincian tidak dibatasi gudang user (P301 baru berlaku di transfer).
