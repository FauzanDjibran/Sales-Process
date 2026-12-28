import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createCashReceipt, transitionCashReceipt, type CashReceiptInput } from "../src/lib/erp/cash-bank-tx";
import { cashPaymentOptions, createCashPayment, paidPermitCostRefusal, transitionCashPayment } from "../src/lib/erp/cash-payment";
import { createPermitRealization, getPermitRealization, transitionPermitRealization } from "../src/lib/erp/permit-realization";
import {
  createPermitRequest,
  transitionPermitRequest,
} from "../src/lib/erp/permit-request";
import { createPermitAdvance, liveAdvanceRefusal, transitionPermitAdvance } from "../src/lib/erp/permit-advance";
import { createTaxDocsForReceipt } from "../src/lib/erp/tax-document";
import { createPermitInvoice, liveInvoiceOfRealizationRefusal, transitionPermitInvoice } from "../src/lib/erp/permit-invoice";
import { CASH_BANK_SUBCATEGORY } from "../src/lib/erp/records";
import {
  FIXTURE_PREFIX,
  cleanupFiscalYear,
  cleanupFixtures,
  disconnect,
  makeAccount,
  makePartner,
  openFiscalYear,
  prisma,
  systemUserId,
} from "./helpers";

/**
 * The Perizinan flow through the books (P137, P397, Perizinan-Realisasi-Plan.md
 * §7–§9): Uang Muka Perizinan drawn from an approved Pengajuan's estimate, paid
 * by the same Penerimaan dari Customer as a goods bill; Realisasi paid by Biaya
 * Perizinan without a partner; Invoice Perizinan billing Realisasi, in the four
 * scenarios of the plan — realised as estimated, higher with a Tambahan, lower
 * with Uang Muka left, and two Realisasi on two invoices.
 */

let actor = 0;
const f = {} as Record<string, number>;
const requests: number[] = [];
const advances: number[] = [];
const receipts: number[] = [];
const invoices: number[] = [];
const realizations: number[] = [];
const savedSettings = new Map<string, string | null>();
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
const today = new Date().toISOString().slice(0, 10);

async function setMapping(k: string, v: string | null) {
  if (!savedSettings.has(k)) {
    savedSettings.set(k, (await prisma.sysSetting.findUnique({ where: { setting_key: k } }))?.setting_value ?? null);
  }
  await prisma.sysSetting.upsert({
    where: { setting_key: k },
    update: { setting_value: v },
    create: { setting_key: k, setting_value: v, updated_by: actor },
  });
}

/** An approved Pengajuan: 500.000 + 100.000 + 200.000 Exclude, PPh 23 2 %. */
async function approvedRequest() {
  const r = await createPermitRequest(
    {
      request_date: today,
      customer_id: f.customer,
      address_id: f.address,
      term_id: f.term,
      price_mode: "Exclude",
      is_taxable: true,
      withholding_tax_id: f.wht,
      po_no: "PO-PRZ",
      po_date: "",
      salesperson: "",
      product_name: "Serum Uji",
      note: "",
    },
    [
      { permit_type_id: f.pre, description: "", estimate_price: 500_000 },
      { permit_type_id: f.bpom, description: "", estimate_price: 100_000 },
      { permit_type_id: f.stab, description: "", estimate_price: 200_000 },
    ],
    actor
  );
  assert.ok(r.ok, JSON.stringify(r));
  requests.push(r.id);
  assert.ok((await transitionPermitRequest(r.id, "submit", actor)).ok);
  assert.ok((await transitionPermitRequest(r.id, "approve", actor)).ok);
  return r.id;
}

