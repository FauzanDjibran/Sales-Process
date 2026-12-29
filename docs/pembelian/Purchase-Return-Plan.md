# Purchase Return — Plan & Outline Implementasi

> **§13 (P417, 23/12/2026): retur dimulai dari karantina; disepakati, belum dibangun.**
> **27/12/2026: §13 ditunda (user).** Kelanjutannya tanpa karantina ada di
> `Purchase-Return-Decision-Plan.md` (P424, dibangun). **PD2 tidak berlaku lagi:** Delivery Note
> retur tidak menerbitkan Credit Note; Credit Note dibuat manual dari keputusan.
>
> Status: **usulan; keputusan 10/12/2026 ada di §12 dan menggantikan teks di bawahnya
> bila berbeda. Belum ada yang dibangun.**
> Titik keputusan diberi nomor **PRx** dan pertanyaan terbuka **QP1…**.
> Setelah disetujui, keputusan masuk `Claude-ERP.md` §12 sebagai P3xx dan
> langkah build dicatat di §9 satu per satu saat selesai.
>
> Ini cermin `Sales-Return-Plan.md` (P287–P295) dan revisinya §12 (P298, P329–P332),
> dengan peran dibalik. Paket G1–G3 dari `Purchase-UOM-Plan.md` §5 dan SR18.

---

## 1. Ringkasan

Barang yang sudah diterima dari supplier (Receipt Note `purchase_receipt` posted)
dikembalikan ke supplier. Tiga dokumen, sama seperti retur penjualan:

| Langkah | Dokumen | Modul | Posting |
| --- | --- | --- | --- |
| 1 | **Purchase Return** (`RTB/…`, `RTB-NP/…`) | Pembelian | **tidak ada** — perintah / persetujuan |
| 2 | **Delivery Note** purpose `purchase_return` (`SJ/…`) | Persediaan | stock keluar + **Dr Barang Diterima Belum Ditagih / Cr Persediaan** ± selisih |
| 3 | **Debit Note Pembelian** (`DNP/…`) — hanya bila barangnya **sudah ditagih** | Finance › Invoice | **Dr Hutang Usaha / Cr Barang Diterima Belum Ditagih · Cr PPN Masukan**, AP item *Retur* |

Lalu, seperti P332 dan P295: kredit supplier dipakai lewat **Penerapan Debit Note**
ke Invoice Pembelian terbuka, atau dikembalikan tunai lewat Penerimaan
**Pengembalian Dana Supplier**.

Alasan dipisah (sama dengan SR1): Delivery Note dokumen logistik — kuantitas dan
nilai stock saja, tanpa harga beli, pajak atau hutang (P106); hutang dan PPN milik
Finance (P107). Retur barang yang belum ditagih tidak punya hutang atau PPN untuk
dikoreksi.

**Yang sudah tersedia dan dipakai ulang:** Delivery Note sudah standalone dengan
posting per purpose (P268, `PURPOSE_POSTING`; katalog `delivery-note-purposes.ts`
sudah menyebut `purchase_return`); AP item memakai enum yang sama dengan AR
(`ArItemType.Return`, `ReturnApplied` / `ReturnUsed` sudah ada); mesin Credit Note,
Penerapan Kredit dan Pengembalian Dana Customer tinggal dicerminkan.

---

## 2. Analisa akuntansi

### 2.1 Akun kliring sebagai poros (PR1)

Receipt Note memposting Dr Persediaan / **Cr Barang Diterima Belum Ditagih**
(GR/IR, nama supplier); Invoice Pembelian Dr GR/IR / Cr Hutang Usaha (P125, P128).
Usulan: **Delivery Note retur selalu mendebit GR/IR**, apa pun status tagihannya,
dan Debit Note mengkreditnya. Ini pola SAP (*return delivery* mengkredit GR/IR,
*credit memo* menutupnya) dan membuat Delivery Note tetap bebas hutang / pajak.

**Kasus A — diterima, belum ditagih.**

