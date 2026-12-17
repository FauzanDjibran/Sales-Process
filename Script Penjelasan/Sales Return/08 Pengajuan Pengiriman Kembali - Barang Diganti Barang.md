# 08 Pengajuan Pengiriman Kembali — barang diganti barang

> P402, langkah 13 (P406). Menu **Penjualan › Pengajuan Pengiriman Kembali**, nomor `PPK/YYYY/MM/NNNN` (satu seri, tanpa `-NP`), tabel `sal_return_redelivery(_line)`.

## 1. Kapan dipakai

Barang retur sudah diterima kembali (script 02). Customer tidak minta uang, tetapi minta barangnya dikirim lagi setelah diperbaiki. Perbaikannya di luar sistem.

- **Ganti uang:** buat Credit Note dari Receipt Note retur (script 04).
- **Ganti barang:** tidak ada Credit Note. Sales membuat **Pengajuan Pengiriman Kembali**.

Pengajuan **tidak menunjuk Sales Return atau Receipt Note**. Retur hanya disebut di *Referensi Retur* sebagai teks, tanpa diperiksa. Pengajuan punya siklusnya sendiri.

## 2. Isi dokumen

| Bagian | Isi |
| --- | --- |
| Customer | Customer aktif mana pun dan satu alamatnya (alamat yang dipakai tidak bisa dihapus dari Partner) |
| Referensi Retur | Teks bebas, mis. `SR/2026/12/0003` |
| Pengiriman | Tanggal, Tanggal Kirim (tidak sebelum tanggal pengajuan), Catatan |
| Barang | Barang aktif, Dapat Dijual, Kelola Stok; satu kali per pengajuan; qty satuan dasar, paling banyak 4 desimal |

Tidak ada harga, PPN, PPh atau lot. Lot dipilih gudang di Delivery Note.

## 3. Status

Draft → **Ajukan** → Diajukan → **Setujui** → Open → **Tutup** (dengan alasan) → Ditutup.
Batalkan (Draft) dan Tolak (Diajukan) final, dengan alasan.

Ajukan memeriksa ulang semua aturan (customer atau barang bisa saja dinonaktifkan sejak Draft). **Tidak ada langkah yang memposting**: tidak ada jurnal, stok atau AR item.

## 4. Pengiriman: Delivery Note `return_redelivery` (P407)

Gudang membuka **Persediaan › Delivery Note › Buat Delivery Note**, memilih Tujuan *Pengiriman Kembali Retur*, lalu Pengajuan yang Open (`/inventory/delivery-note/new?purpose=return_redelivery&source=<id>`).

| Langkah | Isi |
| --- | --- |
| Gudang | **Dipilih di Delivery Note** (tidak ada Delivery Order); Gudang Transit tidak bisa dipilih |
| Baris | Terisi sisa tiap baris Pengajuan; boleh dikurangi, tidak melebihi sisa (Delivery Note lain, Draft atau Diposting, ikut memegang) |
| Lot | Lot berstatus Tersedia di gudang itu, lewat *Pilih Lot* / *Isi FEFO*; mengganti gudang mengosongkan lot |
| Nomor | Seri biasa `SJ/YYYY/MM/NNNN`, karena tidak ada pajak |

**Posting** sama dengan pengiriman penjualan: stok keluar di rata-rata bergerak, jurnal **Dr HPP / Cr Persediaan** (Kategori Item, lalu Account Mapping). Barang yang dibawa bernilai 0 (Barang Jadi Makloon) keluar tanpa jurnal. Tidak ada Invoice.

Posting menambah **Terkirim** di baris Pengajuan. Saat semua baris terkirim, Pengajuan **Ditutup sendiri** (Riwayat: *Ditutup — seluruhnya terkirim*). Tutup manual ditolak selama masih ada Delivery Note Draft atasnya.

**Penutupan HPP** membaca qty terjual bersih = Delivery Note `sales_delivery` + `return_redelivery` − Receipt Note `sales_return` (SR30). Barang yang diretur lalu dikirim lagi tidak menurunkan HPP.

`db:reconcile` memeriksa Terkirim tiap baris = Delivery Note yang diposting, dan Pengajuan Open yang sudah terkirim penuh harus Ditutup.
