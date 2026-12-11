# Alur Produksi 14 — Jurnal ujung ke ujung, query dan cek

Menyatukan seluruh cerita contoh (file 00): semua jurnal yang tertulis, bagaimana WIP
bergerak, cara menelusuri satu No. Stok dari gudang sampai gudang, dan cek konsistensi
yang dijaga `npm run db:reconcile`.

> Angka dihitung dengan rumus kode (lihat catatan di file 00), bukan hasil menjalankan
> database. Satu akun WIP dipakai semua Kategori Item.

---

## 1. Semua jurnal cerita contoh

| # | Dokumen | Tanggal | Debit | Kredit | Rp |
| --- | --- | --- | --- | --- | --- |
| 1 | Stock Issue `BSTB_UGH_081226_00001` | 08/12 | WIP | Persediaan Bahan Baku | 12.000.000 |
| 2 | Stock Issue `BSTB_UP5_081226_00001` | 08/12 | WIP | Persediaan (bahan penolong) | 10.000 |
| 3 | No. Grading `NG_UGH_081226_00001` | 08/12 | WIP | Biaya Produksi Dibebankan | 100.000 |
| 4 | Assign `ASG_UPC_081226_00001` | 08/12 | WIP | Biaya Produksi Dibebankan | 30.000 |
| 5 | No. Grading `NG_UPY_081226_00001` | 08/12 | WIP | Biaya Produksi Dibebankan | 18.000 |
| 6 | Cabut `CBT_UCL_081226_00001` | 08/12 | WIP | Biaya Produksi Dibebankan | 110.000 |
| 7 | Mixing `MIX_UML_081226_00001` | 08/12 | WIP | Biaya Produksi Dibebankan | 82.500 |
| 8 | Job Order `JOD_UML_081226_00001` | 08/12 | — tidak ada jurnal (neto 0) | | 0 |
| 9 | Packing `PCK_UP5_081226_00001` | 08/12 | WIP | Biaya Produksi Dibebankan | 216.000 |
| 10 | Stock Receipt `SRC/2026/12/0001` | 09/12 | Persediaan Barang Jadi | WIP | 8.533.167 |

Dokumen tanpa jurnal sama sekali: Production Receipt (02), Mulai Proses (03), QC Check
(09), Push dan BSTB (10), Production Issue (12).

**Mutasi akun** setelah semuanya:

| Akun | Debit | Kredit | Saldo |
| --- | --- | --- | --- |
| Persediaan Barang Dalam Proses (WIP) | 12.000.000 + 10.000 + 556.500 = 12.566.500 | 8.533.167 | **Dr 4.033.333** |
| Biaya Produksi Dibebankan | — | 556.500 | Cr 556.500 |
| Persediaan Bahan Baku / bahan penolong | — | 12.010.000 | Cr 12.010.000 |
| Persediaan Barang Jadi | 8.533.167 | — | Dr 8.533.167 |

**Saldo WIP Rp 4.033.333 = nilai bucket yang tersisa**: SH-B `STK-0001-2` 300 g di
Stand By UGH (Rp 4.033.333) + SH-BJL 50 g (Rp 0). Tidak ada rupiah nyasar.

```
masuk WIP        12.010.000
+ tarif Unit        556.500
− keluar ke gudang 8.533.167
= tersisa di Unit  4.033.333   ✔ (= Σ nilai prd_balance)
```

> **Yang belum ada di cerita:** biaya nyata (Tagihan Biaya Produksi, Dr akun beban) dan
> penutupan biaya periode (varians vs Biaya Produksi Dibebankan). Biaya Produksi
> Dibebankan menumpuk di kredit; akun varians global dipakai pada penutupan (belum
> dibangun, P353). Alur ini hanya menyangkut standard cost yang dibebankan.

## 2. Perjalanan satu No. Stok: dari gudang ke gudang

Kolom ledger `prd_ledger` untuk jalur SH-A (`STK-0001-1` → … → `PCK-081226-001`):

