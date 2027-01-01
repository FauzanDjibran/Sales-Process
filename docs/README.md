# Dokumen Project

Pedoman utama: [Claude-ERP.md](Claude-ERP.md). Semua keputusan ada di §12.

Dokumen baru ditaruh di folder areanya lalu ditambahkan ke daftar ini. Nama file tidak diubah, karena kode dan keputusan menyebut dokumen dengan nama filenya.

Dua draf yang belum di-commit juga sudah dipindah dan belum didaftar: `penjualan/Sales-Overview-Plan.md` dan `pembelian/Purchase-Return-Plan.md`.

## Panduan

| Dokumen | Isi |
| --- | --- |
| [git_command.md](panduan/git_command.md) | Referensi command |
| [Seeder.md](panduan/Seeder.md) | Semua seeder dan command-nya |
| [Seed-Walet-Plan.md](panduan/Seed-Walet-Plan.md) | Rencana seed perusahaan walet |

## Umum

| Dokumen | Isi |
| --- | --- |
| [IMPLEMENTATION-PLAN.md](umum/IMPLEMENTATION-PLAN.md) | Rencana implementasi per fase |
| [UI-UX-Plan.md](umum/UI-UX-Plan.md) | Standarisasi UI/UX |
| [UI-UX-Evaluasi-ERP.md](umum/UI-UX-Evaluasi-ERP.md) | Temuan evaluasi UI/UX |
| [Database-Viewer-Plan.md](umum/Database-Viewer-Plan.md) | Aplikasi Database |
| [Value-Naming-Plan.md](umum/Value-Naming-Plan.md) | Penyeragaman nama kolom nilai |
| [Print-Setup-Plan.md](umum/Print-Setup-Plan.md) | Profil Perusahaan dan Tanda Tangan Dokumen siap cetak (rencana) |
| [Company-Profile-Plan.md](umum/Company-Profile-Plan.md) | Profil Perusahaan dengan daftar penanda tangan dan Tanda Tangan Dokumen bebas per doc type (rencana) |
| [Kotak-Kerja-Plan.md](umum/Kotak-Kerja-Plan.md) | Kartu antrean kerja per register dan Kotak Kerja |
| [Connector-Plan.md](umum/Connector-Plan.md) | Tabel `connect_` ERP ↔ Produksi (P341) |
| [DB-Consistency-Review.md](umum/DB-Consistency-Review.md) | Review konsistensi nama dan struktur DB |
| [Connector-Table-Review.md](umum/Connector-Table-Review.md) | Lembar review tabel per tabel konektor (langkah 8) |
| [Update-3.0-Plan.md](umum/Update-3.0-Plan.md) | Update 3.0: desimal per satuan, kurs Invoice, pelunasan lintas currency, refund, Pengajuan Barang Customer, Assembly (rencana, P401) |
| [Sidebar-Grouping-Plan.md](umum/Sidebar-Grouping-Plan.md) | Pengelompokan menu sidebar per fungsi (dibangun, P410) |

## Penjualan

| Dokumen | Isi |
| --- | --- |
| [Sales-Process-Concept.md](penjualan/Sales-Process-Concept.md) | Customer Order sampai Piutang |
| [Sales-Return-Plan.md](penjualan/Sales-Return-Plan.md) | Retur, Credit Note dan Penerapan Kredit |
| [Sales-Return-Decision-Plan.md](penjualan/Sales-Return-Decision-Plan.md) | Keputusan Retur: pohon keputusan, jurnal per cabang dan langkah build |
| [Perizinan-Concept.md](penjualan/Perizinan-Concept.md) | Pengajuan sampai Invoice Perizinan |
| [Perizinan-Realisasi-Plan.md](penjualan/Perizinan-Realisasi-Plan.md) | Realisasi Perizinan sebagai dokumen sendiri, Biaya Perizinan tanpa partner (dibangun 17/12/2026) |

## Pembelian

