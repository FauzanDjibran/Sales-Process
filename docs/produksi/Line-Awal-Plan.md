# Rencana Line Awal dan Line di Bucket

> **Status: digantikan `Alur-Line-Produksi-Plan.md` (P433, W173, 29/12/2026), yang sudah dibangun.** Dokumen ini tinggal sebagai konsep awal.
>
> Konsep dari user 28/12/2026 (P430, W172).
> Yang bertanda *usul* di §7 belum dikonfirmasi user satu per satu.
> Membalik P379 (`Partai-Flag-Plan.md`: satu routing dari Unit pertama, tanda Buat Partai) dan P378 (`Line-Rate-Plan.md`) pada bagian Line akhir dipilih di Stock Issue dan stempel per No. Stok. Standard Cost menurut tanggal posting (P378) tetap.

## 1. Konsep

1. **Line punya kategori.** *Awal* adalah line tempat produksi harus mulai, sebelum ada partai. *Lanjutan* adalah Reguler, Indomie (label sekarang: Mie), S-MK dan seterusnya, yang tidak bisa menerima bahan langsung dari gudang.
2. **Satu line, satu routing aktif**, seperti sekarang.
3. **Stock Issue bahan ke produksi** memilih line Awal. Barang masuk ke Unit pertama routing-nya.
4. **Stock Issue bahan penolong** memilih line mana pun, lalu Unit mana pun di routing line itu.
5. **Di akhir line Awal** user memilih line Lanjutan. Barang yang dikirim bersama menjadi satu partai dan masuk ke Unit pertama line itu.
6. **`line_id` menjadi bagian dari bucket** di saldo dan ledger produksi, sehingga posisi barang dibaca sebagai line + Unit. Buku stok gudang (`log_stock_*`) tidak berubah.

```
Gudang ─Stock Issue→ [Awal]  UGH → UPC → UPY ─┬─ partai → [Reguler]  UPW → … → UP5 → Finish Goods
                                              ├─ partai → [Indomie]  UPW → … → UP5 → Finish Goods
                                              └─ partai → [S-MK]     (routing menyusul)
```

## 2. Yang berubah

| Bagian | Sekarang | Sesudah |
| --- | --- | --- |
| `prd_line` | tanpa kategori | **`line_type`** (`Start` / `Main`), disalin ke `connect_prd_line` |
| Routing Reguler | UGH … UP5 | UPW … UP5; UGH, UPC, UPY milik line Awal |
| `forms_partai` | tanda di langkah routing | dihapus; partai lahir saat barang pindah dari line Awal ke line Lanjutan |
| `prd_balance`, `prd_ledger` | tanpa line | **`line_id`**, wajib, masuk kunci bucket |
| `prd_tracking_info` | stempel Line dan routing per No. Stok | dihapus, satu No. Stok boleh terbagi ke beberapa line |
| Line partai | disalin dari stempel | dipilih di dokumen kirim (`prd_transfer.line_id`) |
| Bahan penolong | Unit saja | line dan Unit |

## 3. Aturan

### 3.1 Master
- Kategori line dikunci setelah line dipakai produksi.
- Boleh ada lebih dari satu line Awal; sekarang diisi satu (*usul*).
- Routing line Awal tidak boleh punya checkpoint atau Unit dengan proses Job Order. Ini menggantikan aturan yang dulu dihitung dari letak tanda Buat Partai. Menambah Job Order pada Unit yang ada di routing line Awal juga ditolak.
- Satu Unit boleh dipakai beberapa line, misalnya UPW.

### 3.2 Routing yang diikuti barang
- **Barang berpartai** mengikuti routing yang dikunci partainya, seperti sekarang.
- **Barang di line Awal** mengikuti routing aktif line itu. Routing pengganti hanya bisa diaktifkan bila memuat **semua Unit yang sedang memegang barang line itu**, termasuk yang sedang dalam perjalanan ke Unit itu (*usul*). Selama belum ada yang aktif, barang tidak bisa dikirim ke Unit berikutnya.
- Saldo dibaca dari buku Produksi. Selama masih satu database, pemeriksaannya disusun di Server Action dan ditandai `shortcut:`, seperti daftar Draft pada penutupan biaya.

