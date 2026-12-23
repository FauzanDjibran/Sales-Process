# 09 Keputusan Retur — ganti uang, ganti barang, atau dikembalikan

> P413, P418, langkah 16 (P420). Menu **Penjualan › Retur › Keputusan Retur**, nomor `KRT/YYYY/MM/NNNN` (satu seri, tanpa `-NP`), tabel `sal_return_decision(_line)`. Rencana lengkap dan jurnal tiap cabang: `docs/penjualan/Sales-Return-Decision-Plan.md`.

## 1. Kapan dipakai

Barang retur sudah diterima gudang **dan sudah ditagih saat kembali**. Barang yang kembali sebelum ditagih tidak perlu keputusan: Invoice cukup menagih sisanya (script 03).

| Hasil | Artinya |
| --- | --- |
| **Ganti Uang** (`Refund`) | Nilainya dikreditkan ke customer |
| **Ganti Barang** (`Replacement`) | Dikirim barang lain, item yang sama |
| **Dikembalikan** (`SentBack`) | Klaim tidak diterima; barang yang sama dikirim balik |

*Ditolak* adalah status dokumen (persetujuannya ditolak), bukan hasil.

**Dokumen ini tidak memposting apa pun.** Yang memposting adalah dokumen yang menjalankannya: Credit Note atau Delivery Note (script 08).

## 2. Isi dokumen

| Bagian | Isi |
| --- | --- |
| Receipt Note | Satu Receipt Note retur yang diposting, terkunci setelah disimpan. Hanya yang masih punya sisa yang ditawarkan |
| Tanggal | Tidak sebelum tanggal terima |
| Alamat Kirim | Hanya bila ada baris Ganti Barang atau Dikembalikan; dimulai dari alamat Sales Return |
| Barang | Baris Receipt Note, hasil, qty satuan dasar (paling banyak 4 desimal). *Bagi* memecah satu barang ke hasil lain; satu hasil sekali per barang |

## 3. Saldo

```
sisa = qty diterima
     − keputusan Draft, Diajukan, Open (qty baris)
     − keputusan Ditutup (hanya settled_qty)
     − Credit Note lama yang dibuat tanpa keputusan
```

Contoh, 30 pcs diterima:

| Langkah | Sisa |
| --- | --: |
| Keputusan pertama: Ganti Uang 15 (Draft) | 15 |
| Keputusan kedua: Ganti Barang 10, Dikembalikan 5 | 0 |
| Keputusan ketiga: 1 pcs | ditolak: *Melebihi sisa* |
| Keputusan kedua ditutup setelah 4 pcs dijalankan | 11 |

Saldo diperiksa saat simpan dan saat Ajukan, dengan PO Customer-nya dikunci, sehingga dua orang tidak bisa mengambil sisa yang sama. Contoh ini dijalankan `tests/return-decision.test.ts`.

## 4. Status

Draft → **Ajukan** → Diajukan → **Setujui** → Open → **Tutup** (dengan alasan) → Ditutup.
Batalkan (Draft) dan Tolak (Diajukan) final dengan alasan, dan mengembalikan seluruh qty ke saldo. Keputusan **menutup sendiri** setelah semua barisnya dijalankan.

## 5. Di mana terlihat

- **Ubin *Retur Menunggu Keputusan*** di register: semua barang yang belum dipegang keputusan atau Credit Note mana pun.
- **Tab *Posisi Retur*** di Sales Return, satu baris per barang: Diterima · Sebelum Invoice · Belum Diputuskan · tiap hasil *dijalankan / diputuskan*. Hanya keputusan yang **disetujui** dihitung; Draft masih *Belum Diputuskan*. Credit Note lama tanpa keputusan terbaca sebagai Ganti Uang.
- **`db:reconcile`**: keputusan hidup ditambah Credit Note tanpa keputusan tidak melebihi qty diterima, dan hanya atas baris yang sudah ditagih.