before(async () => {
  actor = await systemUserId();
  await openFiscalYear();
  const sub = async (label: string) =>
    (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: label } }, orderBy: { id: "asc" } })).subcategory_label;
  f.pphAcc = await makeAccount({ subcategoryLabel: await sub("1") });
  f.permitAdvAcc = await makeAccount({ subcategoryLabel: await sub("2"), normalBalance: "Kredit", partnerCategoryLabel: "Customer" });
  f.vatAcc = await makeAccount({ subcategoryLabel: await sub("2"), normalBalance: "Kredit" });
  await setMapping("permit_advance_account", String(f.permitAdvAcc));
  await setMapping("output_vat_account", String(f.vatAcc));
  f.costAcc = await makeAccount({ subcategoryLabel: await sub("5") });
  await setMapping("permit_cost_account", String(f.costAcc));
  f.arAcc = await makeAccount({ subcategoryLabel: await sub("1"), partnerCategoryLabel: "Customer" });
  f.revAcc = await makeAccount({ subcategoryLabel: await sub("4"), normalBalance: "Kredit" });
  await setMapping("receivable_account", String(f.arAcc));
  await setMapping("permit_revenue_account", String(f.revAcc));

  const currency = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
  f.bankAcc = await makeAccount({ subcategoryLabel: CASH_BANK_SUBCATEGORY });
  f.bank = (
    await prisma.mCashBank.create({
      data: { cash_bank_code: `test.${key("B")}`, cash_bank_label: key("B"), cash_bank_name: "Bank", cash_bank_type: "Bank", currency_id: currency, account_id: f.bankAcc, created_by: actor },
    })
  ).id;

  f.customer = await makePartner({ categoryLabel: "Customer" });
  await prisma.mPartner.update({
    where: { id: f.customer },
    data: { taxpayer_type: "Badan", tax_id_type: "NPWP", tax_id: "0987654321098765", tax_name: "PT FIXTURE", is_pkp: true },
  });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  f.address = (await prisma.mPartnerAddress.create({ data: { partner_id: f.customer, village_id: village.id, street: "Kantor", created_by: actor } })).id;
  f.term = (await prisma.refPaymentTerm.create({ data: { term_code: `test.${key("T")}`, term_label: key("T"), term_name: "Net 7", due_days: 7, created_by: actor } })).id;
  f.wht = (await prisma.refWithholdingTax.create({ data: { wht_code: `test.${key("W")}`, wht_label: key("W"), wht_name: "PPh 23 Uji", rate: 2, account_id: f.pphAcc, created_by: actor } })).id;
  const type = async (l: string) =>
    (await prisma.refPermitType.create({ data: { permit_code: `test.${key(l)}`, permit_label: key(l), permit_name: l, category: "Regulatory", created_by: actor } })).id;
  f.pre = await type("PRE");
  f.bpom = await type("BPOM");
  f.stab = await type("STAB");
  f.micro = await type("MICRO");
});

