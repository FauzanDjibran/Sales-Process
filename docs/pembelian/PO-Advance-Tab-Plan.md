# Tab Uang Muka di Purchase Order — rencana yang menjadi tagihan

> **Status: disetujui user 15/12/2026 (P388), dibangun 15/12/2026.** PO menyimpan *rencana*; tagihan
> dibuat dan langsung diterbitkan saat PO disetujui (P395, mengganti Draft dari Q1). Q1–Q4 dijawab (§5).

## 0. Permintaan

Di Purchase Order ada tab **Uang Muka**. Isinya **rencana**: berapa uang muka yang akan ditagih
supplier dan kapan. Tab ini tidak membuat dokumen apa pun selama PO belum jadi. **Saat PO jadi,
setiap baris rencana menjadi dasar untuk membuat satu Uang Muka Pembelian** (`fin_ap_advance`,
`APA/…`). Tidak semua PO punya uang muka: tab kosong berarti tidak ada.

**"PO jadi" = *Setujui*, saat PO menjadi Open.** PO tidak punya langkah Posting (Draft → Ajukan →
Diajukan → Setujui → Open, P124), dan Uang Muka Pembelian memang hanya boleh atas PO Open (P126).
Jadi aturan P126 tidak perlu diubah.

## 1. Keadaan sekarang

- **Uang Muka Pembelian** (P126) dibuat dari menu Finance › Uang Muka atas satu PO Open. Nilainya
  % atau Nominal dalam mode harga PO; PPN dihitung dengan rumus rantai dan estimasi PPh dari baris
  PO. Alurnya Draft → *Terbitkan* → Diterbitkan, dengan *Batalkan*. **Tidak memposting apa pun.**
  Total tagihan hidup tidak melebihi nilai PO (`checkPurchaseAdvance`, di bawah kunci PO).
- Halaman PO sudah menampilkan uang muka miliknya (P322), hanya baca.
- **P308 T1** (dokumen tidak membuat dokumen berikutnya) diubah untuk pasangan PO → Uang Muka
  Pembelian.
- `ap-advance.ts` bergantung pada `purchase-order.ts`. PO tidak boleh memanggil modul uang muka
  langsung (§3.1); keduanya disusun oleh Server Action lewat hook, seperti `afterPost` pajak (P100).

## 2. Pembanding

Business Central (*Prepayment %* di PO, prepayment invoice dibuat dari PO), D365 (prepayment di
header PO) dan SAP (syarat down payment di PO, *Down Payment Request* merujuk PO) bekerja dengan
pola yang sama: **syarat disimpan di PO, tagihannya dokumen sendiri yang lahir dari PO.**

## 3. Aturan

- **UP1 — Tab opsional.** Tab *Uang Muka* selalu ada di form PO; kosong = tanpa uang muka.
- **UP2 — Baris rencana** (diubah di dialog, ditulis oleh Simpan PO, P38): **Nilai** (% atau
  Nominal, dalam mode harga dan mata uang PO), **Rencana Tanggal Tagihan** (tidak sebelum tanggal
  PO), **Jatuh Tempo** (jumlah hari setelah tanggal tagihan, Q3), **Uraian** (default dari PO dan
  No. Penawaran Supplier) dan **Catatan**. Tabel di tab menampilkan nilai, PPN dan total sebagai
  perkiraan, dihitung dengan fungsi yang sama dengan tagihan (`computeAdvance`). **Tab ini membuat
  satu uang muka** (user, 16/12/2026). Uang muka berikutnya dibuat di menu Uang Muka Pembelian (UP8).
- **UP3 — Rencana tidak menulis apa pun selain PO.** Tidak ada nomor APA, jurnal, atau baris di
  register Uang Muka. Total rencana ≤ nilai PO, dicek saat Simpan dan Ajukan. Baris % dihitung ulang
  setiap kali baris PO berubah.
- **UP4 — Rencana terkunci bersama PO** setelah Ajukan, sehingga yang disetujui adalah yang
  diajukan.
