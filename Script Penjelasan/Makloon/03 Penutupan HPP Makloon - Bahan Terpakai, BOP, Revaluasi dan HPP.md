# Penutupan HPP Makloon — bahan terpakai, BOP, revaluasi dan HPP

Langkah 5–6 dan 10 cerita contoh. Aturan: P403, P398, M1, M5, M11, M16, M17, M22. Diuji
`tests/makloon-close.test.ts` dan `tests/makloon-flow.test.ts`.

Menu Makloon › Biaya › **Penutupan HPP Makloon** (`/makloon/close`), izin `MAKLOON_CLOSE_VIEW` /
`_RUN`. Satu Penutupan per fiscal period (`MKH/…`), **final**.

## 1. Daftar periode

Halaman pertama mendaftar fiscal period tahun terpilih dengan statusnya dan angkanya:

| Status | Artinya |
| --- | --- |
| Ditutup | sudah ada Penutupan; angka dibaca dari yang disimpan |
| Siap Ditutup | periode sudah berakhir dan checklist lolos |
| Belum Bisa Ditutup | periode sudah berakhir tetapi ada butir checklist yang gagal |
| Berjalan | periode sedang berjalan; angka *Sementara* |
| Belum Dimulai / Tanpa Aktivitas | tidak ada yang ditutup |

## 2. Checklist

Tombol **Tutup HPP Makloon** hanya aktif bila semuanya lolos:

- periode sudah berakhir, masih **Open** (bukan Terkunci), dan belum ditutup Makloon;
- periode sebelumnya yang punya aktivitas Makloon sudah ditutup;
- **ada barang jadi** yang diterima dalam periode (M11: periode tanpa hasil dianggap tidak terjadi);
- tidak ada **Draft** Pemakaian Bahan, Penerimaan Barang Jadi, Pengeluaran Biaya, Delivery Note atau
  Receipt Note retur berisi barang jadi Makloon yang bertanggal dalam periode;
- akun lengkap: WIP dan HPP tiap kelompok, BOP Makloon Dibebankan, Persediaan Kategori Item barang jadi;
- per item: qty awal + hasil − terjual = qty pool sekarang.

## 3. Hitungan (`makloon-close-shape.ts`)

Satu fungsi murni dipakai pratinjau halaman, posting dan laporan, jadi angka di layar sama persis dengan
yang diposting.

### 3.1 Langkah 1 — biaya produksi per kelompok g

```
WIP awal(g)     = Σ Pemakaian Bahan diposting sebelum periode − Σ bahan terpakai Penutupan sebelumnya
Pemakaian(g)    = Σ Pemakaian Bahan kelompok g diposting dalam periode
Tersedia(g)     = WIP awal(g) + Pemakaian(g)
WIP akhir(g)    = DIKETIK user, wajib, 0 ≤ WIP akhir ≤ Tersedia                  (M22) → terbawa
Bahan terpakai(g) = Tersedia(g) − WIP akhir(g)
BOP             = Σ baris Pengeluaran Biaya diposting dalam periode (per Jenis Biaya)
Qty hasil(g)    = Σ qty Penerimaan Barang Jadi kelompok g yang diterima dalam periode
BOP(g)          = BOP × Qty hasil(g) ÷ Σ Qty hasil    (kelompok qty terbesar menyerap sisa rupiah)
Modal(g)        = Bahan terpakai(g) + BOP(g)
Biaya per satuan hasil = Modal(g) ÷ Qty hasil(g)     (ditampilkan saja)
```

WIP akhir diisi dari hitung fisik; **Catatan Penutupan wajib** (dasar angkanya). Kelompok yang punya
bahan tetapi tidak punya hasil membawa seluruh bahannya: WIP akhirnya terkunci sebesar Tersedia. Hanya
bahan yang terbawa; **BOP selalu habis** tiap periode (penyederhanaan sadar terhadap PSAK 14).

### 3.2 Langkah 2 — modal kelompok dibagi ke itemnya

```
Biaya(i) = Modal(g) × Qty hasil(i) ÷ Qty hasil(g)    (item qty terbesar menyerap sisa)
```