```
Delivery Note (purchase_return)
  Dr Barang Diterima Belum Ditagih (supplier)   nilai terima bagian yang diretur
     Cr Persediaan (kategori item)                  nilai yang dilepas pool
  Dr/Cr Selisih Retur Pembelian                     selisihnya (PR4)
```

Invoice Pembelian yang dibuat kemudian menagih **qty terima − qty diretur**
(cermin P291), sehingga GR/IR per supplier tetap bersih.

**Kasus B — sudah ditagih.** Jurnal Delivery Note sama; GR/IR supplier sementara
bersaldo debit sampai Debit Note diposting:

```
Debit Note Pembelian
  Dr Hutang Usaha (supplier)        DPP + PPN − PPh bagian yang diretur
  Dr Hutang PPh (per Jenis PPh)     PPh bagian yang diretur (bila Invoice memotong)
     Cr Barang Diterima Belum Ditagih   DPP bagian yang diretur
     Cr PPN Masukan                     PPN bagian yang diretur
```

Cek reconcile berubah menjadi: GR/IR per supplier = receipt posted − invoice posted
− retur keluar + Debit Note posted (§8).

### 2.2 Nilai barang yang keluar (PR4) — keputusan penting

P114 menyatakan *retur pembelian keluar di nilai penerimaannya, selisihnya ke akun
varians*. Pool moving average sudah bergerak sejak barang masuk, jadi ada dua
angka:

- **nilai terima** = cumulative share `base_cost_amount` baris tracking Receipt Note
  asal (P112), sehingga retur penuh tepat sama dengan yang masuk;
- **nilai lepas** = r = round(V × q ÷ Q) dari pool saat diposting (`issueStock`
  apa adanya; pool habis melepas V utuh).

| Opsi | Isi | Catatan |
| --- | --- | --- |
| **A (rekomendasi)** | Stock keluar di **nilai lepas** (pool tidak disentuh aturan lain); GR/IR didebit **nilai terima**; selisihnya ke akun **Selisih Retur Pembelian** | Q dan V pool tetap mengikuti aturan P114 tanpa pengecualian; GR/IR menutup tepat; kalimat P114 terpenuhi |
| B | Pool melepas **nilai terima** (V − nilai terima), tanpa selisih | Rata-rata sisa stock ikut berubah; perlu jalur `issueStock` baru yang menerima nilai; bisa membuat V negatif bila harga turun banyak |

Akun selisih: usulan mapping baru *Account Selisih Retur Pembelian* di kartu
Pembelian; alternatif memakai *Selisih Persediaan* (P318). Tetap PR4.

### 2.3 Lot dan kuantitas

- Barang keluar dengan **No. Stok yang diterima** di baris Receipt Note asal (baris
  `log_receipt_note_tracking`), dari bucket mana pun yang kini memegangnya (gudang,
  lokasi, **status apa pun**: barang Karantina / Diblokir justru yang biasa
  diretur). Per baris tracking: ≤ yang masuk − yang sudah diretur, dan ≤ saldo
  bucket (barang yang sudah terpakai atau terjual tidak bisa diretur).
- **Dua kuantitas** (P320): retur diketik dalam **satuan PO** (kuantitas komersial,
  yang dikredit); kuantitas dasar = cumulative share `base_qty` baris Receipt Note,
  sehingga baris yang ditimbang (P321) pun kembali tepat saat diretur penuh. Lot
  dibagi dalam satuan dasar.
- **Bonus** (`purchase_bonus`, nilai 0, P321) tidak ada di baris Receipt Note —
  **tidak diretur di fase ini** (QP3).

### 2.4 Harga dan angka Debit Note

Dari baris **Invoice Pembelian** yang menagih baris Receipt Note itu, dengan
cumulative share atas kuantitasnya (P112, `tax_concept.md` §7.5): DPP (harga PO,
B29a), PPN, dan PPh per Jenis PPh. Retur penuh = persis angka baris Invoice;
tidak ada pembulatan bertumpuk. Selisih tagihan supplier (toleransi, P128) **tidak
ikut dibalik** — itu milik Invoice, bukan barang.

