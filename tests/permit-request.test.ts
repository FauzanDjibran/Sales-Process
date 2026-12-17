import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import {
  createPermitRequest,
  getPermitRequest,
  transitionPermitRequest,
  updatePermitRequest,
  type PermitRequestHeaderInput,
  type PermitRequestLineInput,
} from "../src/lib/erp/permit-request";
import {
  createPermitRealization,
  draftRealizationRefusal,
  getPermitRealization,
  liveRealizationRefusal,
  requestsAwaitingRealization,
  transitionPermitRealization,
  updatePermitRealization,
  type PermitRealizationLineInput,
} from "../src/lib/erp/permit-realization";
import { computePermitTotals } from "../src/lib/erp/sales-tax";
import { ppnRates } from "../src/lib/erp/system-settings";
import { FIXTURE_PREFIX, cleanupFixtures, disconnect, makePartner, prisma, systemUserId } from "./helpers";

/**
 * The Pengajuan Perizinan (P137, P397): what may be saved, PPN once on the
 * total (Z5), Draft → Diajukan → Open → Ditutup; and its Realisasi Perizinan
 * (RZ6–RZ10): estimate lines realised once, Tambahan at estimate 0, no retest,
 * the RLZ number, Terbitkan and Batalkan. Neither posts anything, which the
 * journal count proves.
 */

let actor = 0;
const f = {} as Record<string, number>;
const requests: number[] = [];
const realizations: number[] = [];
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;

const header = (over: Partial<PermitRequestHeaderInput> = {}): PermitRequestHeaderInput => ({
  request_date: "2026-09-24",
  customer_id: f.customer,
  address_id: f.address,
  term_id: f.term,
  price_mode: "Exclude",
  is_taxable: true,
  withholding_tax_id: f.wht,
  po_no: "GBK/PO/2026/090",
  po_date: "2026-09-23",
  salesperson: "",
  product_name: 'Serum Wajah "Glowin" 30 ml',
  note: "",
  ...over,
});

const line = (type: number, price: number): PermitRequestLineInput => ({ permit_type_id: type, description: "", estimate_price: price });

before(async () => {
  actor = await systemUserId();
  f.customer = await makePartner({ categoryLabel: "Customer" });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  await prisma.mPartner.update({
    where: { id: f.customer },
    data: { taxpayer_type: "Badan", tax_id_type: "NPWP", tax_id: "0987654321098765", tax_name: "PT FIXTURE", is_pkp: true },
  });
  f.address = (await prisma.mPartnerAddress.create({ data: { partner_id: f.customer, village_id: village.id, street: "Kantor", created_by: actor } })).id;
  f.term = (await prisma.refPaymentTerm.create({ data: { term_code: `test.${key("T")}`, term_label: key("T"), term_name: "Net 7", due_days: 7, created_by: actor } })).id;
  f.wht = (await prisma.refWithholdingTax.create({ data: { wht_code: `test.${key("W")}`, wht_label: key("W"), wht_name: "PPh 23 Uji", rate: 2, created_by: actor } })).id;
  const type = async (l: string) =>
    (await prisma.refPermitType.create({ data: { permit_code: `test.${key(l)}`, permit_label: key(l), permit_name: l, category: "Regulatory", created_by: actor } })).id;
  f.pre = await type("PRE");
  f.bpom = await type("BPOM");
  f.stab = await type("STAB");
  f.micro = await type("MICRO");
});