| Dokumen | Gerak | Unit · tahap | Qty | Nilai |
| --- | --- | --- | --- | --- |
| `NG_UGH_…` | Produced | UGH · QC Check | +600 | +8.066.667 |
| `QCK_UGH_…` | Consumed / Produced | UGH · QC Check → Stand By | 600 | 8.066.667 |
| `PSH_UGH_…` | TransferOut / In | UGH Stand By → UPC Persiapan (Job …00002 lahir) | 600 | 8.066.667 |
| `MPS_UPC_…` | Consumed / Produced | UPC Persiapan → Proses Assign | 600 | 8.066.667 |
| `ASG_UPC_…` | Consumed / Produced | Proses → QC Check | 600 | −8.066.667 / **+8.096.667** |
| `QCK_UPC_…`, `PSH_UPC_…` | pindah | → Stand By UPC → Persiapan UPY | 600 | 8.096.667 |
| `MPS_UPY_…`, `NG_UPY_…` | | hasil `…-1-1` 400 (5.901.576), `…-1-2` 150 (2.213.091); susut 50 | 550 | 8.114.667 |
| `BST_UCL_…` | Out / In (Dalam Perjalanan) | UPY → UCL Persiapan; **partai lahir** | 550 | 8.114.667 |
| `MPS_UCL_…`, `CBT_UCL_…` | | Cabut Single; tarif 110.000 | 550 | → 8.224.667 |
| `QCK_UCL_…`, `BST_UML_…` | | Lulus; BSTB | 550 | 8.224.667 |
| `MPS_UML_…`, `MIX_UML_…` | | tarif 82.500; hasil `STK-0001-1-1-1` | 540 | 8.307.167 |
| `JOD_UML_…` | | hasil `STK-0001-1-1-1-1`, Job `UML_081226_00001` | 540 | 8.307.167 |
| `QCK_UML_…`, `BST_UP5_…` | | | 540 | 8.307.167 |
| `MPS_UP5_…`, `PCK_UP5_…` | | tarif 216.000 + BOX 10.000 → `PCK-081226-001` | 5 pcs | 8.533.167 |
| `BFG_UP5_…` | Out / In (Dalam Perjalanan) | Stand By → Dalam Perjalanan | 5 | 8.533.167 |
| `SRC/…` | **Released** | produksi → gudang | −5 | −8.533.167 |

## 3. Query penelusuran

```sql
-- 1) riwayat lengkap satu No. Stok di buku produksi
SELECT l.ledger_no, l.posting_date, l.source_no, l.movement, l.stage, u.unit_label,
       l.qty_change, l.value_change, l.qty_balance, l.value_balance
  FROM prd_ledger l JOIN prd_tracking t ON t.id = l.tracking_id
  JOIN connect_ref_unit u ON u.id = l.unit_id
 WHERE t.tracking_no = 'STK-0001-1' ORDER BY l.id;

-- 2) silsilah: dari apa dan menjadi apa
SELECT f.tracking_no AS dari, t.tracking_no AS menjadi, k.base_qty, k.base_cost_amount, k.source_no
  FROM prd_tracking_link k
  JOIN prd_tracking f ON f.id = k.from_tracking_id
  JOIN prd_tracking t ON t.id = k.to_tracking_id
 ORDER BY k.id;

-- 3) di mana barang sekarang (per tahap) dan berapa nilainya
SELECT u.unit_label, b.stage, t.tracking_no, j.job_no, p.partai_no, b.qty_balance, b.value_balance
  FROM prd_balance b JOIN prd_tracking t ON t.id = b.tracking_id
  JOIN connect_ref_unit u ON u.id = b.unit_id
  LEFT JOIN prd_job j ON j.id = b.job_id LEFT JOIN prd_partai p ON p.id = b.partai_id
 WHERE b.qty_balance > 0 ORDER BY u.unit_label, b.stage;

-- 4) total WIP di buku produksi (bandingkan dengan saldo akun WIP di GL)
SELECT SUM(value_balance) FROM prd_balance;

-- 5) apa yang dikirim tiap dokumen produksi ke ERP
SELECT p.source_no, p.posting_date, p.base_scrap_amount,
       (SELECT SUM(base_cost_amount) FROM connect_prd_posting_move m WHERE m.prd_posting_id = p.id) AS moves,
       (SELECT SUM(base_process_amount) FROM connect_prd_posting_cost c WHERE c.prd_posting_id = p.id) AS tarif
  FROM connect_prd_posting p ORDER BY p.id;

-- 6) jurnal sebuah dokumen
SELECT j.journal_no, jl.account_id, jl.debit_amount, jl.kredit_amount, jl.description
  FROM acc_journal j JOIN acc_journal_line jl ON jl.journal_id = j.id
 WHERE j.description LIKE 'NG_UGH_081226_00001%';
```