### 2.5 Kredit supplier (PR6)

Cermin SR2 + SR11–SR12: Debit Note posted melahirkan **satu AP item tipe *Retur***
(arah Decrease, seperti Uang Muka Pembelian), **terbuka penuh**, tidak pernah
otomatis memotong Invoice. Dipakai lewat dokumen **Penerapan Debit Note** ke
Invoice Pembelian terbuka mana pun dari supplier dan currency yang sama, lintas
PO (cermin P332), atau dikembalikan tunai lewat Penerimaan *Pengembalian Dana
Supplier* (cermin P295). Per supplier: Hutang Usaha di GL = Σ item Invoice − Σ item
Retur (dan Uang Muka di akunnya sendiri).

### 2.6 Multi-currency

Semua pada kurs PO (MC7, MC8): nilai terima di base sudah = DPP PO × kurs PO,
Invoice dan Debit Note memakai kurs yang sama, jadi GR/IR menutup tepat di base.
Selisih kurs baru timbul saat kredit diterapkan ke Invoice ber-kurs lain atau
dikembalikan tunai (pola P332 / P273).

---

## 3. Analisa perpajakan Indonesia

- **Nota Retur dibuat oleh pembeli PKP** — di sini **kita** (di Coretax), mengurangi
  **PPN Masukan pada masa nota retur dibuat**, merujuk faktur pajak supplier (No.
  Faktur Pajak Supplier sudah disimpan di Invoice Pembelian, P128). Debit Note
  menyimpan **No. / Tgl Nota Retur** yang kita buat (opsional selama modul Pajak
  disembunyikan, MC19; PR8).
- Supplier **non-PKP** / Invoice tanpa PPN: tidak ada Nota Retur, Debit Note tanpa
  PPN.
- **Hanya BKP**; jasa yang batal memakai Nota Pembatalan — di luar plan ini, jadi
  baris **Jasa tidak bisa diretur** (PR3).
- **PPh** yang kita potong dibukukan di Invoice (B31). Retur menurunkan basisnya:
  Debit Note membalik bagian PPh (§2.1). Bila PPh sudah disetor / bukti potong
  sudah terbit, perlu pembetulan — dicatat, belum dibangun (QP2, menunggu modul
  Pajak). Untuk barang biasanya tidak ada PPh pembelian, jadi kasus ini jarang.
- **Kasus A**: belum ada faktur masukan yang dikreditkan → tidak ada Nota Retur;
  Invoice menagih bersih.

---

## 4. Dokumen 1 — Purchase Return

`pur_return(_line)`, `RTB/YYYY/MM/NNNN` dan `RTB-NP/…` mengikuti PO (P109). Menu
**Pembelian › Purchase Return** (`/purchasing/return`). Prefiks `PR` sudah milik
Purchase Request (PR9).

**Header:** Purchase Order (dipilih sekali, terkunci; Open atau Ditutup), Supplier
(dari PO), Tanggal, Alasan Retur (daftar tetap di kode: *Rusak*, *Salah Kirim*,
*Kadaluarsa*, *Tidak Sesuai Spesifikasi*, *Lebih Kirim*, *Lainnya* + keterangan),
No. Retur dari Supplier / RMA (opsional), Catatan.

**Baris:** dipilih di dialog dari **baris Receipt Note `purchase_receipt` posted**
milik PO itu (No. RN, Tanggal Terima, Barang, Qty Terima, *Sudah Diretur*, *Sisa*,
*Ditagih* — Invoice disusun oleh halaman dari modul invoice). Hanya baris stock
(Kelola Stok). Per baris qty dalam satuan PO; lot dipilih di Delivery Note. Retur
hidup atas satu baris RN ≤ yang diterima; dicek saat simpan dan Ajukan di bawah
kunci PO.