| Dokumen | Isi |
| --- | --- |
| [Purchasing-Concept.md](pembelian/Purchasing-Concept.md) | Purchase Request sampai Hutang |
| [Purchase-UOM-Plan.md](pembelian/Purchase-UOM-Plan.md) | Satuan alternatif dan timbangan |
| [Purchasing-Overview-Plan.md](pembelian/Purchasing-Overview-Plan.md) | Kartu kerja PR, PO dan Receipt Note |
| [Purchase-Return-Decision-Plan.md](pembelian/Purchase-Return-Decision-Plan.md) | Keputusan Retur Pembelian, cermin retur penjualan tanpa karantina (P423, P424, dibangun) |
| [PO-Advance-Tab-Plan.md](pembelian/PO-Advance-Tab-Plan.md) | Rencana uang muka di PO menjadi Uang Muka Pembelian (rencana) |

## Persediaan

| Dokumen | Isi |
| --- | --- |
| [Goods-Movement-Plan.md](persediaan/Goods-Movement-Plan.md) | Stock Issue, Stock Receipt, Stock Adjustment |
| [Stock-Issue-Receipt-Plan.md](persediaan/Stock-Issue-Receipt-Plan.md) | Stock Issue dan Stock Receipt bertujuan banyak, Buat Stock Receipt (P339, dibangun P340) |
| [Receipt-Note-Purpose-Plan.md](persediaan/Receipt-Note-Purpose-Plan.md) | Satu form Receipt Note untuk pembelian dan retur, diatur katalog purpose (P373, belum dibangun) |
| [Stock-Adjustment-Plan.md](persediaan/Stock-Adjustment-Plan.md) | Stock Adjustment sebagai koreksi kuantitas langsung, nilai hanya rata-rata (P357) |
| [Stock-Transfer-Plan.md](persediaan/Stock-Transfer-Plan.md) | Transfer antar gudang |
| [QC-Inspection-Plan.md](persediaan/QC-Inspection-Plan.md) | QC Inspection: ubah status stok tanpa mengubah qty dan nilai (P391) |
| [Warehouse-Location-Plan.md](persediaan/Warehouse-Location-Plan.md) | Lokasi gudang |
| [Stock-Reports-Plan.md](persediaan/Stock-Reports-Plan.md) | Kartu Stok dan Saldo Stok |
| [Stock-Report-UI-Plan.md](persediaan/Stock-Report-UI-Plan.md) | Tampilan laporan stok |
| [Stock-Position-Report-Plan.md](persediaan/Stock-Position-Report-Plan.md) | Laporan stok gudang dan produksi dua tingkat |

## Keuangan

| Dokumen | Isi |
| --- | --- |
| [Cash-Bank-Transfer-Plan.md](keuangan/Cash-Bank-Transfer-Plan.md) | Transfer Kas & Bank |
| [Pembatalan-Invoice-Plan.md](keuangan/Pembatalan-Invoice-Plan.md) | Invoice yang sudah diposting ternyata salah: cara membatalkannya agar Delivery Note bisa ditagih lagi (usulan) |
| [Jaminan-Customer-Plan.md](keuangan/Jaminan-Customer-Plan.md) | Jaminan customer atas bahan lebih karena MoQ (rencana) |
| [Tagihan-Lain-lain-Plan.md](keuangan/Tagihan-Lain-lain-Plan.md) | Tagihan Lain-lain Penjualan & Pembelian dengan master Jenis Tagihan (P396, dibangun) |
| [Multi-Currency-Plan.md](keuangan/Multi-Currency-Plan.md) | Dokumen mata uang asing |
| [Multi-Currency-KMK-Plan.md](keuangan/Multi-Currency-KMK-Plan.md) | Kurs KMK per dokumen (Receipt Note, Invoice, Pembayaran), analisa |
| [One-Doc-One-Item-Plan.md](keuangan/One-Doc-One-Item-Plan.md) | Satu dokumen satu item AR/AP |
| [Proforma-Invoice-Plan.md](keuangan/Proforma-Invoice-Plan.md) | Proforma Invoice sebagai jenis Uang Muka Penjualan, dan Tutup manual (rencana) |

## Produksi

**Dokumen utama:** [Produksi Walet (Real).md](<produksi/Produksi Walet (Real).md>). Setiap keputusan produksi diperbarui di sana dan nilainya di atas dokumen produksi lain.

