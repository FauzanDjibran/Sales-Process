import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createCashReceipt, transitionCashReceipt } from "../src/lib/erp/cash-bank-tx";
import { createCashPayment, transitionCashPayment } from "../src/lib/erp/cash-payment";
import { createArCharge, transitionArCharge, type ArChargeInput } from "../src/lib/erp/ar-charge";
import { createApCharge, transitionApCharge, type ApChargeInput } from "../src/lib/erp/ap-charge";
import { computeCharge } from "../src/lib/erp/charge-shape";
import { CASH_BANK_SUBCATEGORY } from "../src/lib/erp/records";
import { FIXTURE_PREFIX, cleanupFiscalYear, cleanupFixtures, disconnect, makeAccount, makePartner, openFiscalYear, prisma, systemUserId } from "./helpers";

/**
 * Tagihan Lain-lain (Tagihan-Lain-lain-Plan.md) through the books: a sales
 * bill posted to its Jenis' revenue accounts and settled by Penerimaan dari
 * Customer with PPh withheld; a purchase bill with the company's PPh doubled
 * for a supplier without an NPWP, paid in cash by Pembayaran ke Supplier.
 */

let actor = 0;
const f = {} as Record<string, number>;
const arCharges: number[] = [];
const apCharges: number[] = [];
const txs: number[] = [];
const savedSettings = new Map<string, string | null>();
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
const today = new Date().toISOString().slice(0, 10);

async function setMapping(k: string, v: string | null) {
  if (!savedSettings.has(k)) savedSettings.set(k, (await prisma.sysSetting.findUnique({ where: { setting_key: k } }))?.setting_value ?? null);
  await prisma.sysSetting.upsert({ where: { setting_key: k }, update: { setting_value: v }, create: { setting_key: k, setting_value: v, updated_by: actor } });
}

before(async () => {
  actor = await systemUserId();
  await openFiscalYear();
  const sub = async (label: string) =>
    (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: label } }, orderBy: { id: "asc" } })).subcategory_label;
  f.arAcc = await makeAccount({ subcategoryLabel: await sub("1"), partnerCategoryLabel: "Customer" });
  f.apAcc = await makeAccount({ subcategoryLabel: await sub("2"), normalBalance: "Kredit", partnerCategoryLabel: "Supplier" });
  f.outVat = await makeAccount({ subcategoryLabel: await sub("2"), normalBalance: "Kredit" });
  f.inVat = await makeAccount({ subcategoryLabel: await sub("1") });
  f.pphPrepaid = await makeAccount({ subcategoryLabel: await sub("1") });
  f.pphPayable = await makeAccount({ subcategoryLabel: await sub("2"), normalBalance: "Kredit" });
  f.rev1 = await makeAccount({ subcategoryLabel: await sub("4"), normalBalance: "Kredit" });
  f.rev2 = await makeAccount({ subcategoryLabel: await sub("4"), normalBalance: "Kredit" });
  f.exp = await makeAccount({ subcategoryLabel: await sub("5") });
  f.control = await makeAccount({ subcategoryLabel: await sub("4"), normalBalance: "Kredit", controlAccount: true });
  await setMapping("receivable_account", String(f.arAcc));
  await setMapping("payable_account", String(f.apAcc));
  await setMapping("output_vat_account", String(f.outVat));
  await setMapping("input_vat_account", String(f.inVat));

  const currency = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
  f.bankAcc = await makeAccount({ subcategoryLabel: CASH_BANK_SUBCATEGORY });
  f.bank = (
    await prisma.mCashBank.create({
      data: { cash_bank_code: `test.${key("B")}`, cash_bank_label: key("B"), cash_bank_name: "Bank", cash_bank_type: "Bank", currency_id: currency, account_id: f.bankAcc, created_by: actor },
    })
  ).id;

  f.customer = await makePartner({ categoryLabel: "Customer" });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  f.address = (await prisma.mPartnerAddress.create({ data: { partner_id: f.customer, village_id: village.id, street: "Kantor", is_billing: true, created_by: actor } })).id;
  // A supplier without an NPWP and not a PKP: no PPN, its PPh doubled (B10, B12).
  f.supplier = await makePartner({ categoryLabel: "Supplier" });
  f.term = (await prisma.refPaymentTerm.create({ data: { term_code: `test.${key("T")}`, term_label: key("T"), term_name: "Net 14", due_days: 14, created_by: actor } })).id;
  f.whtSales = (await prisma.refWithholdingTax.create({ data: { wht_code: `test.${key("WS")}`, wht_label: key("WS"), wht_name: "PPh 23", rate: 2, usage: "Sales", account_id: f.pphPrepaid, created_by: actor } })).id;
  f.whtBuy = (await prisma.refWithholdingTax.create({ data: { wht_code: `test.${key("WB")}`, wht_label: key("WB"), wht_name: "PPh 23 Beli", rate: 2, usage: "Purchase", account_id: f.pphPayable, created_by: actor } })).id;
  const type = async (l: string, usage: "Sales" | "Purchase", account: number) =>
    (await prisma.refChargeType.create({ data: { charge_code: `test.${key(l)}`, charge_label: key(l), charge_name: l, usage, account_id: account, created_by: actor } })).id;
  f.ongkir = await type("ONGKIR", "Sales", f.rev1);
  f.handling = await type("HANDLING", "Sales", f.rev2);
  f.sewa = await type("SEWA", "Purchase", f.exp);
  f.badType = await type("BAD", "Sales", f.control);
});