**Siklus (PR2):** Draft → Ajukan → Diajukan → Setujui → Open → Ditutup (otomatis
saat semua sudah keluar, atau Tutup dengan alasan); Batalkan / Tolak final. Tutup
ditolak selama ada Delivery Note Draft. **Tidak memposting apa pun.** Izin
`PURCHASE_RETURN_VIEW / _CREATE / _EDIT / _SUBMIT / _APPROVE / _CANCEL / _CLOSE`.

**Ditulis balik:** `shipped_qty` (+ base) di `pur_return_line` lewat
`recordPurchaseReturnShipped`; `returned_qty` / `returned_base_qty` di
`log_receipt_note_line` lewat fungsi modul Receipt Note.

**Penggantian barang (PR5):** fase pertama **tidak** — `received_qty` PO tidak
diturunkan; pengganti dikirim lewat PO baru. Opsi lanjut *Ganti Barang* menurunkan
`received_qty` sehingga PO yang sama bisa diterima lagi (menyentuh tutup otomatis
PO dan pembagian kumulatif Receipt Note, jadi fase terpisah).

---

## 5. Dokumen 2 — Delivery Note purpose `purchase_return`

Katalog `delivery-note-purposes.ts` mendapat purpose kedua; `PURPOSE_POSTING`
mendapat `purchase_return`; bagian bersama (issue per baris tracking, jumlah baris
dan header) tetap satu.

| Hal | `sales_delivery` (ada) | `purchase_return` (baru) |
| --- | --- | --- |
| Sumber | Delivery Order terbit | **Purchase Return Open** |
| Partner | Customer | Supplier |
| Nomor | `SJ/…`, `SJ-NP/…` mengikuti CO | `SJ/…`, `SJ-NP/…` mengikuti PO (PR7) |
| Gudang | dari DO | dipilih; default gudang Receipt Note asal |
| Lot | stock Tersedia, FEFO | **hanya No. Stok baris tracking RN asal**, status apa pun |
| Nilai | pool (HPP) | pool (nilai lepas) + nilai terima untuk GR/IR (§2.2) |
| Jurnal | Dr HPP / Cr Persediaan | **Dr GR/IR (supplier) / Cr Persediaan ± Selisih Retur Pembelian** |
| Tulis balik | `delivered_qty` DO | `shipped_qty` Purchase Return, `returned_qty` baris RN |
| Ditagih | ya | tidak |

Tabel: `log_delivery_note_tracking.source_tracking_id` (baris tracking RN asal,
lemah) dan `log_delivery_note_line.base_return_amount` (nilai terima, untuk GR/IR
dan reconcile). Posting di bawah kunci PO, dry run (P103), period dipegang (P222).

---

## 6. Dokumen 3 — Debit Note Pembelian, dan kreditnya

**Debit Note Pembelian** (`fin_ap_debit_note(_line)`, `DNP/…` / `DNP-NP/…`,
Finance › Invoice). Nama mengikuti SR18 (praktik Indonesia: nota pembeli ke
supplier mengurangi hutang), bukan arti Odoo.

- Satu **Invoice Pembelian** posted (beberapa Debit Note per Invoice boleh, seperti
  P292 sebagaimana dibangun); barisnya **baris Invoice**: ruang = yang keluar
  setelah ditagih (`returned_qty` RN di atas yang ditagih bersih) − Debit Note hidup
  lain; form mengisi seluruh sisanya.
- Angka §2.4, disimpan dengan `base_` (P271, P331). No. / Tgl Nota Retur kita.
- Draft → Posting → Posted, Batalkan Draft. Posting di bawah kunci PO: jurnal §2.1,
  AP item *Retur* terbuka (`fin_ap_item`, scope PO). Izin
  `PURCHASE_DEBIT_NOTE_VIEW / _CREATE / _EDIT / _POST / _CANCEL`.

