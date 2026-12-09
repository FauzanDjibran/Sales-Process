# Rencana Satu Qty di Produksi

> **Status:** disetujui user 09/12/2026 dengan usulan Q1–Q5, **dibangun 09/12/2026**: P377 di `Claude-ERP.md`, W166 di `Produksi Walet (Real).md`.

## 1. Prinsip (user, 09/12/2026)

1. **Semua barang dicatat dengan satu kuantiti dan satuannya.** Tidak ada kuantiti kedua.
2. **Tidak ada konsep "gram" di samping qty.** Tidak ada keping-dan-gram atau kotak-dan-gram.
3. **Satu No. Stok hasil Barcoding adalah satu keping**, dan qty-nya adalah beratnya dalam satuan item, misalnya 3,5 atau 4,5. Jumlah kepingnya terbaca dari jumlah No. Stok, bukan dari kolom lain.
4. **Satu kotak adalah satu kotak**: qty 1 dalam satuan itemnya. Isinya, misalnya 10 No. Stok dengan berat berbeda-beda, terbaca dari tautan ke inputnya, bukan dari kolom gram.
5. **Barang yang di-grading, di-assign, di-mixing dan di-Job Order distandarkan lewat SOP bersatuan dasar gram.** Sistem tidak memaksanya untuk sementara.
6. **Untuk sementara semua satuan dianggap sama dan dihitung dengan cara yang sama.** Satuan tetap dibaca dan ditampilkan dari item, tetapi tidak dikonversi.

## 2. Kondisi sekarang

Gram dipisah dari qty sejak keping dan kotak pernah bersatuan bukan gram (W19, `gramsOf`). Untuk barang bersatuan bukan gram, gram per No. Stok disimpan di `prd_tracking_info.grams` lalu dikalikan qty. Akibatnya:

- **19 tabel** menyimpan kolom `grams` di samping qty:
  - **Dokumen proses:** `prd_grading`, `prd_grading_input`, `prd_grading_output`, `prd_mixing`, `prd_mixing_input`, `prd_mixing_output`, `prd_job_order_input`, `prd_job_order_line`, `prd_assign_line`, `prd_cleaning_line`, `prd_packing`, `prd_packing_input`, `prd_packing_line`.
  - **Perpindahan dan No. Stok:** `prd_transfer_line`, `prd_issue_line`, `prd_tracking_info` (beserta `form` Bulk / Piece / Box).
  - **Jalur ke ERP:** `connect_prd_issue_line`, `log_stock_receipt_tracking`, `connect_prd_posting_cost`.
- **Logika dihitung atas gram, bukan qty:**
  - biaya Unit = gram × rate;
  - nilai dibagi menurut gram;
  - "output tidak boleh melebihi input" membandingkan gram;
  - input bar mengambil sebagian No. Stok menurut gram.
- **Di layar**, kolom Gram muncul di samping Qty, dan dokumen proses punya kartu *Ringkasan Gram*.
- **Kode yang menyentuh gram:** ±17 modul dan ±17 komponen layar produksi, ditambah halaman, skrip seed dan simulasi, `db:reconcile` dan tes.

## 3. Sasaran

**Satu angka di mana-mana: `base_qty`, dalam satuan dasar item.** Gram dibuang dari skema, kode dan layar.

| Hal | Sekarang | Sesudah |
|---|---|---|
| Biaya Unit | gram input × rate | qty input × rate |
| Pembagian nilai ke output non-BJL | menurut gram | menurut qty |
| Output ≤ input (No. Grading, Mixing, Job Order) | gram | qty |
| Hasil grading / mixing | gram diketik; qty = gram bila GR, selain itu 1 | qty diketik dalam satuan item |
| Packing | qty barang jadi; gram = Σ gram input; barang GR harus sama dengan gram input | qty barang jadi diketik bebas dalam satuannya; tidak dibandingkan dengan input |
| No. Stok | `prd_tracking_info.grams` dan `form` | dibuang; info No. Stok tinggal versi rate dan routing |
| Mengambil sebagian | diketik gram, diubah ke qty | diketik qty |
| Layar | kolom Gram dan Ringkasan Gram | satu kolom Qty dengan satuannya (mis. `4,5 GR`, `1 PCS`), kartu *Ringkasan Qty* |
| Kirim ke gudang (Production Issue → Stock Receipt) | membawa gram per No. Stok | hanya qty |
| Standard Cost | "rate per gram" | "rate per qty satuan dasar" (lihat Q3) |

Laporan Saldo Produksi, Kartu Produksi dan Telusur sudah hanya membaca qty, jadi tidak berubah selain teks.