### 3.3 Stock Issue
- *Bahan ke Produksi*: hanya line Awal aktif yang punya routing aktif; Unit terisi dan terkunci di Unit pertama.
- *Bahan Penolong*: semua line aktif, lalu Unit di routing aktifnya; isian awalnya Unit pertama.
- Satu dokumen satu line dan satu Unit. Line ikut terkirim ke Produksi dan menjadi `line_id` bucket saat Terima.
- **Bahan penolong hanya dipakai dokumen dari line yang sama.** Stiker di UP5 untuk Reguler dan Indomie dikirim dengan dua Stock Issue.

### 3.4 Keluar dari line Awal
- Di Stand By Unit terakhir line Awal, kolom Tujuan berbunyi *Pilih line tujuan*. Form kirim menampilkan **Line Tujuan**: semua line Lanjutan aktif yang punya routing aktif. Unit tujuan mengikuti pilihan itu.
- **Satu dokumen, satu line tujuan, satu partai.** No. Stok tanpa Job boleh dikirim sebagian, jadi sisanya bisa ke line lain.
- Tetap Push bila satu Workstation (partai lahir saat diposting) atau BSTB bila beda Workstation (partai lahir saat Terima).
- **Selama di perjalanan barang masih di line Awal**, sama seperti Unit-nya yang masih Unit pengirim. `line_id` berganti saat diterima.
- Partai mengunci routing aktif line tujuan pada saat Kirim, seperti sekarang.

### 3.5 Sesudah partai
- `line_id` bucket selalu sama dengan line partainya.
- Dokumen proses tetap satu line. `oneLine` membaca line dari bucket yang diambil, bukan dari stempel, dan hasilnya ditulis di line yang sama.
- Barang berpartai tidak kembali ke line Awal (W82).
- **Kirim ke Finish Goods hanya dari Unit terakhir line Lanjutan.** `endsLine` sekarang melihat Unit terakhir routing mana pun, jadi line Awal harus dikecualikan dan pemeriksaannya memakai line barangnya.

## 4. Layar

| Layar | Perubahan |
| --- | --- |
| Line Produksi | Field Kategori; kolom dan filter di daftar |
| Routing | Kolom *Buat Partai* hilang |
| Stock Issue | Line Awal untuk bahan; line lalu Unit untuk bahan penolong |
| Workspace | Tab Line menghitung dari bucket; line Awal menjadi tab sendiri; penanda *Sebelum Partai* dan *Lahir Partai* dibaca dari kategori line |
| Kirim | Pilihan Line Tujuan di akhir line Awal |
| Bahan Penolong di dokumen proses | Hanya saldo dari line dokumen itu |
| Saldo Produksi, Kartu Produksi | Kolom Line dan filter Line. Pindah line terlihat sebagai keluar dari Unit pengirim dan masuk ke Unit penerima, seperti pindah Unit biasa |

## 5. Closing: ditahan

- User menahan closing dan meminta opsi **glondongan** dipertimbangkan: satu varians per bulan untuk seluruh produksi, `total biaya aktual − total biaya standar`. **Belum menjadi keputusan.**
- Alasan mendukungnya: biaya UGH–UPY tercatat di line Awal, yang tidak menghasilkan barang jadi. Per line, varians itu harus dibagi ke line tujuan dan ERP perlu diberi tahu nilai yang pindah line. Glondongan tidak membutuhkan keduanya, dan jumlah variansnya sama.
- Rencana ini tidak mengubah kode closing (P425, P426). Hanya tesnya yang disesuaikan bila memakai line. Jangan melanjutkan tahap 3–4 `Closing-Produksi-Plan.md` sebelum pilihannya diputuskan.
- `line_id` tetap tercatat di setiap biaya, dan nilai yang pindah line ada di `prd_transfer_line`, jadi closing per line tetap bisa dibuat nanti.
- **Sisa bahan penolong yang dikembalikan ke gudang tetap dikirim ke ERP tanpa line**, supaya angka *dikembalikan* di closing tidak berubah arti.

## 6. Data: hanya transaksi produksi yang dibersihkan

Database tidak direset (user, 28/12/2026). Master, pembelian, penjualan, kas dan Tagihan Biaya tetap.

`scripts/reset-production-data.ts` diperbaiki dulu, karena sekarang menghapus terlalu banyak:

| Dokumen | Sekarang | Sesudah |
| --- | --- | --- |
| Stock Issue | semua | hanya `production_issue` dan `auxiliary_issue`; Pemusnahan dan Pengambilan Sampel tetap |
| Stock Receipt | semua | hanya `finish_goods` dan `return`; Bonus Pembelian dan Penerimaan Lain-lain tetap |
| Stok, nilai, jurnal, audit | menurut tipe dokumen | menurut tipe **dan id** dokumen yang dihapus |
| Penutupan biaya produksi | tidak diperiksa | berhenti bila sudah ada period yang ditutup |