after(async () => {
  await prisma.salPermitRealization.deleteMany({ where: { id: { in: realizations } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_permit_realization", row_id: { in: realizations } } });
  await prisma.salPermitRequestLine.deleteMany({ where: { request_id: { in: requests } } });
  await prisma.salPermitRequest.deleteMany({ where: { id: { in: requests } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_permit_request", row_id: { in: requests } } });
  await prisma.refPermitType.deleteMany({ where: { id: { in: [f.pre, f.bpom, f.stab, f.micro] } } });
  await cleanupFixtures();
  await prisma.refPaymentTerm.deleteMany({ where: { id: f.term } });
  await prisma.refWithholdingTax.deleteMany({ where: { id: f.wht } });
  await disconnect();
});

async function create(h = header(), lines = [line(f.pre, 500_000), line(f.bpom, 100_000), line(f.stab, 200_000)]) {
  const r = await createPermitRequest(h, lines, actor);
  if (r.ok) requests.push(r.id);
  return r;
}

describe("saving a Pengajuan", () => {
  test("PPN is computed once on the total, the faktur's one line (Z5)", async () => {
    const rates = (await ppnRates())!;
    const r = await create();
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.requestNo, /^PRZ\/2026\/09\/\d{4}$/);
    const v = (await getPermitRequest(r.id))!;
    const expected = computePermitTotals({ prices: [800_000], mode: "Exclude", taxable: true, rates, withholdingRate: 2 });
    assert.deepEqual(v.estimate, { amount: 800_000, dpp: expected.dpp, dppOther: expected.dppOther, ppn: expected.ppn, total: expected.total });
    assert.equal(v.lines.length, 3);
    assert.equal(v.lines[0].description, "PRE", "an empty description takes the permit's name");
  });

  test("a permit once, a positive whole-rupiah estimate, a product named", async () => {
    const r = await create(header({ product_name: " " }), [line(f.pre, 500_000), line(f.pre, 0)]);
    assert.ok(!r.ok);
    assert.ok(r.errors.product_name);
    assert.ok(r.errors["lines.1.permit_type_id"], "each Jenis Perizinan once");
    const zero = await create(header(), [line(f.pre, 0)]);
    assert.ok(!zero.ok && zero.errors["lines.0.estimate_price"]);
  });

  test("without PPN it is numbered PRZ-NP and carries no PPN", async () => {
    const r = await create(header({ is_taxable: false }));
    assert.ok(r.ok);
    assert.match(r.requestNo, /^PRZ-NP\//);
    const v = (await getPermitRequest(r.id))!;
    assert.equal(v.estimate.ppn, 0);
    assert.equal(v.estimate.total, 800_000);
  });
});

describe("the lifecycle", () => {
  test("Draft → Diajukan → Open → Ditutup by hand with a reason, estimate locked, no journal (P397 RZ3–RZ4)", async () => {
    const journals = await prisma.accJournal.count();
    const r = await create();
    assert.ok(r.ok);
    const id = r.id;

    assert.ok((await updatePermitRequest(id, header({ note: "ubah" }), [line(f.pre, 500_000), line(f.bpom, 100_000), line(f.stab, 200_000)], actor)).ok);
    assert.ok(!(await transitionPermitRequest(id, "close", actor, "x")).ok, "a Draft is not closed");
    assert.ok((await transitionPermitRequest(id, "submit", actor)).ok);
    assert.ok(!(await updatePermitRequest(id, header(), [line(f.pre, 1)], actor)).ok, "a submitted Pengajuan is locked");
    assert.ok((await transitionPermitRequest(id, "approve", actor)).ok);
    assert.equal((await getPermitRequest(id))!.status, "Open");

    assert.ok(!(await transitionPermitRequest(id, "close", actor)).ok, "Tutup needs a reason");
    const refused = await transitionPermitRequest(id, "close", actor, "uji batal", async () => "Masih ada Invoice Perizinan Draft.");
    assert.ok(!refused.ok && refused.errors._form === "Masih ada Invoice Perizinan Draft.", "the caller's guard refuses");
    assert.ok((await transitionPermitRequest(id, "close", actor, "uji stabilitas batal")).ok);
    const v = (await getPermitRequest(id))!;
    assert.equal(v.status, "Closed");
    assert.equal(v.statusReason, "uji stabilitas batal");
    assert.equal(v.estimate.amount, 800_000);
    assert.ok(!(await transitionPermitRequest(id, "cancel", actor, "x")).ok, "a closed Pengajuan is not cancelled");
    assert.equal(await prisma.accJournal.count(), journals, "a Pengajuan posts nothing");
  });

  test("Tolak and Batalkan need a reason and are final", async () => {
    const a = await create();
    assert.ok(a.ok);
    assert.ok(!(await transitionPermitRequest(a.id, "cancel", actor)).ok, "reason required");
    assert.ok((await transitionPermitRequest(a.id, "cancel", actor, "salah customer")).ok);
    assert.ok(!(await transitionPermitRequest(a.id, "submit", actor)).ok);

    const b = await create();
    assert.ok(b.ok);
    assert.ok((await transitionPermitRequest(b.id, "submit", actor)).ok);
    assert.ok((await transitionPermitRequest(b.id, "reject", actor, "harga terlalu tinggi")).ok);
    assert.equal((await getPermitRequest(b.id))!.statusReason, "harga terlalu tinggi");
  });

  test("Batalkan of an approved Pengajuan takes the caller's guard", async () => {
    const r = await create();
    assert.ok(r.ok);
    await transitionPermitRequest(r.id, "submit", actor);
    await transitionPermitRequest(r.id, "approve", actor);
    const refused = await transitionPermitRequest(r.id, "cancel", actor, "x", async () => "Masih ada Uang Muka Perizinan.");
    assert.ok(!refused.ok && refused.errors._form === "Masih ada Uang Muka Perizinan.");
    assert.equal((await getPermitRequest(r.id))!.status, "Open");
  });
});

describe("the Realisasi Perizinan (P397)", () => {
  async function openRequest() {
    const r = await create();
    assert.ok(r.ok);
    assert.ok((await transitionPermitRequest(r.id, "submit", actor)).ok);
    assert.ok((await transitionPermitRequest(r.id, "approve", actor)).ok);
    const lines = await prisma.salPermitRequestLine.findMany({ where: { request_id: r.id } });
    const lineOf = (type: number) => lines.find((l) => l.permit_type_id === type)!.id;
    return { id: r.id, lineOf };
  }
  const est = (requestLineId: number, price: number): PermitRealizationLineInput => ({ request_line_id: requestLineId, permit_type_id: null, description: "", realized_price: price });
  const extra = (type: number, price: number): PermitRealizationLineInput => ({ request_line_id: null, permit_type_id: type, description: "", realized_price: price });
  async function make(requestId: number, lines: PermitRealizationLineInput[], date = "2026-09-25") {
    const r = await createPermitRealization({ permit_request_id: requestId, realization_date: date, note: "", lines }, actor);
    if (r.ok) realizations.push(r.id);
    return r;
  }

  test("lines from the estimate and a Tambahan at estimate 0, PPN once on the total, RLZ numbered, no journal", async () => {
    const journals = await prisma.accJournal.count();
    const draft = await create();
    assert.ok(draft.ok);
    const early = await make(draft.id, [extra(f.micro, 1)]);
    assert.ok(!early.ok && early.errors.permit_request_id, "only an Open Pengajuan is realised");

    const p = await openRequest();
    const r = await make(p.id, [est(p.lineOf(f.pre), 550_000), est(p.lineOf(f.bpom), 100_000), extra(f.micro, 150_000)]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.realizationNo, /^RLZ\/2026\/09\/\d{4}$/);
    const v = (await getPermitRealization(r.id))!;
    const rates = (await ppnRates())!;
    const expected = computePermitTotals({ prices: [550_000, 100_000, 150_000], mode: "Exclude", taxable: true, rates, withholdingRate: null });
    assert.deepEqual([v.figures.amount, v.figures.dpp, v.figures.ppn], [800_000, expected.dpp, expected.ppn]);
    assert.deepEqual(v.lines.map((l) => [l.requestLineId != null, l.estimatePrice, l.realizedPrice]), [
      [true, 500_000, 550_000],
      [true, 100_000, 100_000],
      [false, 0, 150_000],
    ]);
    const stored = await prisma.salPermitRealization.findUniqueOrThrow({ where: { id: r.id } });
    assert.equal(stored.dpp_amount.toNumber(), expected.dpp, "the figures are stored as saved");
    assert.equal(await prisma.accJournal.count(), journals, "a Realisasi posts nothing");
  });

  test("a line is realised once, a Jenis once per Pengajuan: no retest (QRZ3), a price above 0", async () => {
    const p = await openRequest();
    const a = await make(p.id, [est(p.lineOf(f.pre), 550_000), extra(f.micro, 150_000)]);
    assert.ok(a.ok);
    const again = await make(p.id, [est(p.lineOf(f.pre), 500_000)]);
    assert.ok(!again.ok && /sudah direalisasi/.test(again.errors["lines.0.permit_type_id"] ?? ""), "a Draft holds its line");
    const retest = await make(p.id, [extra(f.micro, 150_000)]);
    assert.ok(!retest.ok && /uji ulang/.test(retest.errors["lines.0.permit_type_id"] ?? ""), "no retest");
    const asExtra = await make(p.id, [extra(f.bpom, 100_000)]);
    assert.ok(!asExtra.ok && asExtra.errors["lines.0.permit_type_id"], "an estimated Jenis is picked from its line, not as a Tambahan");
    const zero = await make(p.id, [est(p.lineOf(f.bpom), 0)]);
    assert.ok(!zero.ok && zero.errors["lines.0.realized_price"]);
    const before = await make(p.id, [est(p.lineOf(f.bpom), 100_000)], "2026-09-01");
    assert.ok(!before.ok && before.errors.realization_date, "not before the Pengajuan");
    const edited = await updatePermitRealization(a.id, { permit_request_id: p.id, realization_date: "2026-09-26", note: "ubah", lines: [est(p.lineOf(f.pre), 560_000)] }, actor);
    assert.ok(edited.ok, JSON.stringify(edited));
    assert.ok((await make(p.id, [extra(f.micro, 150_000)])).ok, "the Tambahan dropped from the Draft is free again");
  });

  test("Terbitkan locks it; Batalkan frees its lines; the Pengajuan refuses Tutup and Batalkan while one is live", async () => {
    const p = await openRequest();
    const a = await make(p.id, [est(p.lineOf(f.pre), 550_000), est(p.lineOf(f.bpom), 100_000)]);
    assert.ok(a.ok);
    assert.match((await prisma.$transaction((tx) => draftRealizationRefusal(tx, p.id))) ?? "", /Draft/, "Tutup waits for the Draft");
    assert.ok((await transitionPermitRealization(a.id, "issue", actor)).ok);
    assert.equal((await getPermitRealization(a.id))!.status, "Issued");
    assert.ok(!(await updatePermitRealization(a.id, { permit_request_id: p.id, realization_date: "2026-09-25", note: "", lines: [est(p.lineOf(f.pre), 1)] }, actor)).ok, "an issued one is locked");
    assert.equal(await prisma.$transaction((tx) => draftRealizationRefusal(tx, p.id)), null);
    assert.match((await prisma.$transaction((tx) => liveRealizationRefusal(tx, p.id))) ?? "", /Realisasi/, "Batalkan of the Pengajuan waits");
    assert.ok((await requestsAwaitingRealization()).some((r) => r.id === p.id), "the stabilitas line still waits");

    const b = await make(p.id, [est(p.lineOf(f.stab), 180_000)]);
    assert.ok(b.ok);
    assert.ok((await requestsAwaitingRealization()).some((r) => r.id === p.id), "a Draft does not count (P395)");
    assert.ok((await transitionPermitRealization(b.id, "issue", actor)).ok);
    assert.ok(!(await requestsAwaitingRealization()).some((r) => r.id === p.id));

    assert.ok(!(await transitionPermitRealization(b.id, "cancel", actor)).ok, "a reason is required");
    assert.ok((await transitionPermitRealization(b.id, "cancel", actor, "salah harga")).ok);
    assert.ok((await make(p.id, [est(p.lineOf(f.stab), 175_000)])).ok, "the cancelled one\x27s line is free again");
  });
});
