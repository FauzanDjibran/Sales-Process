# Production Process

> **The living reference for how production works in this ERP, step by step.**
> It is updated in the same commit as every production change, so it always
> describes what is on `main` (✅) and what is still planned (🔜). The plan and
> its decisions R1–R19 are in `Production-Plan.md`; each built step is a
> P2xx decision in `Claude-ERP.md` §12.
>
> Last updated: **25/11/2026 — P326** (the stock reports); before it **12/11/2026 — P266** (the production ledger asks its period and number once per posting).
>
> **What follows describes what is on `main`.** The agreed target is in
> `Produksi Walet (Real).md`; its build steps add the documents back.

---

## 1. The picture in one paragraph

Logistik issues lots from a warehouse straight into a **workstation** (Stock
Issue). Non-material cost is booked during the month by **Tagihan Biaya** (or a
manual journal) on the expense accounts of the **Jenis Biaya**. **Nothing
transforms, moves or releases goods in production for now, and nothing costs a
period:** those documents were dropped by step D and are rebuilt by the Walet
plan's steps 1–13.

---

## 2. Identity

| Identity | What it is | Status |
| --- | --- | --- |
| **No. Stok** (*Lot* on screen until the wording step) | Unique in the whole system (W10). Production holds goods per **No. Stok · Unit · stage · Partai · Job**, the last two optional; quantity and value per bucket, Σ value = WIP. | ✅ P227 |
| **Stage** | Each Unit holds goods in **Persiapan** (received) and **Stand By** (worked). Only an execution advances them; a transfer sends only from Stand By (W29). | ✅ P227 (book only) |
| **Partai** | `P_<ddmmyy>_<NNNNN>`. One line, the routing it follows (of that line) and the id of the Standard Cost active that day. | ✅ P227 (book only) |
| **No. Job** | `<unit>_<ddmmyy>_<NNNNN>`. One pickup of one No. Stok when made (W31). | ✅ P227 (book only) |

---

## 3. Masters

| Master | What it holds | Where | Status |
| --- | --- | --- | --- |
| **Unit** | Code (in document numbers, locked), name, its Workstation, its **one Tipe** (Pass Through, Grading, Assembly), **QC Check**, **Lepas No. Job** (Grading only) and **Terbitkan Job Order**. Where goods are held in production; no unit is named in code. | Master › Produksi | ✅ P240 |
| **Workstation** | Label, name. Only groups Units. | Master › Produksi | ✅ P225 |
| **Line Produksi** | Label, name, the variance account. | Master › Produksi | ✅ P225 |
| **Routing** | The ordered Units, each routing naming its line; several per line for now, and one without a line = the segment before the partai. Only the order, with a checkpoint and skippable mark per step. Steps lock once goods follow it. | Master › Produksi | ✅ P230 |
| **Standard Cost** | Versions of the rate per gram per Unit; empty = 0. **Never edited once saved; one active**: saving a new one closes the old. A partai keeps the id it started on. | ERP › Produksi › Master Biaya | ✅ P226 |
| **Karyawan** | Who worked a No. Job at a Pass Through Unit. | Aplikasi Produksi › Master | ✅ P225 |
| **BJL** | A flag on the Item; valued 0 in production; locked once used. | Master › Item | ✅ P225 |
| **Jenis Biaya** | Label, name and the **expense account** a Tagihan Biaya line debits (fixed once chosen). The close pools the net debit on these accounts. Starter rows by `db:seed-accounts`: upah langsung / tidak langsung, listrik, penyusutan, pemeliharaan, overhead lain. | ERP › Produksi › Master Biaya | ✅ P201 |
| **Account WIP** | A column on Account Kategori Item (Barang). **No fallback**: a production posting is refused naming the category without one (R16). `db:seed-accounts` points every Barang category at *Persediaan Barang Dalam Proses*. | Accounting › Pengaturan › Account Kategori Item | ✅ P201 |
| **Account Mapping › Produksi** | *Hutang Biaya Produksi* (credit of every Tagihan Biaya), *Beban Pemusnahan Produksi* (scrap), *Biaya Produksi Dibebankan* (credit of the month-end close). | Accounting › Pengaturan › Account Mapping | ✅ P201 |

---

## 4. Documents