**Penerapan Debit Note** (`fin_ap_debit_application(_line)`, `PDN/…`, Finance ›
Invoice), cermin P332: satu supplier, satu currency; baris = item Retur terbuka →
Invoice Pembelian terbuka, lintas PO; Draft menahan; Posting dua event per baris
(`applyReturnCredit` versi AP); rupiah tanpa jurnal, valas dua kaki Hutang ±
Selisih Kurs. Bukan pembayaran: `paid_amount` tidak berubah.

**Pengembalian Dana Supplier** — purpose Penerimaan baru `supplier_refund`
(`BKM/…`, partner Supplier, tanpa pajak): Dr Kas & Bank / Cr Hutang Usaha,
*Pembayaran* pada item Retur (cermin `customer_refund`, P295).

**Dampak ke dokumen lain:** Pengeluaran membaca Invoice Pembelian seharga total −
retur diterapkan (cermin P293; pembayarannya tunai saja, B27, jadi tidak ada
basis PPh di sana); status bayar Invoice ikut. Buku / Saldo / Umur Hutang memuat
item Retur, Umur Hutang dengan kolom *Kredit Retur* (cermin P293). Halaman Debit
Note mendapat tab *Penggunaan Kredit* (cermin P335).

---

## 7. Skema (ringkas)

| Tabel / kolom | Baru / ubah |
| --- | --- |
| `pur_return(_line)` (header §4, status, `status_reason`; baris: RN line lemah, item, uom, `qty`, `base_qty`, `shipped_qty`, `shipped_base_qty`) | baru |
| `log_receipt_note_line.returned_qty`, `returned_base_qty` | baru, CHECK ≤ qty / base_qty |
| `log_delivery_note_tracking.source_tracking_id`, `log_delivery_note_line.base_return_amount` | baru |
| `fin_ap_debit_note(_line)` (angka + `base_`, `invoice_id`, `journal_id`, Nota Retur) | baru |
| `fin_ap_debit_application(_line)` | baru |
| enum status `PurchaseReturnStatus`, `DebitNoteStatus` | baru (atau pakai ulang enum Sales Return / Credit Note bila sama persis) |
| `sys_doc_type`: Purchase Return, Debit Note Pembelian, Penerapan Debit Note — di **akhir** seed | seed |
| Account Mapping: *Selisih Retur Pembelian* (PR4) | seed / mapping, starter chart |

`DBML/erp.dbml.md` di commit yang sama dengan migrasinya; `tests/module-boundaries.test.ts`.

---

## 8. `db:reconcile` (bertambah per langkah)

- Retur hidup atas satu baris RN ≤ yang diterima; `shipped_qty` = Σ Delivery Note
  retur posted; `returned_qty` RN = sama; lot tidak keluar melebihi yang masuk.
- Delivery Note retur posted: GR/IR didebit = Σ `base_return_amount`; Persediaan
  dikredit = stock dilepas; selisih = keduanya.
- **GR/IR per supplier = receipt − invoice − retur keluar + Debit Note** (mengganti
  cek P129).
- Qty Invoice Pembelian di antara qty RN − retur dan qty RN (cermin P291).
- Debit Note hanya mengkredit yang keluar setelah ditagih; header = Σ baris; punya
  item Retur dan jurnal.
- Hutang Usaha per supplier = item Invoice − item Retur; sisa Invoice = total −
  dibayar − retur diterapkan; item Retur `asal − ReturnUsed − refund = saldo`.
- PPN Masukan GL + PPN Debit Note = PPN Invoice.

---

## 9. Langkah build

Satu commit per langkah, berhenti untuk review (*phase review gate*); reconcile dan
test ikut di setiap langkah.

