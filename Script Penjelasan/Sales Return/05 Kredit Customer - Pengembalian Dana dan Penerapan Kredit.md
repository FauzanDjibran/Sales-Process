# Kredit customer — Pengembalian Dana dan Penerapan Kredit

| Bagian | File |
| --- | --- |
| Penerapan Kredit | `src/lib/erp/ar-credit-application.ts`, `ar-credit-application-workflow.ts` |
| Satu jalan kredit memotong Invoice | `applyReturnCredit` (`src/lib/erp/ar-item.ts`) |
| Pengembalian Dana Customer | `src/lib/erp/cash-payment.ts` (purpose `customer_refund`) |
| Penahanan silang | `refundableCreditNotes` (`ar-credit-note.ts`), `draftRefundsByCreditNotes` (`cash-payment.ts`) |

Aturan: P295 (bagian refund), P329, P330, P332, P335, P431, SR10–SR17. Angka contoh diuji
`tests/sales-return.test.ts`.

## 1. Yang perlu dipahami

Kredit customer = saldo AR item *Retur* sebuah Credit Note yang sudah diposting. Hanya ada dua jalan
untuk memakainya:

| Jalan | Dokumen | Efek |
| --- | --- | --- |
| Dikembalikan | Pengeluaran *Pengembalian Dana Customer* `BKK/…` | uang keluar, item Retur turun |
| Dipotongkan | **Penerapan Kredit** `PKR/…` | item Retur dan item Invoice turun bersama |

Credit Note sendiri **tidak pernah** memotong Invoice (P330), dan Invoice **tidak punya** isian
kredit (P329, SR15).

## 2. Pengembalian Dana Customer

- Purpose `customer_refund` di Pengeluaran. Partner Customer. Untuk Credit Note **tanpa pajak**.
- Pilihannya memuat Credit Note dengan kredit terbuka. Sejak P431 tujuan yang sama juga mengembalikan
  sisa Uang Muka, yang memakai PPN dan PPh; itu di luar script ini.
- Tidak melebihi sisa kredit; saldo Kas & Bank tidak boleh minus.

```
Dr  Piutang Usaha (customer)     dibayar
    Cr  Kas & Bank                   dibayar
```

Item Retur mencatat *Pembayaran*: `paid_amount` naik, saldo turun.

## 3. Penerapan Kredit

1. **Satu customer dan satu currency**, dipilih sekali.
2. **Tiap baris = satu Credit Note → satu Invoice Penjualan terbuka, dengan nilai.** Pasangan yang
   sama hanya sekali. Sistem tidak memasangkan sendiri; memilih keduanya mengisi nilai terbesar yang muat.
3. **Boleh lintas PO Customer** (SR14). Item Retur tetap ber-scope order asalnya untuk laporan.
4. Tanggal tidak sebelum Credit Note atau Invoice-nya. Rupiah: nilai rupiah penuh.
5. **Bukan pembayaran.** `paid_amount` Invoice, DPP dan basis PPh-nya tidak berubah (SR16).

### Penahanan

```
kredit bebas  = saldo item Retur − Draft Penerapan lain − Draft Pengembalian Dana
Invoice bebas = saldo item Invoice − Draft Penerapan lain
```

Penerimaan tidak menahan apa pun (U28), jadi Draft yang Invoice-nya keburu dibayar ditolak saat Posting.

### Posting

Per baris, `applyReturnCredit`: *Retur Dipakai Invoice* di item Retur dan *Retur Diterapkan* di
item Invoice, saling menyebut.

| Currency | Jurnal |
| --- | --- |
| Rupiah | **tidak ada** — kedua sisi Piutang Usaha customer yang sama. Konfirmasi mengatakannya |
| Valas | Dr Piutang pada base item Retur / Cr Piutang pada base item Invoice ± Selisih Kurs per baris |

Draft → Diposting; *Batalkan* Draft dengan alasan. Izin `SALES_CREDIT_APPLICATION_*`.

## 4. Contoh, rupiah

Kelanjutan script 04, Invoice pertama sudah lunas.

| # | Kejadian | Item Retur | Item Invoice |
| --: | --- | --- | --- |
| 1 | 5 PCS lagi kembali; Credit Note C 5 PCS diposting | C: 5.550 | Invoice 1: 0 (lunas) |
| 2 | Pengembalian Dana 5.551 | ditolak, melebihi | |
| 3 | Pengembalian Dana 2.000 diposting: Dr Piutang 2.000 / Cr Kas & Bank 2.000 | C: 3.550 (`paid` 2.000) | |
| 4 | Delivery Note kedua 10 PCS, Invoice 2: DPP 10.000, PPN 1.100 | | Invoice 2: 11.100 |
| 5 | 5 PCS kembali; Credit Note D diposting, dibiarkan terbuka | D: 5.550 | Invoice 2 **tetap 11.100**; DPP penerimaan 5.000 |
| 6 | Draft Penerapan C → Invoice 2, 3.000 | C bebas 550; refund ditawarkan 550 | |
| 7 | Draft itu dibatalkan | C bebas 3.550 | |
| 8 | Penerapan C 3.550 + D 1.000 → Invoice 2, diposting, **tanpa jurnal** | C: 0, D: 4.550 | Invoice 2: **6.550** |

Sesudah langkah 8 penerimaan untuk Invoice 2 meminta 6.550, dengan DPP 5.000: penerapan tidak
menurunkan basis PPh, hanya Credit Note atas Invoice itu sendiri (D) yang menurunkannya.

## 5. Contoh, valas

Invoice 100 USD pada kurs 16.000 (base 1.600.000), PO Customer lain. Credit Note 40 USD pada kurs
15.000 (base 600.000). Penerapan 30,5 USD:

| Angka | Nilai |
| --- | ---: |
| Base item Retur dilepas: 30,5 × 15.000 | 457.500 |
| Base item Invoice dilepas: 30,5 × 16.000 | 488.000 |
| Selisih kurs (rugi) | 30.500 |

| Jurnal | Debit | Kredit |
| --- | ---: | ---: |
| Piutang Usaha (dari item Retur) | 457.500 | |
| Piutang Usaha (item Invoice) | | 488.000 |
| Selisih Kurs | 30.500 | |

Sisa: item Retur 9,5 USD / base 142.500; item Invoice 69,5 USD / base 1.112.000.
Kredit IDR tidak bisa memotong Invoice USD.

Catatan: contoh valas di test memakai Invoice dan Credit Note yang ditulis langsung ke database,
bukan yang diposting lewat form.

## 6. Layar

- Finance › Piutang › **Penerapan Kredit**: register dan form, baris dipilih dari kredit terbuka dan
  Invoice terbuka customer itu.
- Halaman Credit Note, tab **Penggunaan Kredit**: semua Penerapan dan Pengembalian Dana yang memakainya.

## 7. Belum dibangun (SR18)

Kredit sebagai sumber dana langsung di Penerimaan dari Customer. Di sisi pembelian, Credit Note Pembelian
sudah ada (`Purchasing/09`) dan supplier bisa mengembalikan uangnya (P431), tetapi penerapan kredit
ke Invoice Pembelian belum.

## 8. Cek

`npm run db:reconcile`: baris Penerapan posted = entri buku yang ditulisnya, di kedua item dan base-nya;
item Retur: asal − dipakai − dikembalikan = saldo; `paid_amount` item Retur = Pengembalian Dana posted.