| Dokumen | Isi |
| --- | --- |
| [walet sop.md](<produksi/walet sop.md>) | SOP lapangan produksi walet |
| [estimasi harga.md](<produksi/estimasi harga.md>) | Konsep penyebaran biaya |
| [production_app_plan.md](produksi/production_app_plan.md) | Dua aplikasi, satu login |
| [plan-implementasi-produksi.md](produksi/plan-implementasi-produksi.md) | Menu produksi sampai Barcoding |
| [Production-Unit-Workspace-Plan.md](produksi/Production-Unit-Workspace-Plan.md) | Workspace Unit dan beban data |
| [Workspace-Unit-Diff.md](produksi/Workspace-Unit-Diff.md) | Perbedaan artifact dan aplikasi |
| [Workspace-Unit-Plan-r11.md](produksi/Workspace-Unit-Plan-r11.md) | Langkah Workspace putaran 7–11 |
| [Workspace-Alur-Proses-Plan.md](produksi/Workspace-Alur-Proses-Plan.md) | Alur Proses di kiri; Penerimaan → Persiapan → Proses → QC → Stand By (usulan) |
| [Moulding-Packing-Plan.md](produksi/Moulding-Packing-Plan.md) | Moulding (Mixing, Job Order) lalu Packing: satu plan, satu urutan (disepakati, belum dibangun) |
| [Production-Process-Convention.md](produksi/Production-Process-Convention.md) | Konvensi dokumen proses produksi: Pola Hasil dan Pola Kerja (usulan) |
| [Line-Rate-Plan.md](produksi/Line-Rate-Plan.md) | Line dipilih sejak Stock Issue dan tidak boleh tercampur; Standard Cost menurut tanggal posting (dibangun, P378) |
| [Partai-Flag-Plan.md](produksi/Partai-Flag-Plan.md) | Buat Partai sebagai tanda langkah routing; satu routing per Line (dibangun, P379) |
| [Line-Awal-Plan.md](produksi/Line-Awal-Plan.md) | Line awal sebelum partai, line tujuan dipilih di akhirnya, Line di bucket (digantikan Alur-Line-Produksi-Plan, P433) |
| [Alur-Line-Produksi-Plan.md](produksi/Alur-Line-Produksi-Plan.md) | **Line Persiapan dan Lanjutan, Transfer Line, aturan No. Partai, No. Job, No. Stok dan BJL (dibangun, P433)** |
| [Perintah-Penyebaran-Plan.md](produksi/Perintah-Penyebaran-Plan.md) | Planning Penyebaran dari PPIC per periode; Transfer Line hanya memenuhi kotaknya (P437, langkah 1 sampai 3 dari 4 dibangun) |
| [Simulasi-Gudang-Produksi-Plan.md](produksi/Simulasi-Gudang-Produksi-Plan.md) | Alur PO, Gudang, Produksi, Gudang |
| [Perintah-Produksi-Concept.md](produksi/Perintah-Produksi-Concept.md) | Usulan konsep Perintah Produksi |
| [Perintah-Produksi-Plan.md](produksi/Perintah-Produksi-Plan.md) | Rencana, Perintah dan Planning Produksi |
| [Simulasi-Rencana-Produksi-Plan.md](produksi/Simulasi-Rencana-Produksi-Plan.md) | Simulasi Rencana Produksi |
| [Closing-Produksi-Plan.md](produksi/Closing-Produksi-Plan.md) | Penutupan bulanan: HPP standar vs aktual per Line, varians dijurnal (P415, belum dibangun) |
| [Production-Report-Plan.md](produksi/Production-Report-Plan.md) | Laporan stok produksi |
| [Production-Process.md](produksi/Production-Process.md) | Proses produksi |
| [Production-Plan.md](produksi/Production-Plan.md) | Rencana restart produksi (sebagian sudah diganti) |
| [Production-Baseline-Analysis.md](produksi/Production-Baseline-Analysis.md) | Analisa awal produksi |
| [Production-Generic-Analysis.md](produksi/Production-Generic-Analysis.md) | Produksi vs ERP umum; model 1 Unit = 1 Proses (analisa) |

## Di luar folder ini

| Lokasi | Isi |
| --- | --- |
| [`../knowledge/`](../knowledge/) | Salinan konsep yang diikuti, termasuk [tax_concept.md](../knowledge/tax_concept.md) |
| [`../Script Penjelasan/`](<../Script Penjelasan/>) | Script penjelasan perhitungan dan alur |
| [`../DBML/`](../DBML/) | Skema database |
| [`../Initialization/`](../Initialization/) | Bahan awal, hanya dibaca |
| `../KNOWLEDGE.md`, `../README.md` | Tetap di root |