after(async () => {
  const drop = async (table: string, ids: number[], ap: boolean) => {
    if (!ids.length) return;
    const typeId = (await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: table } })).id;
    if (ap) {
      const items = (await prisma.finApItem.findMany({ where: { source_doc_type_id: typeId, source_doc_id: { in: ids } }, select: { id: true } })).map((i) => i.id);
      await prisma.finApLedger.deleteMany({ where: { item_id: { in: items } } });
      await prisma.finApItem.deleteMany({ where: { id: { in: items } } });
      await prisma.finApCharge.deleteMany({ where: { id: { in: ids } } });
    } else {
      const items = (await prisma.finArItem.findMany({ where: { source_doc_type_id: typeId, source_doc_id: { in: ids } }, select: { id: true } })).map((i) => i.id);
      await prisma.finArLedger.deleteMany({ where: { item_id: { in: items } } });
      await prisma.finArItem.deleteMany({ where: { id: { in: items } } });
      await prisma.finArCharge.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.auditLog.deleteMany({ where: { entity_key: table, row_id: { in: ids } } });
  };
  await prisma.taxWithholdingSlip.deleteMany({ where: { receipt_id: { in: txs } } });
  await prisma.finCashBankTx.deleteMany({ where: { id: { in: txs } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "fin_cash_bank_tx", row_id: { in: txs } } });
  await drop("fin_ar_charge", arCharges, false);
  await drop("fin_ap_charge", apCharges, true);
  for (const [k, v] of savedSettings) await prisma.sysSetting.update({ where: { setting_key: k }, data: { setting_value: v } });
  await prisma.refChargeType.deleteMany({ where: { id: { in: [f.ongkir, f.handling, f.sewa, f.badType] } } });
  await prisma.refWithholdingTax.deleteMany({ where: { id: { in: [f.whtSales, f.whtBuy] } } });
  await prisma.refPaymentTerm.deleteMany({ where: { id: f.term } });
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

const salesInput = (over: Partial<ArChargeInput> = {}): ArChargeInput => ({
  customer_id: f.customer,
  charge_date: today,
  payment_term_id: f.term,
  address_id: f.address,
  cash_bank_id: f.bank,
  is_taxable: true,
  price_mode: "Exclude",
  withholding_tax_id: f.whtSales,
  note: "",
  lines: [
    { charge_type_id: f.ongkir, amount: 100_000, description: "Ongkir Jakarta" },
    { charge_type_id: f.handling, amount: 50_000, description: "" },
  ],
  ...over,
});

