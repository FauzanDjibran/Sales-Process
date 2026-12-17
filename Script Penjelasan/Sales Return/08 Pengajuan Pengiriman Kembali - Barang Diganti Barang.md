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

## 4. Sesudahnya (langkah 14, belum dibuat)

Gudang mengirim pengajuan Open dengan **Delivery Note purpose `return_redelivery`**, tanpa Delivery Order dan tanpa Invoice. Delivery Note menulis `delivered_qty` per baris; pengajuan Ditutup sendiri saat terkirim penuh. Penutupan HPP membaca pengiriman ini sebagai qty terjual (SR30), supaya barang yang diretur lalu dikirim lagi tidak menurunkan HPP.