| Step | Document | What it does | Journal | Status |
| --- | --- | --- | --- | --- |
| 2 | **Tagihan Biaya** `TBP/…` (ERP › Produksi › Biaya, `/costing/cost-bill`) | A production cost recognised in its month. Supplier required; each line a Jenis Biaya and an amount. Draft → Posting → Posted; Batalkan a Draft with a reason. | Dr each Jenis Biaya's expense account / Cr Hutang Biaya Produksi (copied onto the bill) | ✅ P202 |
| 2 | **Pembayaran Biaya Produksi** `BKK/…` (Finance › Kas & Bank › Pengeluaran) | Pays posted Tagihan Biaya of one supplier, in parts if wanted, never beyond the bill. No tax. The bill keeps what it was paid. | Dr Hutang Biaya Produksi / Cr Kas & Bank | ✅ P202 |
| 3 | **BSTB Issue** `BSTB_<unit>_<ddmmyy>_<NNNNN>` (Persediaan › Operasi Gudang) | Draft → **Ajukan** (goods locked at the warehouse, books untouched) → **Terima** (goods leave at moving average into the Unit's Persiapan, same lot number, dated Tanggal). *Bahan ke Produksi* goes to the first Unit of the routing; *Bahan Penolong ke Unit* to any Unit, as that Unit's balance, not a partai's contents. No QC. | Dr WIP / Cr Persediaan, at Terima | ✅ P228 |
| 8 | Reports (Produksi › Laporan): **Saldo Produksi** (per Unit or per item as of a date, a column per stage), **Kartu Produksi** (per Unit, per item, or a chosen No. Stok's journey; moves between stages, Masuk / Keluar across the Unit, Susut per document). | Read from the ledger; a past date as it stood. | none | ✅ P209, P315, P326 |
| 11 | Report: **Telusur Produksi** (Produksi › Laporan) | From a lot number: backward through every execution (number, workstation, quantity, value) to the lots that came from a supplier or an injection; forward to every lot made from it and where each is now — at a workstation, in stock, or delivered to a customer. | none | ✅ P212 |

---

## 5. Change log

| Date | Decision | Change |
| --- | --- | --- |
| 30/10/2026 | P201 | Masters: Workstation, Jenis Biaya, Bobot Nilai, Account WIP, Account Mapping › Produksi, starter accounts. |
| 30/10/2026 | P202 | Tagihan Biaya and Pembayaran Biaya Produksi; menu Produksi. |
| 30/10/2026 | P203 | The production ledger: bucket per lot · workstation, genealogy, WIP = value held. |
| 30/10/2026 | P204 | Stock Issue, direct into the workstation. |
| 30/10/2026 | P205 | Eksekusi Produksi; the shared lifecycle of the production documents. |
| 30/10/2026 | P206–P207 | Production Transfer and Production Release. |
| 01/11/2026 | P208 | Plan extended: Perintah Produksi, BoM, Routing, period frame, Costing Sementara, Telusur, Rencana vs Aktual. |
| 01/11/2026 | P209 | Reports Saldo Produksi, Kartu Lot, Rekap Produksi. |
| 01/11/2026 | P210 | Penutupan Biaya Produksi and its period lock. |
| 01/11/2026 | P211 | Costing Sementara. |
| 01/11/2026 | P212 | Telusur Produksi. |
| 04/11/2026 | P216 | Production replanned in `Produksi Walet (Real).md`; no change to what is built. |
| 04/11/2026 | P217 | Drop list and step D agreed in `Produksi Walet (Real).md` §12–13; no change to what is built. |
| 04/11/2026 | P218 | Step D: Eksekusi, Production Transfer, Production Release, the close, Bobot Nilai, Rekap Produksi and Costing Sementara dropped. |
| 05/11/2026 | P225 | Step 1: Unit and Workstation as masters, Line, Routing, Standard Cost, Karyawan, BJL, one No. Stok system-wide. |
| 05/11/2026 | P226 | One routing per line; Standard Cost never edited, one active, the old closed by the new. |
| 05/11/2026 | P227 | Step 2: bucket No. Stok · Unit · stage · Partai · Job, Partai, No. Job, what a No. Stok locked, standard cost entries; several routings per line again. No document uses them yet. |
| 05/11/2026 | P228 | Step 3: BSTB Issue, Ajukan and Terima, stock reserved from Ajukan, Bahan Penolong ke Unit. |
| 05/11/2026 | P229 | The Reguler Workstations, Units and routings as a seed; clearer routing refusals. |
| 05/11/2026 | P230 | A routing is only the order of Units; Keluar Lewat and No. Job saat Keluar move to the Unit. |
| 05/11/2026 | P231 | The plan compared with the 45 field SOPs in `walet sop.md`; W41–W56 agreed, no change to what is built. |
| 05/11/2026 | P232 | W57–W63 agreed: Dokumen Push, the list of moves, a new No. Stok per grading, a pack as a kotak's contents; no change to what is built. |
| 06/11/2026 | P241 | Dokumen Grading, Pengerjaan Unit and QC Check built; goods wait in Stand By until Dokumen Push and BSTB Transfer arrive. |
| 11/11/2026 | P253–P257 | ERP and Produksi as two applications behind one login: Workspace Unit, the floor documents, the reports and Karyawan in Produksi (`/production`); Tagihan Biaya, Standard Cost and Jenis Biaya in ERP › Produksi (`/costing`); Workstation, Unit, Line and Routing stay in ERP › Master. |
| 11/11/2026 | P258–P260 | Produksi's rail of four modules; the Pilih aplikasi icon kept as a local exception; Units assigned per user (`prd_user_unit`, *Buka semua Unit*), guarding the Workspace, the three documents and Terima BSTB Issue. |
| 11/11/2026 | P261–P262 | Workspace screen list approved; production data of development reset; `prd_balance.entered_at`, the held-bucket index, a Job without one No. Stok; Terima of a BSTB Issue gives each pickup its No. Job. |
| 11/11/2026 | P263 | Workspace Unit list with Line tabs and groups; Unit page with Masuk, Persiapan, QC Check, Stand By and Dalam Perjalanan, the Job and No. Stok tanpa Job tables, the next Unit on Stand By and one search field; the first round's scan bar and bucket lines removed. |
| 12/11/2026 | P264 | No. Grading per Job: `prd_grading.job_id` and `prd_grading_input`, the Job taken whole and read again at Posting, outputs `<asal>-n` linked to every input, UGH releases the Job; scale-style output entry; Posting from the form opens its confirmation, and returns to the Unit. |
| 12/11/2026 | P265 | QC Check rows per Job, decided whole by the server; Pengerjaan Unit per Job, worked whole, with Samakan and Tambah No. Job; registers with status tabs, Partai and Gram; Journal linked on posted documents. |
| 12/11/2026 | P266 | Production ledger: period and MP number asked once per posting, `sys_number_counter`, BRIN on `prd_ledger.posting_date`; stage moves keep their rows; summary table and scheduled reconcile set aside. |
| 06/11/2026 | P240 | One No. Job rule: a move carries the No. Job or makes one; the Unit keeps only Lepas No. Job and Terbitkan Job Order. No document uses them yet. |
| 06/11/2026 | P239 | Masters of the plan up to Barcoding: one Tipe per Unit, QC Check on the Unit, Keluar Lewat worked out, 14 Units and REG-1 up to UP5. No document uses them yet. |
| 05/11/2026 | P236 | W64–W76 agreed from the simulation: Push inside a Workstation and BSTB across, QC Check in the unit, Moulding split in two without Mix, CCP-1 and Sortir as units, the checkpoint only at Barcoding, one process per Unit; no change to what is built. |
| 05/11/2026 | P237 | W77–W80 agreed: QC only validates, Dokumen Reproses from any unit with QC back along the routing, Reject for the worst cases, the rest of a partai goes on to the checkpoint; no change to what is built. |

## Serah terima gudang dan produksi (P317, 23/11/2026)

Stock Issue (Kirim, nilai beku, Dr WIP / Cr Persediaan) → Production Receipt (Terima Unit, tanpa jurnal). Production Issue (Kirim Unit, Dalam Perjalanan) → Stock Receipt (Terima gudang, Dr Persediaan atau Beban / Cr WIP). `prd_transfer` hanya Unit ke Unit. Rinciannya di `Goods-Movement-Plan.md`.

## Assign dan Pengerjaan (P355, 01/12/2026)

Proses lewat (dulu Pass Through, *Pengerjaan Unit*, `prd_work`, `KRJ_`) bernama **Assign** (`prd_assign`, `ASG_`). Proses Mulai–Selesai (dulu *Kerja*, `prd_kerja`, `KJ_`) bernama **Pengerjaan** (`prd_work`, proses `Work`, `PGJ_`). Ganti nama saja.

## Cabut, Single atau Team (P371, 07/12/2026)

Dokumen proses Pengerjaan (tabel `prd_cleaning` sejak P372, dulu `prd_work`) bernama **Cabut**, nomor `CBT_` (yang lama `PGJ_`). ✅ Barang masuk proses lewat **Mulai Proses**; **Mulai Cabut** hanya mencatat karyawan atas Job yang sudah di proses, tanpa memindah barang. **Single**: satu karyawan per Job, selesai sendiri-sendiri. **Team**: beberapa karyawan (`prd_work_employee`) mengerjakan beberapa Job, selesai bersama. **Selesai** tetap memindah barang ke tahap berikutnya dan membebankan rate Unit (Dr WIP / Cr Biaya Produksi Dibebankan).