- Delivery Note barang hasil produksi ikut dihapus, karena stoknya hilang. Skrip berhenti bila barang itu sudah ditagih atau diretur.
- Tanpa `--apply`, skrip menampilkan jumlah **dan nomor dokumen** yang akan dihapus, termasuk Delivery Note-nya.
- Bila dokumen lain (Transfer, Stock Adjustment, QC Inspection, Pemusnahan) sudah memakai barang hasil produksi, skrip berhenti dan menyebut dokumennya. Saldo stok tidak boleh menjadi minus.
- **Persetujuan user diminta dengan daftar itu, terpisah untuk lokal dan Neon.** Sesudahnya `db:reconcile`.

## 7. Usul yang dipakai bila tidak dikoreksi

| # | Usul |
| --- | --- |
| LA1 | Routing pengganti line Awal harus memuat semua Unit yang sedang memegang barangnya (§3.2) |
| LA2 | Boleh lebih dari satu line Awal; diisi satu (§3.1) |
| LA3 | Bahan penolong hanya untuk line-nya sendiri (§3.3) |
| LA4 | Line Awal bernama *Sebelum Partai*, label `PRA`, routing `PRA-1` |
| LA5 | S-MK dibuat setelah user memberi urutan Unit-nya |

## 8. Langkah pembangunan

| # | Langkah | Isi | Selesai bila |
| --- | --- | --- | --- |
| 1 | Skrip pembersih | §6 | Tes: Pemusnahan, Sampel, Bonus dan Lain-lain tetap ada; `db:reconcile` cocok |
| 2 | Bersihkan data | Tampilkan daftar, minta persetujuan, jalankan di lokal; Neon menyusul bersama migrasinya | Tidak ada saldo produksi |
| 3 | Skema dan migrasi | `line_type`; `line_id` di `prd_balance` dan `prd_ledger`; kunci bucket baru (NULLS NOT DISTINCT); hapus `forms_partai` dan `prd_tracking_info`; salinan `connect_` dan trigger-nya; DBML dan `db:map` | Migrasi menolak database yang masih punya saldo produksi |
| 4 | Master | Kategori line, aturan routing, aturan aktivasi routing (§3.1, §3.2), seed | Seed dan form memakai pemeriksa yang sama |
| 5 | Buku produksi | `line_id` di setiap bucket; `oneLine` dari bucket; hapus stempel; semua dokumen proses dan bahan penolong | Tes tiap proses |
| 6 | Stock Issue dan Production Receipt | §3.3 | Bahan ke line Lanjutan ditolak; bahan penolong ke UP5 diterima |
| 7 | Kirim dan partai | §3.4, `endsLine` | Satu No. Stok terbagi ke dua line menjadi dua partai |
| 8 | Workspace dan laporan | §4 | Saldo per line cocok dengan ledger |
| 9 | Cek dan simulasi | `db:reconcile`: line bucket = line partai; barang tanpa partai di line Awal kecuali bahan penolong; barang tidak pindah line kecuali lewat dokumen kirim. Tes PO sampai Finish Goods dengan dua line; `seed-walet-ledger`, `simulate-walet` | Semua tes dan `db:reconcile` lolos |
| 10 | Neon dan dokumen | Setelah disetujui: bersihkan, migrasi, seed. `Script Penjelasan/Produksi` diperbarui | User meninjau di Neon |

Langkah 3–7 dibangun sebagai satu rangkaian, karena aplikasi tidak bisa jalan di antaranya.

**Isi migrasi langkah 3.** Line Awal dan routing-nya dibuat dari langkah sampai tanda Buat Partai di routing aktif, lalu langkah itu dihapus dari routing line Lanjutan. Migrasi berhenti bila awalan routing antar line berbeda. Routing yang tidak punya tanda, misalnya milik line uji, juga membuatnya berhenti dan perlu dibereskan dulu.

## 9. Hubungan dengan rencana lain

- **`Struktur-Tabel-Proses-Plan.md`** (usulan) menyentuh dokumen proses yang sama. Usul: rencana ini lebih dulu, karena menghapus stempel Line yang disebut di sana.
- **`Perintah-Produksi-Plan.md`**: gerbang 2 menentukan line di BSTB Penyebaran, jadi cocok. Gerbang 1 tetap memeriksa Perintah di Stock Issue, tetapi line di Stock Issue menjadi line Awal, bukan line Perintah.