| # | Langkah | Selesai bila |
| --- | --- | --- |
| 0 | Keputusan PR1–PR9 dicatat di `Claude-ERP.md` §12 | user setuju |
| 1 | **Purchase Return** — skema, modul, workflow, form + dialog pilih RN, register, izin, menu — **selesai 10/12/2026 (P384)** | buat → ajukan → setujui di browser; batas qty dicek |
| 2 | **Delivery Note `purchase_return`** — purpose, lot dari tracking RN, status apa pun, nilai lepas vs nilai terima, jurnal GR/IR, tulis balik, tutup otomatis — **backend dan form selesai 10/12/2026 (P385); hook Credit Note 16/12/2026 (P393)** | stock keluar dari No. Stok yang sama; jurnal dan Kartu / Nilai Persediaan benar; weighed line kembali tepat |
| 3 | **Invoice Pembelian menagih qty bersih** (Kasus A) + cek GR/IR baru — **selesai 16/12/2026 (P392)** | GR/IR per supplier bersih setelah retur sebelum tagih |
| 4 | **Debit Note Pembelian** (dibangun sebagai *Credit Note Pembelian*, PD1) — skema, AP item *Retur*, jurnal + PPh, dry run, register; Pengeluaran dan laporan Hutang membaca retur — **selesai 16/12/2026 (P393)**; Pengeluaran tidak berubah karena kredit belum diterapkan ke Invoice (langkah 5) | Kasus B belum bayar, lunas, USD benar |
| 5 ✓ P432 | **Penerapan Debit Note** (dibangun sebagai *Penerapan Kredit Pembelian*) + tab Penggunaan Kredit | kredit PO A memotong Invoice PO B; rupiah tanpa jurnal |
| 6 ✓ P431 | **Pengembalian Dana Supplier** (Penerimaan `supplier_refund`) | refund menutup item Retur; Kas & Bank naik |

Tes: `tests/purchase-return-flow.test.ts` (Kasus A, Kasus B, retur sebagian dua
kali → penuh tepat di angka Invoice, baris ditimbang, USD).

---

## 10. Titik keputusan untuk user

| # | Pertanyaan | Rekomendasi |
| --- | --- | --- |
| PR1 | Tiga dokumen (Purchase Return → Delivery Note → Debit Note), dengan Delivery Note selalu mendebit GR/IR | Ya — cermin SR1, pola SAP |
| PR2 | Purchase Return dengan persetujuan (Ajukan → Setujui) | Ya, seperti Sales Return |
| PR3 | Hanya baris Barang Kelola Stok yang bisa diretur (bukan Barang non-stock, bukan Jasa) | Ya untuk fase ini |
| PR4 | Nilai keluar: pool melepas nilai rata-rata, GR/IR di nilai terima, selisih ke akun baru *Selisih Retur Pembelian* | Opsi A, akun baru |
| PR5 | Penggantian barang di PO yang sama | Tidak di fase ini; PO baru |
| PR6 | Debit Note = kredit terbuka (AP item *Retur*), dipakai lewat Penerapan Debit Note atau refund, tanpa potong otomatis | Ya — cermin SR11–SR13, P330 |
| PR7 | Delivery Note retur memakai seri `SJ/…` yang sama | Ya (P106: satu seri per dokumen) |
| PR8 | No. Nota Retur kita di Debit Note opsional sampai modul Pajak dibuka | Ya |
| PR9 | Prefiks `RTB/…` (Purchase Return), `DNP/…` (Debit Note), `PDN/…` (Penerapan) | Ya |

## 11. Pertanyaan terbuka

| # | Hal |
| --- | --- |
| QP1 | Retur atas faktur masukan yang sudah dikreditkan di SPT masa lalu — cukup Nota Retur masa berjalan? (konsultan) |
| QP2 | Pembetulan bukti potong PPh yang sudah terbit saat retur (menunggu modul Pajak) |
| QP3 | Retur barang bonus (`purchase_bonus`, nilai 0) — perlu atau tidak |
| QP4 | Kekurangan timbang (Q10 `Purchase-UOM-Plan.md`) — tetap di luar; bukan retur |

---

## 12. Keputusan 10/12/2026 (menyesuaikan rencana ke penjualan terkini)

Rencana di atas ditulis sebelum P329–P332 dan P381. Keputusan user:

