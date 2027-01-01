# Produksi 15 — Planning Penyebaran dan Transfer Line

Cara barang keluar dari **Penyebaran** ke line Lanjutan: PPIC memerintah, Penyebaran
hanya memenuhi. Menggantikan bagian *BSTB Penyebaran* di script 08.

Angka contoh di §3 berasal dari menjalankannya lewat layar pada 01/01/2027.
Keputusannya: P437, W176, `docs/produksi/Perintah-Penyebaran-Plan.md`.

## Kode acuan

| Bagian | File / fungsi |
| --- | --- |
| Planning | `production-spread-plan.ts` → `createSpreadPlan`, `releaseSpreadPlan`, `addSpreadOrders`, `closeSpreadOrder`, `saveSpreadAnalysis` |
| Hitungan yang sama di layar dan server | `production-spread-plan-shape.ts` → `shortages`, `achieved`, `isLate` |
| Transfer Line | `production-line-transfer.ts` → `waitingOrders`, `sendLineTransfer`, `receiveLineTransfer` |
| Untuk script dan tes | `scripts/lib/spread-order.ts` → `releaseOrder`, `orderAndSend` |
| Tes | `production-spread-plan.test.ts`, `production-line-transfer.test.ts` |

---

## 1. Tiga istilah

| Istilah | Arti | Tabel | Menjadi |
| --- | --- | --- | --- |
| Planning | satu form PPIC, paling lama 31 hari, satu Unit asal | `prd_spread_plan` | |
| Perintah | satu tanggal dan satu line tujuan | `prd_spread_order` | satu Transfer Line, satu partai |
| Kotak | satu barang dan qty-nya | `prd_spread_box` | satu No. Stok baru, satu No. Job |

Dua perintah di tanggal yang sama menjadi dua partai. Tanggal boleh kosong.

---

## 2. Cara pakai

| # | Siapa | Di mana | Yang dilakukan |
| --: | --- | --- | --- |
| 1 | PPIC | Dokumen › Planning Penyebaran › Buat | isi periode dan Unit asal; **+** pada tanggal, pilih line, klik baris untuk mengisi kotak |
| 2 | PPIC | form yang sama | **Simpan & Rilis**; perintahnya terkunci |
| 3 | Penyebaran | Dokumen › Transfer Line › *Perintah Menunggu* | buka perintah berstatus **Siap** |
| 4 | Penyebaran | form Transfer Line | klik kotak, pilih atau scan No. Stok; qty yang kurang terisi sendiri |
| 5 | Penyebaran | form Transfer Line | **Kirim**, aktif setelah semua kotak *Pas* |
| 6 | Unit tujuan | halaman dokumen atau Workspace › Penerimaan | **Terima** (hanya bila beda Workstation) |
| 7 | PPIC | Planning › tab *Pemenuhan* | baca pencapaian, isi Analisa dan Solusi |

Izin: `SPREAD_PLAN_VIEW / _CREATE / _EDIT / _RELEASE / _CLOSE` untuk PPIC,
`PRODUCTION_TRANSFER_CREATE / _RECEIVE` untuk Unit.

---

## 3. Contoh

Stand By Penyebaran (UPY): S-01 300 g, S-02 800 g, S-03 200 g, semuanya HLS-A.

Planning `PPY_UPY_010127_00005`, 01–07/01/2027:

| Perintah | Kotak | Status setelah rilis |
| --- | --- | --- |
| Jumat 01/01, Reguler | 500 · 500 · 300 | Siap |
| Rabu 06/01, Reguler | 700 | Stok belum cukup, kurang 700 |

Rabu kurang seluruhnya karena 1.300 g yang ada sudah menjadi jatah perintah Jumat.

Transfer Line `TRL_UPY_010127_00005` untuk perintah Jumat, partai `P_UPY_010127_00005`:

| Kotak | Diambil dari | No. Stok baru | No. Job |
| --: | --- | --- | --- |
| 1 | S-01 300 + S-02 200 | `S_UPY_010127_00017` | `UPY_010127_00009` |
| 2 | S-02 500 | `S_UPY_010127_00018` | `UPY_010127_00010` |
| 3 | S-02 100 + S-03 200 | `S_UPY_010127_00019` | `UPY_010127_00011` |

Pemenuhan: Jumat 1.300 dari 1.300 (100%), Rabu 0 dari 700 (0%), total 1.300 dari
2.000 (**65%**).

---

## 4. Dari mana status dan angkanya

Tidak ada status perintah yang disimpan. Semuanya dihitung saat dibaca:

| Yang tampil | Dibaca dari |
| --- | --- |
| Ditutup | `prd_spread_order.closed_at` |
| Dalam Perjalanan / Diterima | `status` Transfer Line yang menunjuk perintah itu |
| Siap / Stok belum cukup | Stand By per barang dikurangi perintah terbuka yang lebih awal |
| Terlambat | dikirim sesudah tanggalnya, atau belum dikirim dan tanggalnya sudah lewat |
| Aktual | `prd_line_transfer_line.base_qty` |
| Pencapaian | aktual ÷ rencana, dibulatkan ke bawah satu desimal |

**Siap** bukan kuncian stok: barang yang masih punya No. Job dan barang BJL tidak
dihitung. Perintah yang **ditutup tetap dihitung sebagai rencana**, jadi menutup lalu
membuat pengganti menurunkan pencapaian.

---

## 5. Saat Kirim

Satu transaksi; bila satu langkah gagal, semuanya batal:

```
kunci baris perintah, periksa ulang: dirilis, belum ditutup, belum dikirim, stok cukup
periksa tiap kotak: barangnya sama dan qty-nya pas
partai baru di line tujuan, mengikuti routing aktifnya
tiap kotak: No. Stok baru + No. Job baru, nilai = jumlah nilai yang diambil
Workstation sama → langsung Persiapan; beda → Dalam Perjalanan sampai Terima
```

Tidak ada biaya Unit dan tidak ada jurnal. Nilai tetap di WIP.

---

## 6. Yang ditolak

| Keadaan | Pesan |
| --- | --- |
| kotak belum pas | *Kotak 2 kurang 5* / *Kotak 2 lebih 1* |
| barang lain | No. Stok itu tidak ditawarkan, dan server menolaknya |
| perintah yang lebih awal belum kebagian | *Stok belum cukup setelah perintah yang lebih awal…* |
| dikirim dua kali | *Perintah ini sudah dikirim.* |
| menutup perintah yang sudah dikirim | *sudah dikirim* |
| tanggal di luar tahun buku yang dibuka | ditolak saat Kirim |

Perintah salah yang **belum** dikirim: PPIC *Tutup* dengan alasan, lalu *Tambah
Perintah*. Yang **sudah** dikirim: barang diterima dulu, lalu keluar lewat BSTB
Pengeluaran.

---

## 7. Cek

`npm run db:reconcile` memegang dua pemeriksaan P437:

1. Transfer Line mengisi perintahnya tepat: Unit asal, line tujuan, dan tiap kotak
   sekali dengan barang dan qty yang sama; perintahnya dirilis dan tidak ditutup.
2. Tiap perintah berada di dalam periodenya, menuju line Lanjutan, dan punya kotak;
   hanya Planning yang dirilis punya perintah yang ditutup.

Transfer Line tanpa perintah hanya sah bila dibuat sebelum aturan ini ada.