after(async () => {
  if (invoices.length) {
    const invType = (await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: "fin_ar_permit_invoice" } })).id;
    const fk = await prisma.taxFaktur.findMany({ where: { source_doc_type_id: invType, source_doc_id: { in: invoices } }, select: { id: true } });
    await prisma.taxFakturRef.deleteMany({ where: { faktur_id: { in: fk.map((x) => x.id) } } });
    await prisma.taxFakturLine.deleteMany({ where: { faktur_id: { in: fk.map((x) => x.id) } } });
    await prisma.taxFaktur.deleteMany({ where: { id: { in: fk.map((x) => x.id) } } });
    const items = await prisma.finArItem.findMany({ where: { source_doc_type_id: invType, source_doc_id: { in: invoices } }, select: { id: true } });
    const ids = items.map((i) => i.id);
    await prisma.finArLedger.deleteMany({ where: { OR: [{ item_id: { in: ids } }, { counter_item_id: { in: ids } }, { doc_type_id: invType, doc_id: { in: invoices } }] } });
    await prisma.finArItem.deleteMany({ where: { id: { in: ids } } });
    await prisma.finArPermitInvoice.deleteMany({ where: { id: { in: invoices } } });
    await prisma.auditLog.deleteMany({ where: { entity_key: "fin_ar_permit_invoice", row_id: { in: invoices } } });
  }
  if (receipts.length) {
    const receiptType = (await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: "fin_cash_bank_tx" } })).id;
    const fk = await prisma.taxFaktur.findMany({ where: { source_doc_type_id: receiptType, source_doc_id: { in: receipts } }, select: { id: true } });
    await prisma.taxFakturLine.deleteMany({ where: { faktur_id: { in: fk.map((x) => x.id) } } });
    await prisma.taxFaktur.deleteMany({ where: { id: { in: fk.map((x) => x.id) } } });
    await prisma.taxWithholdingSlip.deleteMany({ where: { receipt_id: { in: receipts } } });
    await prisma.auditLog.deleteMany({ where: { entity_key: { in: ["tax_faktur", "tax_withholding_slip"] }, row_id: { in: fk.map((x) => x.id) } } });
    const items = await prisma.finArItem.findMany({
      where: { entries: { some: { event: "Create", doc_id: { in: receipts }, doc_type: { doc_table: "fin_cash_bank_tx" } } } },
      select: { id: true },
    });
    await prisma.finArLedger.deleteMany({ where: { item_id: { in: items.map((i) => i.id) } } });
    await prisma.finArItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } });
    await prisma.finCashBankTx.deleteMany({ where: { id: { in: receipts } } });
  }
  await prisma.auditLog.deleteMany({ where: { entity_key: "fin_cash_bank_tx", row_id: { in: receipts } } });
  await prisma.finArPermitAdvance.deleteMany({ where: { id: { in: advances } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "fin_ar_permit_advance", row_id: { in: advances } } });
  await prisma.salPermitRealization.deleteMany({ where: { id: { in: realizations } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_permit_realization", row_id: { in: realizations } } });
  await prisma.salPermitRequestLine.deleteMany({ where: { request_id: { in: requests } } });
  await prisma.salPermitRequest.deleteMany({ where: { id: { in: requests } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_permit_request", row_id: { in: requests } } });
  for (const [k, v] of savedSettings) await prisma.sysSetting.update({ where: { setting_key: k }, data: { setting_value: v } });
  await prisma.refPermitType.deleteMany({ where: { id: { in: [f.pre, f.bpom, f.stab, f.micro] } } });
  if (f.wht) await prisma.refWithholdingTax.delete({ where: { id: f.wht } });
  await prisma.refPaymentTerm.deleteMany({ where: { id: f.term } });
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

/** A paid Uang Muka Perizinan of 100 % of the estimate: its 800.000 Uang Muka item's id. */
async function paidAdvance(requestId: number): Promise<number> {
  const a = await createPermitAdvance(
    { order_id: requestId, advance_date: today, due_date: today, cash_bank_id: f.bank, description: "UM", note: "", amount_type: "Percent", amount_value: 100 },
    actor
  );
  assert.ok(a.ok, JSON.stringify(a));
  advances.push(a.id);
  assert.ok((await transitionPermitAdvance(a.id, "issue", actor)).ok);
  const rc = await createCashReceipt(
    { purpose: "customer_receipt", tx_date: today, partner_id: f.customer, cash_bank_id: f.bank, bank_ref: "", note: "", bank_charge: 0, lines: [{ doc_type: "fin_ar_permit_advance", doc_id: a.id, settled: 888_000 }] },
    actor
  );
  assert.ok(rc.ok, JSON.stringify(rc));
  receipts.push(rc.id);
  assert.deepEqual(await transitionCashReceipt(rc.id, "post", actor, undefined, (tx) => createTaxDocsForReceipt(tx, rc.id, actor)), { ok: true });
  return (await prisma.finArItem.findFirstOrThrow({ where: { source_doc_type: { doc_table: "fin_ar_permit_advance" }, source_doc_id: a.id } })).id;
}

/**
 * One scenario: realise the three estimate lines at `prices` (and a Tambahan
 * MICRO when given), bill it with `used` of the Uang Muka, post; returns the
 * invoice's figures, the Pengajuan's status and the Uang Muka left.
 */
async function scenario(prices: [number, number, number], used: number, tambahan = 0) {
  const id = await approvedRequest();
  const itemId = await paidAdvance(id);
  const lines = await prisma.salPermitRequestLine.findMany({ where: { request_id: id }, orderBy: { line_no: "asc" } });
  const r = await createPermitRealization(
    {
      permit_request_id: id,
      realization_date: today,
      note: "",
      lines: [
        ...lines.map((l, i) => ({ request_line_id: l.id, permit_type_id: null, description: "", realized_price: prices[i] })),
        ...(tambahan ? [{ request_line_id: null, permit_type_id: f.micro, description: "", realized_price: tambahan }] : []),
      ],
    },
    actor
  );
  assert.ok(r.ok, JSON.stringify(r));
  realizations.push(r.id);
  assert.ok((await transitionPermitRealization(r.id, "issue", actor)).ok);
  const v = await createPermitInvoice(
    { permit_request_id: id, realization_ids: [r.id], invoice_date: today, address_id: f.address, cash_bank_id: f.bank, description: "Jasa", note: "" },
    [{ ar_item_id: itemId, dpp_used: used }],
    actor
  );
  assert.ok(v.ok, JSON.stringify(v));
  invoices.push(v.id);
  assert.deepEqual(await transitionPermitInvoice(v.id, "post", actor), { ok: true });
  const inv = await prisma.finArPermitInvoice.findUniqueOrThrow({ where: { id: v.id } });
  return {
    figures: [inv.dpp_amount, inv.advance_dpp_amount, inv.full_ppn_amount, inv.advance_ppn_amount, inv.ppn_amount, inv.total_amount].map((d) => d.toNumber()),
    status: (await prisma.salPermitRequest.findUniqueOrThrow({ where: { id } })).status,
    advanceLeft: (await prisma.finArItem.findUniqueOrThrow({ where: { id: itemId } })).current_balance.toNumber(),
  };
}

describe("Invoice Perizinan scenarios (P397 §8 step 6)", () => {
  // Figures: [DPP, Uang Muka DPP, PPN penuh, PPN uang muka, PPN, total]; 12 % on 11/12, Exclude.
  test("realised as estimated: the Uang Muka covers it whole, nothing left to bill", async () => {
    const r = await scenario([500_000, 100_000, 200_000], 800_000);
    assert.deepEqual(r, { figures: [800_000, 800_000, 88_000, 88_000, 0, 0], status: "Closed", advanceLeft: 0 });
  });

  test("realised higher with a Tambahan: the invoice bills the rest above the Uang Muka", async () => {
    const r = await scenario([500_000, 100_000, 200_000], 800_000, 150_000);
    assert.deepEqual(r, { figures: [950_000, 800_000, 104_500, 88_000, 16_500, 166_500], status: "Closed", advanceLeft: 0 });
  });

  test("realised lower: the Uang Muka left stays on its item, to be refunded later", async () => {
    const r = await scenario([400_000, 100_000, 200_000], 700_000);
    assert.deepEqual(r, { figures: [700_000, 700_000, 77_000, 77_000, 0, 0], status: "Closed", advanceLeft: 100_000 });

    // The leftover goes back to the customer (P431): its DPP and PPN, less its share of the PPh.
    const bill = (await cashPaymentOptions()).bills.find((b) => b.kind === "fin_ar_permit_advance" && b.id === advances.at(-1))!;
    assert.deepEqual([bill.open, bill.dpp, bill.ppn], [111_000, 100_000, 11_000]);
    const p = await createCashPayment(
      { purpose: "customer_refund", tx_date: today, partner_id: f.customer, cash_bank_id: f.bank, bank_ref: "", note: "", bank_charge: 0, lines: [{ doc_type: "fin_ar_permit_advance", doc_id: bill.id, settled: bill.open }] },
      actor
    );
    assert.ok(p.ok, JSON.stringify(p));
    receipts.push(p.id);
    assert.deepEqual(await transitionCashPayment(p.id, "post", actor), { ok: true });
    const item = await prisma.finArItem.findFirstOrThrow({ where: { source_doc_type: { doc_table: "fin_ar_permit_advance" }, source_doc_id: bill.id } });
    assert.deepEqual([item.current_balance.toNumber(), item.paid_amount.toNumber()], [0, 888_000]);
  });
});

describe("Uang Muka Perizinan", () => {
  test("drawn from the estimate, paid through Penerimaan dari Customer, into Uang Muka Perizinan", async () => {
    const requestId = await approvedRequest();
    // In full by default (Z11): 100 % of the 800.000 estimate, PPN 88.000, PPh 23 16.000.
    const a = await createPermitAdvance(
      { order_id: requestId, advance_date: today, due_date: today, cash_bank_id: f.bank, description: "UM perizinan", note: "", amount_type: "Percent", amount_value: 100 },
      actor
    );
    assert.ok(a.ok, JSON.stringify(a));
    advances.push(a.id);
    assert.match(a.advanceNo, /^UMP\/\d{4}\/\d{2}\/\d{4}$/);
    const over = await createPermitAdvance(
      { order_id: requestId, advance_date: today, due_date: today, cash_bank_id: f.bank, description: "x", note: "", amount_type: "Amount", amount_value: 1 },
      actor
    );
    assert.ok(!over.ok && over.errors.amount_value, "the live bills never exceed the estimate");
    assert.deepEqual(await transitionPermitAdvance(a.id, "issue", actor), { ok: true });

    // The Pengajuan cannot be cancelled while the bill is live (Z6).
    assert.match((await prisma.$transaction((tx) => liveAdvanceRefusal(tx, requestId))) ?? "", /Uang Muka Perizinan/);

    // 888.000 − 16.000 PPh received.
    const input: CashReceiptInput = {
      purpose: "customer_receipt",
      tx_date: today,
      partner_id: f.customer,
      cash_bank_id: f.bank,
      bank_ref: "",
      note: "",
      bank_charge: 0,
      lines: [{ doc_type: "fin_ar_permit_advance", doc_id: a.id, settled: 888_000 }],
    };
    const rc = await createCashReceipt(input, actor);
    assert.ok(rc.ok, JSON.stringify(rc));
    receipts.push(rc.id);
    const posted = await transitionCashReceipt(rc.id, "post", actor, undefined, (tx) => createTaxDocsForReceipt(tx, rc.id, actor));
    assert.deepEqual(posted, { ok: true });

    const tx = await prisma.finCashBankTx.findUniqueOrThrow({ where: { id: rc.id }, include: { journal: { include: { lines: true } } } });
    const by = (acc: number) => tx.journal!.lines.filter((l) => l.account_id === acc);
    assert.equal(by(f.permitAdvAcc)[0].kredit_amount.toNumber(), 800_000, "Cr Uang Muka Perizinan, the DPP part");
    assert.equal(by(f.vatAcc)[0].kredit_amount.toNumber(), 88_000);
    assert.equal(by(f.pphAcc)[0].debit_amount.toNumber(), 16_000);
    assert.equal(by(f.bankAcc)[0].debit_amount.toNumber(), 872_000);

    const item = await prisma.finArItem.findFirstOrThrow({
      where: { source_doc_type: { doc_table: "fin_ar_permit_advance" }, source_doc_id: a.id },
      include: { scope_doc_type: true },
    });
    assert.deepEqual([item.item_type, item.current_balance.toNumber(), item.paid_amount.toNumber(), item.scope_doc_type?.doc_table, item.scope_doc_id], ["Advance", 800_000, 888_000, "sal_permit_request", requestId]);
    const faktur = await prisma.taxFaktur.findFirstOrThrow({ where: { ar_item_id: item.id }, include: { lines: true } });
    assert.deepEqual([faktur.kind, faktur.dpp.toNumber(), faktur.ppn.toNumber(), faktur.lines.length, faktur.scope_doc_id], ["Advance", 800_000, 88_000, 1, requestId]);
    assert.equal(faktur.lines[0].item_label, null, "one description line, no item (Z1)");
  });

  test("Biaya Perizinan pays an issued Realisasi's DPP without a partner, no tax, and fixes it (P397 RZ10–RZ14)", async () => {
    const id = await approvedRequest();
    const lines = await prisma.salPermitRequestLine.findMany({ where: { request_id: id }, orderBy: { line_no: "asc" } });
    const r = await createPermitRealization(
      {
        permit_request_id: id,
        realization_date: today,
        note: "",
        lines: [
          { request_line_id: lines[0].id, permit_type_id: null, description: "", realized_price: 400_000 },
          { request_line_id: lines[1].id, permit_type_id: null, description: "", realized_price: 100_000 },
          { request_line_id: null, permit_type_id: f.micro, description: "", realized_price: 200_000 },
        ],
      },
      actor
    );
    assert.ok(r.ok, JSON.stringify(r));
    realizations.push(r.id);
    const pay = (settled: number, partner: number | null = null) =>
      createCashPayment(
        { purpose: "permit_cost", tx_date: today, partner_id: partner, cash_bank_id: f.bank, bank_ref: "LAB", note: "", bank_charge: 0, lines: [{ doc_type: "sal_permit_realization", doc_id: r.id, settled }] },
        actor
      );
    assert.ok(!(await pay(100_000)).ok, "a Draft Realisasi is not paid");
    assert.ok((await transitionPermitRealization(r.id, "issue", actor)).ok);
    assert.ok(!(await pay(700_001)).ok, "never beyond the DPP");

    const p = await pay(300_000, f.customer);
    assert.ok(p.ok, JSON.stringify(p));
    receipts.push(p.id);
    assert.deepEqual(await transitionCashPayment(p.id, "post", actor), { ok: true });
    const tx = await prisma.finCashBankTx.findUniqueOrThrow({ where: { id: p.id }, include: { journal: { include: { lines: true } } } });
    assert.equal(tx.partner_id, null, "the purpose names no partner, whatever the form sent");
    const lineOf = (acc: number) => tx.journal!.lines.find((l) => l.account_id === acc)!;
    assert.equal(lineOf(f.costAcc).debit_amount.toNumber(), 300_000, "Dr Biaya Perizinan");
    assert.equal(lineOf(f.bankAcc).kredit_amount.toNumber(), 300_000, "Cr Kas & Bank");
    assert.equal(tx.journal!.lines.length, 2, "no tax");
    assert.ok(tx.journal!.lines.every((l) => l.partner_id === null));
    const stored = await prisma.salPermitRealization.findUniqueOrThrow({ where: { id: r.id } });
    assert.equal(stored.cost_paid_amount.toNumber(), 300_000);
    assert.ok(!(await pay(400_001)).ok, "never beyond what is left");

    // Paid in part: Batalkan is refused (RZ10).
    assert.match((await prisma.$transaction((t) => paidPermitCostRefusal(t, r.id))) ?? "", /sudah dibayar/);
    const refused = await transitionPermitRealization(r.id, "cancel", actor, "salah", paidPermitCostRefusal);
    assert.ok(!refused.ok);
    assert.equal((await getPermitRealization(r.id))!.status, "Issued");
  });

  test("two Realisasi billed by two invoices, the Uang Muka used in stages, the Pengajuan closing itself (P397 RZ4, RZ15, RZ16)", async () => {
    const id = await approvedRequest();
    const lines = await prisma.salPermitRequestLine.findMany({ where: { request_id: id }, orderBy: { line_no: "asc" } });
    // Uang Muka 100 % of the estimate, paid: an 800.000 Uang Muka item.
    const a = await createPermitAdvance(
      { order_id: id, advance_date: today, due_date: today, cash_bank_id: f.bank, description: "UM", note: "", amount_type: "Percent", amount_value: 100 },
      actor
    );
    assert.ok(a.ok, JSON.stringify(a));
    advances.push(a.id);
    assert.ok((await transitionPermitAdvance(a.id, "issue", actor)).ok);
    const rc = await createCashReceipt(
      { purpose: "customer_receipt", tx_date: today, partner_id: f.customer, cash_bank_id: f.bank, bank_ref: "", note: "", bank_charge: 0, lines: [{ doc_type: "fin_ar_permit_advance", doc_id: a.id, settled: 888_000 }] },
      actor
    );
    assert.ok(rc.ok, JSON.stringify(rc));
    receipts.push(rc.id);
    assert.deepEqual(await transitionCashReceipt(rc.id, "post", actor, undefined, (tx) => createTaxDocsForReceipt(tx, rc.id, actor)), { ok: true });
    const item = await prisma.finArItem.findFirstOrThrow({ where: { source_doc_type: { doc_table: "fin_ar_permit_advance" }, source_doc_id: a.id } });

    const realize = async (rows: { request_line_id: number; realized_price: number }[]) => {
      const r = await createPermitRealization({ permit_request_id: id, realization_date: today, note: "", lines: rows.map((x) => ({ ...x, permit_type_id: null, description: "" })) }, actor);
      assert.ok(r.ok, JSON.stringify(r));
      realizations.push(r.id);
      assert.ok((await transitionPermitRealization(r.id, "issue", actor)).ok);
      return r.id;
    };
    const ra = await realize([
      { request_line_id: lines[0].id, realized_price: 500_000 },
      { request_line_id: lines[1].id, realized_price: 100_000 },
    ]);
    const rb = await realize([{ request_line_id: lines[2].id, realized_price: 200_000 }]);

    const invoice = async (ids: number[], used: number) =>
      createPermitInvoice(
        { permit_request_id: id, realization_ids: ids, invoice_date: today, address_id: f.address, cash_bank_id: f.bank, description: "Jasa", note: "" },
        [{ ar_item_id: item.id, dpp_used: used }],
        actor
      );
    assert.ok(!(await invoice([], 1)).ok, "at least one Realisasi");
    const i1 = await invoice([ra], 300_000);
    assert.ok(i1.ok, JSON.stringify(i1));
    invoices.push(i1.id);
    const stored = await prisma.finArPermitInvoice.findUniqueOrThrow({ where: { id: i1.id }, include: { realizations: true } });
    // DPP 600.000 (RZ16); PPN 66.000 less the advance's 33.000; total = 300.000 + 33.000.
    assert.deepEqual([stored.dpp_amount.toNumber(), stored.full_ppn_amount.toNumber(), stored.ppn_amount.toNumber(), stored.total_amount.toNumber()], [600_000, 66_000, 33_000, 333_000]);
    assert.deepEqual(stored.realizations.map((r) => r.realization_id), [ra]);

    const twice = await invoice([ra], 1);
    assert.ok(!twice.ok && /sudah ditagih/.test(twice.errors.realization_ids ?? ""), "a Realisasi is billed by one live invoice");
    assert.match((await prisma.$transaction((t) => liveInvoiceOfRealizationRefusal(t, ra))) ?? "", /ditagih/);

    assert.deepEqual(await transitionPermitInvoice(i1.id, "post", actor), { ok: true });
    assert.equal((await prisma.salPermitRequest.findUniqueOrThrow({ where: { id } })).status, "Open", "Realisasi B is not billed yet");

    const i2 = await invoice([rb], 500_000);
    assert.ok(!i2.ok, "DPP used never beyond the invoice's DPP");
    const i3 = await invoice([rb], 200_000);
    assert.ok(i3.ok, JSON.stringify(i3));
    invoices.push(i3.id);
    assert.deepEqual(await transitionPermitInvoice(i3.id, "post", actor), { ok: true });
    const closed = await prisma.salPermitRequest.findUniqueOrThrow({ where: { id } });
    assert.deepEqual([closed.status, closed.status_reason], ["Closed", null], "realised and billed whole, it closes itself");
    assert.equal((await prisma.finArItem.findUniqueOrThrow({ where: { id: item.id } })).current_balance.toNumber(), 300_000, "the Uang Muka used in stages");
  });

  test("an Open Pengajuan takes an advance; a closed one does not (P397 RZ4)", async () => {
    const id = await approvedRequest();
    const a = await createPermitAdvance(
      { order_id: id, advance_date: today, due_date: today, cash_bank_id: f.bank, description: "UM", note: "", amount_type: "Percent", amount_value: 50 },
      actor
    );
    assert.ok(a.ok, JSON.stringify(a));
    advances.push(a.id);
    const other = await approvedRequest();
    assert.ok((await transitionPermitRequest(other, "close", actor, "uji batal")).ok);
    const refused = await createPermitAdvance(
      { order_id: other, advance_date: today, due_date: today, cash_bank_id: f.bank, description: "UM", note: "", amount_type: "Percent", amount_value: 50 },
      actor
    );
    assert.ok(!refused.ok && refused.errors.order_id, "a closed Pengajuan takes no new advance");
  });
});