| # | Keputusan |
| --- | --- |
| PD1 | **Nama: Credit Note Pembelian**, bukan Debit Note. `fin_ap_credit_note(_line)`, `CNP/…` / `CNP-NP/…`, Finance › Invoice, izin `PURCHASE_CREDIT_NOTE_*`; kode modul `ap-credit-note.ts`, cermin `ar-credit-note.ts`. Di §2, §6, §8, §9 baca *Debit Note* sebagai *Credit Note Pembelian*; *Penerapan Debit Note* menjadi *Penerapan Kredit Pembelian* (nanti). |
| PD2 | **Delivery Note retur menerbitkan Credit Note Pembelian otomatis hanya bila barangnya sudah ditagih** (cermin P381 / SR19–SR22): dalam transaksi posting yang sama, satu per Invoice Pembelian posted yang menagih baris Receipt Note itu, angka bagian kumulatif baris Invoice, hook `creditReturn` diisi Server Action (modul Persediaan tidak memanggil Finance). Konfirmasi Posting menampilkan kedua jurnal (dry run). **Bila belum ditagih: tidak ada Credit Note** — hanya stock dan GR/IR dibalik, dan Invoice berikutnya menagih qty bersih (Kasus A). |
| PD3 | **PR4 opsi A dengan akun baru** *Selisih Retur Pembelian* (Account Mapping kartu Pembelian, starter chart). |
| PD4 | **Cakupan build sekarang:** langkah 1 (Purchase Return), 2 (Delivery Note `purchase_return`), 3 (Invoice Pembelian menagih qty bersih) dan 4 (Credit Note Pembelian, termasuk AP item *Retur* terbuka, jurnal, Pengeluaran dan laporan Hutang membaca retur). **Ditunda:** Penerapan Kredit Pembelian dan Pengembalian Dana Supplier (langkah 5–6). Kredit hanya terbuka; tidak pernah memotong Invoice otomatis (P330). *Keduanya sudah dibangun 29/12/2026: P432, P431.* |
| PD5 | PR2, PR3, PR5, PR7, PR8, PR9 dan QP1–QP4 **tetap seperti rekomendasi** kecuali dikoreksi user; prefiks Purchase Return `RTB/…` dan Delivery Note memakai seri `SJ/…`. |

---

## 13. Karantina sebelum retur (P417)

> **Disepakati 23/12/2026 (user), belum dibangun.** Mengubah §1–§6 dan §12: retur
> dimulai dari barang yang **sudah ada di karantina**, bukan dari gudang. PD2 tetap
> (Credit Note terbit dari pengiriman untuk barang yang sudah ditagih).

### 13.1 Karantina

- **Kotak terpisah dari gudang**, dengan buku sendiri: **tiap bucket punya qty dan
  nilainya sendiri**, seperti buku produksi. Mengambil q melepas round(V × q ÷ Q),
  V utuh bila bucket habis. Rata-rata gudang tidak terpengaruh selama barang di sana.
- **QC Inspection tetap hanya mengubah status** (tanpa jurnal). Barang baru pindah
  lewat dokumen **Issue Karantina**, dari status stok apa pun (biasanya *Diblokir*),
  keluar gudang pada rata-rata saat itu.
- Akun sendiri, **Persediaan Karantina**, sehingga GL = Σ bucket.
- **Kembali ke gudang** pada nilai bucketnya saat itu, seperti penerimaan, sehingga
  rata-rata gudang berubah. Tidak ada selisih yang dijurnal.
- Supplier, harga beli dan status invoice dibaca dari No. Stok lewat Receipt Note asal.

### 13.2 Alur