### 3.3 Langkah 3 — revaluasi dan HPP per item i (M16, M17)

```
Q awal, V awal   = persediaan akhir Penutupan terakhir sebelum periode
Q tersedia       = Q awal + Qty hasil(i)
V tersedia       = V awal + Biaya(i)
Q terjual        = Σ qty Delivery Note (sales_delivery + return_redelivery) dalam periode
                   − Σ qty Receipt Note sales_return dalam periode          (P398, SR30; boleh negatif)
HPP(i)           = round(V tersedia × Q terjual ÷ Q tersedia)               (kalikan dulu, bagi terakhir)
                   terjual semua → HPP = V tersedia
Q akhir, V akhir = tersedia − terjual
```

Karena qty jualan sudah keluar dari pool lewat Delivery Note, hitungan memakai **qty tersedia**
(awal + hasil), bukan qty yang tersisa di pool. Hasilnya sama dengan stock ledger biasa seandainya semua
penjualan terjadi setelah revaluasi.

## 4. Contoh Juni (langkah 5)

WIP Akhir diketik: A 100.000, B 0. Catatan: *hitung fisik 30/06*.

### 4.1 Tabel alur (seperti di halaman)

| | A | B | Total |
| --- | ---: | ---: | ---: |
| **1 Bahan** — WIP awal | 0 | 0 | 0 |
| Pemakaian bahan | 300.000 | 200.000 | 500.000 |
| Bahan tersedia | 300.000 | 200.000 | 500.000 |
| WIP akhir (diisi) | 100.000 | 0 | 100.000 |
| **Bahan terpakai** | **200.000** | **200.000** | 400.000 |
| **2 BOP** — Gaji | | | 300.000 |
| Listrik | | | 100.000 |
| Total BOP | | | 400.000 |
| **BOP per kelompok** (100 : 60) | **250.000** | **150.000** | 400.000 |
| **Modal produksi** | **450.000** | **350.000** | 800.000 |
| Biaya per satuan hasil | 4.500 | 5.833,33 | 5.000 |
| **3 Barang jadi** — Persediaan awal | 0 · 0 | 0 · 0 | |
| Hasil produksi | 100 | 60 | 160 |
| Tersedia dijual | 100 · 450.000 | 60 · 350.000 | |
| **4 Penjualan** — Terjual | 40 | 0 | 40 |
| **Nilai HPP** | **180.000** | 0 | 180.000 |
| HPP per satuan | 4.500 | — | |

HPP A = round(450.000 × 40 ÷ 100) = 180.000. Persediaan akhir: FG-A 60 · 270.000, FG-B 60 · 350.000.

### 4.2 Posting

Satu transaksi, dikonfirmasi dengan jurnal dry run (P103):

1. Simpan `mkl_close` (BOP, catatan, jurnal), `mkl_close_line` per kelompok, `mkl_close_cost` per Jenis
   Biaya, `mkl_close_item` per item.
2. Buku stok, per item, dua baris **nilai saja** (qty 0) lewat `revaluePool`: + Biaya(i), lalu − HPP(i).
3. `assertMakloonPoolsEmptied`: pool berqty 0 harus bernilai 0.
4. Satu jurnal bertanggal **hari terakhir periode**:

| Keterangan | Debit | Kredit |
| --- | ---: | ---: |
| Persediaan barang jadi (Kategori Item) — revaluasi | 800.000 | |
| WIP A — bahan terpakai | | 200.000 |
| WIP B — bahan terpakai | | 200.000 |
| BOP Makloon Dibebankan | | 400.000 |
| HPP Makloon A | 180.000 | |
| Persediaan barang jadi — HPP | | 180.000 |
| **Total** | **980.000** | **980.000** |

5. Kunci periode: `acc_fiscal_period.makloon_closed_at` / `_by`, dan akun beban Jenis Biaya Makloon,
   WIP kelompok dan BOP Dibebankan masuk `acc_fiscal_period_lock`.

### 4.3 Saldo GL setelah Penutupan Juni