## 4. Langkah pembangunan

| # | Langkah | Selesai |
|---|---|---|
| 0 | **Reset data produksi** lokal dan Neon (`db:reset-production`), karena kolom gram dibuang dan tidak dikonversi | dibangun 09/12/2026 |
| 1 | **Migrasi `one_quantity`:** buang `grams` dari 19 tabel di §2, buang `prd_tracking_info.form` dan enum `PrdStockForm`. `connect_prd_posting_cost.grams` menjadi `base_qty` (dasar pembebanan). Perbarui DBML. | dibangun 09/12/2026 |
| 2 | **Buku produksi (`production-ledger.ts`):** hapus `gramsOf`, `GRAM_UOM` dan `BucketView.grams` / `gramsEach`. `chargeUnit` menerima qty, `recordTrackingInfo` tanpa gram dan bentuk. | dibangun 09/12/2026 |
| 3 | **Dokumen proses:** No. Grading, Mixing, Job Order, Assign, Cabut, QC Check, Packing, Push/BSTB dan Production Issue memakai `qty` di input dan output. Total header dihitung dari barisnya, bukan disimpan. Cek output ≤ input tetap untuk No. Grading, Mixing dan Job Order, dalam qty. Packing tanpa cek itu. | dibangun 09/12/2026 |
| 4 | **Jembatan ke ERP:** `handover.ts`, `stock-receipt.ts` dan `production-posting.ts` tanpa gram | dibangun 09/12/2026 |
| 5 | **Layar:** kolom Gram dibuang dari form, register dan Workspace; Qty tampil dengan satuannya; *Ringkasan Gram* menjadi *Ringkasan Qty*; input bar mengambil sebagian menurut qty; label Standard Cost (Q3) | dibangun 09/12/2026 |
| 6 | **Skrip dan tes:** seed (`seed-production-showcase`), `simulate-walet`, `seed-walet-ledger`, `db:reconcile` (cek memakai qty; cek gram dibuang), semua tes produksi, `db:map` | dibangun 09/12/2026 |
| 7 | **Dokumen:** `Produksi Walet (Real).md` (W19 dan bentuk No. Stok digantikan aturan baru), `Production-Process-Convention.md` (Ringkasan Qty), `Moulding-Packing-Plan.md` (PK6), `Claude-ERP.md` P377 | dibangun 09/12/2026 |
| 8 | **Verifikasi dan Neon:** build, lint, test, reconcile, simulasi; migrate dan seed Neon | dibangun 09/12/2026 |

Langkah 1–5 masuk satu commit, karena skema dan kode tidak bisa dipisah tanpa build yang patah. Langkah 6–8 boleh menyusul dalam commit yang sama atau sesudahnya.

## 5. Yang perlu diputuskan

- **Q1 Total header dokumen.** Usulan: tidak disimpan. Register dan halaman menjumlahkan qty barisnya, seperti di dokumen ERP. Kolom gram header (`prd_grading.grams` dan seterusnya) ikut dibuang.
- **Q2 Cek output ≤ input.** Usulan: tetap untuk No. Grading, Mixing dan Job Order, dalam qty, karena barangnya gram menurut SOP. Packing tidak dicek, karena 50 GR keping menjadi 1 PCS kotak.
- **Q3 Label rate Standard Cost.** Usulan: "rate per qty (satuan dasar)", bukan "per gram", karena sistem tidak lagi tahu gram. Isi angkanya tidak berubah.
- **Q4 Barang yang belum bersatuan gram.** Usulan: tidak ditolak sistem untuk sementara (prinsip 6). Risikonya, barang PCS yang masuk proses grading dihitung qty × rate seakan gram. Yang dijaga SOP dan master Item; validasi bisa ditambah nanti.
- **Q5 Kotak setelah Packing.** Kotak bergerak sebagai qty 1. Sekarang UP5 adalah Unit terakhir. Bila nanti Packing 98 membebankan rate × qty, kotak dibebani per kotak, bukan per gram; itu dibahas saat Packing 98 direncanakan.

## 6. Yang diubah

- **W19 dan `gramsOf`:** gram per No. Stok dibuang.
- **P370:** biaya Unit dihitung atas qty yang masuk proses pertama, bukan gram.
- **PK6 (P375):** gram barang jadi tidak ada lagi, dan barang GR tidak lagi dipaksa sama dengan gram input.
- **P376:** kartu *Ringkasan Gram* menjadi *Ringkasan Qty*.
- **P284, W61 dan lainnya:** keping sebagai qty No. Stok dan kotak sebagai qty 1 sudah sesuai prinsip ini; tidak ada perubahan lain.