```
QC Inspection (status saja)
Issue Karantina ................................... [J1]
├─ Lolos, kembali ke gudang ....................... [J9]
├─ Dimusnahkan tanpa retur ........................ [J8]
└─ Purchase Return (disetujui): dipecah jadi bucket retur, tanpa jurnal
     ├─ Ganti barang, barang belum dikirim ........ [J2]
     ├─ Surat Jalan: bucket retur → KLAIM ......... [J3]
     │    ├─ Ganti uang (Credit Note) ............. [J4]
     │    ├─ Ganti barang ......................... [J5]
     │    └─ Ditolak: dikirim balik [J6] / direlakan [J7]
     ├─ Musnahkan: tanpa ganti [J8] / tetap diganti [J3]
     └─ Batal: sisa kembali ke bucket karantina ... tanpa jurnal
```

Keputusan atas retur dicatat di **Dokumen Keputusan**, bertahap. Dua hal berjalan
sendiri-sendiri: nasib barang (di karantina, dikirim, dimusnahkan) dan ganti rugi
(belum, barang, uang, tidak diganti). Ganti uang hanya untuk qty yang sudah di Klaim.
Pengganti diterima sendiri, **bukan penerimaan PO**: tidak menambah qty diterima dan
tidak bisa ditagih.

### 13.3 Jurnal

| Kode | Kejadian | Debit | Kredit |
| --- | --- | --- | --- |
| J1 | Issue Karantina | Persediaan Karantina | Persediaan |
| J2 | Pengganti diterima, barang masih di karantina | Persediaan | Persediaan Karantina |
| J3 | Surat jalan | Klaim Retur Supplier | Persediaan Karantina |
| J4 | Credit Note | Hutang Usaha | Klaim Retur Supplier, PPN Masukan (± Selisih Retur Pembelian) |
| J5 | Pengganti diterima, barang sudah dikirim | Persediaan | Klaim Retur Supplier |
| J6 | Barang dikirim balik | Persediaan Karantina | Klaim Retur Supplier |
| J7 | Klaim direlakan | Beban Retur | Klaim Retur Supplier |
| J8 | Musnah | Beban Pemusnahan | Persediaan Karantina |
| J9 | Kembali ke gudang | Persediaan | Persediaan Karantina |

Purchase Return dan Dokumen Keputusan tidak menjurnal, kecuali ganti uang **sebelum
ditagih**: Dr Barang Diterima Belum Ditagih / Cr Klaim, dan Invoice menagih qty bersih.

### 13.4 Contoh

Beli 1.000 pcs × 10.000, sudah ditagih, PPN 11 %. 150 pcs masuk karantina, 100 diretur.

| Langkah | Karantina: qty / nilai | Retur: fisik / belum diganti / nilai | Klaim: belum diganti / nilai |
| --- | --- | --- | --- |
| Issue 150 pcs (J1) | 150 / 1.500.000 | – | – |
| Retur 100 pcs | 50 / 500.000 | 100 / 100 / 1.000.000 | – |
| Pengganti 20 (J2) | 50 / 500.000 | 100 / 80 / 800.000 | – |
| Surat jalan 50 (J3) | 50 / 500.000 | 50 / 40 / 400.000 | 40 / 400.000 |
| Ganti uang 30 (J4: 333.000 / 300.000 + 33.000) | 50 / 500.000 | 50 / 40 / 400.000 | 10 / 100.000 |
| Ganti barang 10 (J5) | 50 / 500.000 | 50 / 40 / 400.000 | 0 / 0 |
| Musnah sisa retur (J8) | 50 / 500.000 | 0 / 0 / 0 | 0 / 0 |
| 50 pcs lolos (J9) | 0 / 0 | – | – |

Akhir 1.500.000 = barang pengganti 300.000 + lolos 500.000 + potong hutang 300.000
+ beban pemusnahan 400.000.

### 13.5 Belum dibahas (sebelum dibangun)

Skema tabel, nama dan nomor dokumen, izin, langkah build, data retur yang sudah
dibangun (P384–P393), multi-currency, barang tanpa Kelola Stok, dan penerapan cara
yang sama di luar pembelian. §15.5 `Sales-Return-Plan.md` ("pembelian tidak disentuh")
tidak lagi berlaku untuk bagian ini.
