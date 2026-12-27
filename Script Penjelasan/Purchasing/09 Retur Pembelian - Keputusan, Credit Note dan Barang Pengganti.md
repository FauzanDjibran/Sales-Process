# 09 Retur pembelian — keputusan, Credit Note dan barang pengganti

> P384, P385, P423, P424. Rencana dan pohon keputusan: `docs/pembelian/Purchase-Return-Decision-Plan.md`. Bentuknya cermin retur penjualan (`Script Penjelasan/Sales Return/` 08 dan 09).

## 1. Urutan

1. **Purchase Return** `RTB/…` (Pembelian › Retur) disetujui. Tidak memposting apa pun.
2. **Delivery Note** tujuan *Retur Pembelian* mengeluarkan barang. Saat diposting, tiap baris dinilai: sudah ditagih supplier atau belum.
3. **Belum ditagih:** selesai. Invoice Pembelian menagih qty terima dikurangi retur.
4. **Sudah ditagih:** nilainya menunggu di **Penampung Retur Pembelian**, lalu **Keputusan Retur Pembelian** `KRB/…` menentukan hasilnya, boleh bertahap.

| Hasil | Dijalankan oleh |
| --- | --- |
| **Ganti Uang** | Credit Note Pembelian, dibuat manual dari keputusan; satu per Invoice, qty terkunci |
| **Ganti Barang** | Receipt Note tujuan *Penerimaan Retur Pembelian*, No. Stok baru, boleh bertahap |
| **Dikembalikan** | Receipt Note yang sama, hanya No. Stok yang dulu dikirim; status stok boleh diubah |

Keputusan menutup sendiri setelah semua barisnya dijalankan. *Tutup* mengembalikan qty yang belum dijalankan ke saldo.

## 2. Contoh angka

Beli 100 pcs × 10.000, PPN efektif 11 %, sudah ditagih. Diretur 30: 15 uang, 10 barang, 5 dikembalikan. Rata-rata gudang saat keluar 10.200.

| Langkah | Debit | Kredit | Penampung |
| --- | --- | --- | --: |
| Delivery Note 30 | Penampung 300.000 · Selisih Retur Pembelian 6.000 | Persediaan 306.000 | 300.000 |
| Credit Note 15 | Hutang Usaha 166.500 | Penampung 150.000 · PPN Masukan 16.500 | 150.000 |
| Receipt Note 10 | Persediaan 100.000 | Penampung 100.000 | 50.000 |
| Receipt Note 5 | Persediaan 50.000 | Penampung 50.000 | 0 |

**Yang ditahan adalah nilai saat diterima** (harga PO), bukan rata-rata gudang. Selisihnya diakui saat barang keluar, jadi langkah berikutnya tidak menimbulkan selisih baru. Contoh ini dijalankan `tests/purchase-return-decision.test.ts`, bersama pembelian per box dengan PPh dan pembelian USD.

## 3. Yang perlu diketahui

- Credit Note menghasilkan **kredit supplier terbuka** (item *Retur* di Buku Hutang). Invoice tidak dipotong otomatis; pemakaian dan pengembalian dananya belum dibangun.
- Receipt Note dari keputusan **bukan penerimaan PO**: qty diterima PO tidak bertambah, tidak ditagih, dan belum bisa diretur lagi.
- **Tab *Posisi Retur*** di Purchase Return menunjukkan tiap barang: Dikirim · Sebelum Invoice · Belum Diputuskan · tiap hasil *dijalankan / diputuskan*.
- Akun yang harus diisi di Account Mapping: *Penampung Retur Pembelian* dan *Selisih Retur Pembelian*.