- **UP5 — Setujui membuat tagihannya.** Dalam transaksi Setujui, baris rencana membuat satu
  Uang Muka Pembelian yang langsung **Diterbitkan** (P395, user 16/12/2026; semula Draft untuk diterbitkan Finance, Q1). Isinya dari baris rencana: tanggal
  (tanggal Setujui bila rencananya sudah lewat, Q2), jatuh tempo = tanggal tagihan + hari, nilai,
  uraian. Dari PO: supplier, mode harga, PPN dan mata uang. Snapshot PPN diambil saat
  itu. Seluruh pemeriksaan tagihan yang ada tetap berlaku (`checkPurchaseAdvance`). Bila satu tagihan
  gagal, Setujui ditolak dengan alasannya. Konfirmasi Setujui menyebut tagihan yang akan dibuat.
- **UP6 — Rencana menyimpan tagihan yang lahir darinya** (`advance_id`). Setelah itu baris rencana
  hanya baca dan menampilkan nomor, status dan status bayar tagihannya, bertaut. Mengubah atau
  membatalkan dilakukan di halaman tagihan itu sendiri. Rencana tidak ikut berubah: ia tetap
  catatan dari apa yang disetujui.
- **UP7 — Tolak / Batalkan PO** tidak membuat apa pun. Rencananya ikut berhenti bersama PO.
- **UP8 — Setelah PO Open**, uang muka tambahan dibuat dari menu Uang Muka seperti sekarang. Tab
  menampilkan semua uang muka PO; yang tidak berasal dari rencana diberi tanda *Tambahan*.
- **UP9 — Arah modul.** `purchase-order.ts` tidak mengimpor `ap-advance.ts`. Setujui di Server
  Action PO menjalankan transisi PO lalu `createAdvancesFromPlan` dalam transaksi yang sama, lewat
  hook `afterApprove`.
- **UP10 — Tanpa jurnal.** Rencana maupun tagihan bukan transaksi (§2 aturan 9). Jurnal lahir saat
  tagihan dibayar lewat Pengeluaran.

## 4. Yang berubah

| Bagian | Perubahan |
| --- | --- |
| Skema | Tabel baru **`pur_order_advance_plan`**: `purchase_order_id`, `seq`, `amount_type`, `amount_value`, `planned_date`, `due_days`, `description`, `note`, `advance_id` (lemah, tanpa FK: dokumen Finance), authorship. DBML Bagian B, bagian Pembelian |
| `purchase-order.ts` | Simpan / baca baris rencana; cek total ≤ nilai PO; kunci bersama PO; kolom `advance_id` diisi oleh hook |
| `ap-advance.ts` | `createAdvancesFromPlan(tx, order, rows)`: membuat tagihan Diterbitkan memakai cek yang ada; mengembalikan id per baris |
| Server Action PO | Setujui + hook dalam satu transaksi |
| Form PO | Tab *Uang Muka* + dialog baris; konfirmasi Setujui menyebut tagihan yang akan dibuat; tampilan setelah Open |
| Test | Rencana tersimpan; total > nilai PO ditolak; Setujui membuat tagihan Diterbitkan dengan angka yang benar; Setujui ditolak bila tagihan gagal; Tolak tidak membuat apa pun; valas |
| `db:reconcile` | `advance_id` rencana menunjuk tagihan PO yang sama |
| Keputusan | P308 T1 diamandemen untuk PO → Uang Muka Pembelian |

## 5. Jawaban user (15/12/2026)

- **Q1** *Dijawab 15/12/2026:* tagihan lahir sebagai **Draft**, Finance yang menerbitkan. *Diganti 16/12/2026 (P395):* tagihan langsung Diterbitkan; kartu yang menghitung Draft dihapus.
- **Q2** *Dijawab:* rencana yang sudah lewat memakai **tanggal Setujui**.
- **Q3** *Dijawab:* jatuh tempo diisi sebagai **jumlah hari** setelah tanggal tagihan.
- **Q4** *Dijawab:* PO Customer **nanti**, setelah pembelian terbukti.
- **Q5** *Diputuskan 16/12/2026:* tab Uang Muka membuat **satu** uang muka; lebih dari itu dibuat di menu Uang Muka Pembelian. Server menolak lebih dari satu baris, dan form tidak menawarkan *Tambah Uang Muka* setelah ada satu.