## 4. Cek konsistensi (`npm run db:reconcile`)

Cek berikut menjaga alur ini; masing-masing terbukti menangkap data yang dirusak dalam
transaksi yang di-rollback:

| Cek | Menjamin |
| --- | --- |
| Setiap bucket produksi = baris ledgernya (qty dan nilai); setiap baris ledger memuat saldo bucket sesudahnya | buku konsisten |
| Stock Issue yang berangkat = stok gudang yang dilepas = debit jurnalnya = kirimannya di Produksi; **Diterima tepat bila Production Receipt mengambilnya** | file 01–02 |
| Production Receipt mengambil satu kiriman; yang diterima masuk produksi tepat sebesar nilai kiriman | file 02 |
| Production Issue di ERP = Production Issue di Produksi; **Diterima di kedua sisi tepat bila Stock Receipt mengambilnya** | file 12–13 |
| Production Issue dalam perjalanan memegang barangnya pada nilai beku; yang diterima melepas tepat itu | file 12 |
| Stock Receipt dari produksi = Σ barisnya = No. Stok = kirimannya; masuk stok sebesar nilai dikurangi yang dihapus *Tanpa nilai*, dijurnal utuh | file 13 |
| **Tiap akun WIP = nilai yang dipegang produksi oleh barang-barang yang WIP-nya akun itu, ditambah Stock Issue yang masih di jalan menuju ke sana** | jurnal ↔ buku |
| Nilai produksi = yang masuk dari stok + tarif Unit − yang kembali ke stok − beban yang diposting | seluruh cerita |
| Tiap posting produksi seimbang: WIP bertambah = tarif dibebankan − nilai tanpa penerima | §4 file 00 |
| Setiap No. Stok di produksi (selain bahan penolong) membawa Line; barang dua Line tidak bercampur | cap Line |
| Tiap baris ledger menyebut identitas bucketnya (No. Stok, Unit, tahap, Partai, Job) | file 02, 10 |
| Register No. Stok ERP dan Produksi sama; salinan master `connect_*` sama; semua yang dipakai produksi ada di `connect_prd_usage` | connector |
| Periode yang sudah ditutup biayanya tidak menerima apa-apa sesudah tanggal penutupan | periode |

Jalankan:

```powershell
npm run db:reconcile
```

## 5. Gejala umum dan penyebabnya

| Gejala | Penyebab biasa | Tindakan |
| --- | --- | --- |
| Saldo WIP GL ≠ Σ `prd_balance` | Stock Issue masih `InTransit` (belum Terima), atau Production Issue dalam perjalanan | cek status dokumen §4 baris WIP |
| Stock Issue tidak bisa Kirim: *Unit/Line tidak dikenal di Produksi* | master `connect_*` belum sinkron / Line belum punya routing aktif | periksa Master ERP di Produksi; routing aktif Line |
| Terima Production Receipt ditolak: *barang antar Line tidak boleh dicampur* | No. Stok masih dipegang produksi untuk Line lain | selesaikan atau keluarkan dulu barang lama |
| Dokumen proses: *Belum ada Standard Cost yang berlaku pada …* | tidak ada versi Standard Cost dengan `effective_from` ≤ tanggal posting | buat versi di ERP › Produksi › Master Biaya |
| *Tidak ada di Proses …* saat membuat dokumen | belum Mulai Proses (barang masih Persiapan) | Mulai Proses dulu (file 03) |
| *No. Job … dikerjakan utuh* | Job dipilih sebagian | pilih seluruh isi Job |
| *Output melebihi input* | Posting Grading / Mixing | kurangi qty output atau tambah input |
| BSTB tidak muncul di tujuan | belum *Terima*, atau Unit tujuan bukan milik pengguna | Terima; hak Unit |
| Stock Receipt tidak menawarkan kiriman | kiriman sudah punya Stock Receipt hidup, atau gudang bukan milik pengguna | Batalkan Draft lain; hak gudang |
| Posting ditolak karena periode | tahun buku / periode tertutup atau biaya produksi sudah ditutup | buka periode atau gunakan tanggal lain |