const purchaseInput = (over: Partial<ApChargeInput> = {}): ApChargeInput => ({
  supplier_id: f.supplier,
  charge_date: today,
  payment_term_id: f.term,
  supplier_invoice_no: `INV-${stamp}`,
  supplier_invoice_date: today,
  supplier_tax_invoice_no: "",
  is_taxable: false,
  price_mode: "Exclude",
  withholding_tax_id: f.whtBuy,
  note: "",
  lines: [{ charge_type_id: f.sewa, amount: 100_000, description: "Sewa gudang" }],
  ...over,
});

describe("charge arithmetic", () => {
  test("PPN once on the total, the DPP shared over the lines to the rupiah", () => {
    const x = computeCharge({ amounts: [100_000, 50_001], mode: "Include", taxable: true, rates: { rate: 12, otherNum: 11, otherDen: 12 }, withholdingRate: 2 });
    assert.equal(x.dpp + x.ppn <= x.amount, true);
    assert.equal(x.lineDpp.reduce((a, b) => a + b, 0), x.dpp);
    const y = computeCharge({ amounts: [100_000, 50_000], mode: "Exclude", taxable: true, rates: { rate: 12, otherNum: 11, otherDen: 12 }, withholdingRate: 2 });
    assert.deepEqual([y.dpp, y.dppOther, y.ppn, y.total, y.pph, y.lineDpp], [150_000, 137_500, 16_500, 166_500, 3_000, [100_000, 50_000]]);
  });
});