| Akun | Saldo |
| --- | ---: |
| WIP A | 300.000 − 200.000 = **100.000** (= WIP Akhir) |
| WIP B | 0 |
| BOP Makloon Dibebankan | −400.000 |
| Beban Gaji + Listrik | +400.000 |
| HPP Makloon A | +180.000 |
| Persediaan barang jadi | 800.000 − 180.000 = 620.000 (= 270.000 + 350.000) |

Beban per Jenis Biaya tetap memperlihatkan biaya aktual; kontra *BOP Makloon Dibebankan* memindahkannya
ke persediaan, sehingga di Laba Rugi BOP tidak terhitung dua kali (beban + BOP Dibebankan = 0).

## 5. Setelah ditutup (langkah 6)

| Yang dicoba | Hasil |
| --- | --- |
| Posting Pemakaian Bahan bertanggal Juni | ditolak: *… ditutup HPP Makloon* (`makloonClosedRefusal`) |
| Pergerakan stok barang jadi Makloon bertanggal Juni | ditolak |
| Jurnal ke akun beban Makloon, WIP kelompok, BOP Dibebankan bertanggal Juni | ditolak |
| Stock Issue barang jadi Makloon (kapan pun) | ditolak (M19) |
| Tutup Buku tahun dengan periode beraktivitas Makloon belum ditutup | ditolak (`unclosedMakloonPeriodRefusal`) |

Penutupan tidak punya tombol batal.

## 6. Contoh Juli (langkah 10)

Halaman Juli membuka dengan **WIP awal A = 100.000** (WIP Akhir Juni) dan FG-A awal **60 · 270.000**.
WIP Akhir diketik A 0, catatan *habis terpakai*. Kelompok B tidak beraktivitas.

| | A |
| --- | ---: |
| WIP awal + Pemakaian = Tersedia | 100.000 + 100.000 = 200.000 |
| WIP akhir → Bahan terpakai | 0 → 200.000 |
| BOP (Listrik, seluruhnya ke A karena hanya A berhasil) | 50.000 |
| Modal produksi | 250.000 (6.250 / pcs) |
| FG-A: awal 60 · 270.000 + hasil 40 · 250.000 | tersedia 100 · 520.000 |
| Terjual 50 → HPP = round(520.000 × 50 ÷ 100) | **260.000** |
| Persediaan akhir FG-A | 50 · 260.000 |

Rata-rata Juli (5.200 / pcs) memuat sisa nilai Juni: HPP Juli bukan biaya Juli saja.

| Jurnal Juli | Debit | Kredit |
| --- | ---: | ---: |
| Persediaan barang jadi | 250.000 | |
| WIP A | | 200.000 |
| BOP Makloon Dibebankan | | 50.000 |
| HPP Makloon A | 260.000 | |
| Persediaan barang jadi | | 260.000 |

WIP A di GL akhir Juli = 0.

## 7. Kasus tepi

| Kasus | Perlakuan |
| --- | --- |
| Kelompok punya bahan tapi tidak punya hasil | seluruh bahan terbawa sebagai WIP; tidak dapat BOP |
| Tidak ada barang jadi sama sekali | Penutupan ditolak (M11) |
| Ada hasil, tidak ada biaya | Biaya item 0; HPP dari nilai awal saja |
| Terjual tanpa produksi bulan itu | hitungannya HPP = V awal × terjual ÷ Q awal, **tetapi checklist menolak** (tidak ada barang jadi diterima) dan bulan berikutnya ikut tertahan — celah C2, script 05 |
| Hanya retur diterima di bulan itu | dianggap Tanpa Aktivitas; qty retur tidak masuk Penutupan mana pun — celah C4, script 05 |
| Terjual habis | HPP = V tersedia; pool kembali 0 · 0 |
| Retur lebih besar dari penjualan bulan itu | Q terjual negatif, HPP negatif (kredit ke HPP) |
| Periode berjalan | dihitung sama tanpa menulis apa pun, seluruh WIP dianggap terpakai (*Sementara*) |