describe("Tagihan Lain-lain Penjualan", () => {
  test("refuses a Jenis whose account is a Control Account, and a purchase Jenis", async () => {
    const r = await createArCharge(salesInput({ lines: [{ charge_type_id: f.sewa, amount: 10_000, description: "" }] }), actor);
    assert.ok(!r.ok && r.errors["lines.0.charge_type_id"], JSON.stringify(r));
    const ok = await createArCharge(salesInput({ lines: [{ charge_type_id: f.badType, amount: 10_000, description: "" }] }), actor);
    assert.ok(ok.ok);
    arCharges.push(ok.id);
    const post = await transitionArCharge(ok.id, "post", actor);
    assert.ok(!post.ok && /Control Account/.test(post.errors._form), JSON.stringify(post));
  });

  test("posts Dr Piutang / Cr each Jenis' account · Cr PPN, and Penerimaan settles it with PPh", async () => {
    const r = await createArCharge(salesInput(), actor);
    assert.ok(r.ok, JSON.stringify(r));
    arCharges.push(r.id);
    assert.match(r.chargeNo, /^TLJ\//);
    assert.deepEqual(await transitionArCharge(r.id, "post", actor), { ok: true });

    const c = await prisma.finArCharge.findUniqueOrThrow({ where: { id: r.id } });
    const lines = await prisma.accJournalLine.findMany({ where: { journal_id: c.journal_id! } });
    const at = (acc: number) => lines.find((l) => l.account_id === acc)!;
    assert.equal(at(f.arAcc).debit_amount.toNumber(), 166_500);
    assert.equal(at(f.arAcc).partner_id, f.customer);
    assert.equal(at(f.rev1).kredit_amount.toNumber(), 100_000);
    assert.equal(at(f.rev2).kredit_amount.toNumber(), 50_000);
    assert.equal(at(f.outVat).kredit_amount.toNumber(), 16_500);
    const item = await prisma.finArItem.findUniqueOrThrow({ where: { id: c.ar_item_id! } });
    assert.deepEqual([item.item_type, item.current_balance.toNumber(), item.scope_doc_id], ["Invoice", 166_500, null]);

    const rc = await createCashReceipt(
      { purpose: "customer_receipt", tx_date: today, partner_id: f.customer, cash_bank_id: f.bank, bank_ref: "", note: "", bank_charge: 0, lines: [{ doc_type: "fin_ar_charge", doc_id: r.id, settled: 166_500 }] },
      actor
    );
    assert.ok(rc.ok, JSON.stringify(rc));
    txs.push(rc.id);
    assert.deepEqual(await transitionCashReceipt(rc.id, "post", actor), { ok: true });
    const tx = await prisma.finCashBankTx.findUniqueOrThrow({ where: { id: rc.id }, include: { journal: { include: { lines: true } } } });
    const by = (acc: number) => tx.journal!.lines.find((l) => l.account_id === acc)!;
    assert.equal(by(f.bankAcc).debit_amount.toNumber(), 163_500, "cash after PPh 2 % of the DPP");
    assert.equal(by(f.pphPrepaid).debit_amount.toNumber(), 3_000);
    assert.equal(by(f.arAcc).kredit_amount.toNumber(), 166_500);
    const after = await prisma.finArItem.findUniqueOrThrow({ where: { id: c.ar_item_id! } });
    assert.deepEqual([after.current_balance.toNumber(), after.paid_amount.toNumber()], [0, 166_500]);
  });
});

describe("Tagihan Lain-lain Pembelian", () => {
  test("refuses PPN for a supplier that is not a PKP", async () => {
    const r = await createApCharge(purchaseInput({ is_taxable: true }), actor);
    assert.ok(!r.ok && r.errors.is_taxable, JSON.stringify(r));
  });

  test("books the company's PPh doubled without an NPWP, guards the supplier's number, and is paid in cash", async () => {
    const r = await createApCharge(purchaseInput(), actor);
    assert.ok(r.ok, JSON.stringify(r));
    apCharges.push(r.id);
    assert.match(r.chargeNo, /^TLB-NP\//);
    const dup = await createApCharge(purchaseInput({ supplier_invoice_no: `inv-${stamp}` }), actor);
    assert.ok(!dup.ok && /Sudah dicatat/.test(dup.errors.supplier_invoice_no), JSON.stringify(dup));

    assert.deepEqual(await transitionApCharge(r.id, "post", actor), { ok: true });
    const c = await prisma.finApCharge.findUniqueOrThrow({ where: { id: r.id } });
    assert.deepEqual([c.withholding_rate?.toNumber(), c.pph_amount.toNumber(), c.payable_amount.toNumber()], [4, 4_000, 96_000]);
    const lines = await prisma.accJournalLine.findMany({ where: { journal_id: c.journal_id! } });
    const at = (acc: number) => lines.find((l) => l.account_id === acc)!;
    assert.equal(at(f.exp).debit_amount.toNumber(), 100_000);
    assert.equal(at(f.apAcc).kredit_amount.toNumber(), 96_000);
    assert.equal(at(f.apAcc).partner_id, f.supplier);
    assert.equal(at(f.pphPayable).kredit_amount.toNumber(), 4_000);

    const p = await createCashPayment(
      { purpose: "supplier_payment", tx_date: today, partner_id: f.supplier, cash_bank_id: f.bank, bank_ref: "", note: "", bank_charge: 0, lines: [{ doc_type: "fin_ap_charge", doc_id: r.id, settled: 96_000 }] },
      actor
    );
    assert.ok(p.ok, JSON.stringify(p));
    txs.push(p.id);
    assert.deepEqual(await transitionCashPayment(p.id, "post", actor), { ok: true });
    const tx = await prisma.finCashBankTx.findUniqueOrThrow({ where: { id: p.id }, include: { journal: { include: { lines: true } } } });
    assert.equal(tx.journal!.lines.find((l) => l.account_id === f.apAcc)!.debit_amount.toNumber(), 96_000);
    assert.equal(tx.journal!.lines.find((l) => l.account_id === f.bankAcc)!.kredit_amount.toNumber(), 96_000);
    const item = await prisma.finApItem.findUniqueOrThrow({ where: { id: c.ap_item_id! } });
    assert.deepEqual([item.current_balance.toNumber(), item.paid_amount.toNumber()], [0, 96_000]);
  });
});
