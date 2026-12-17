import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { openCashBankBook } from "../src/lib/erp/cash-bank";
import { checkHppGroup } from "../src/lib/erp/makloon-master";
import { createMakloonReceipt, transitionMakloonReceipt, type MakloonReceiptLineInput } from "../src/lib/erp/makloon-receipt";
import { createMakloonIssue, makloonIssuePreview, transitionMakloonIssue, type MakloonIssueRowInput } from "../src/lib/erp/makloon-issue";
import { createMakloonCostPayment, transitionMakloonCostPayment } from "../src/lib/erp/makloon-cost-payment";
import { CASH_BANK_SUBCATEGORY } from "../src/lib/erp/records";
import { FIXTURE_PREFIX, cleanupFiscalYear, cleanupFixtures, cleanupStock, disconnect, makeAccount, openFiscalYear, prisma, stockIn, systemUserId } from "./helpers";

/**
 * The Makloon documents (Makloon-Plan.md steps 2–4). Penerimaan Barang Jadi
 * brings finished goods in at 0 with no journal; Pemakaian Bahan takes material
 * out at the moving average into a Kelompok HPP's WIP; Pengeluaran Biaya pays
 * costs straight from a rupiah Kas & Bank, with no Partner.
 */

const today = new Date().toISOString().slice(0, 10);
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
const f = {} as Record<string, number>;
const docs = { receipt: [] as number[], issue: [] as number[], pay: [] as number[] };
const SETTINGS = ["inventory_account", "bank_charge_account"] as const;
const saved: Record<string, string | null> = {};

async function makeBank(currencyId: number, opening: number) {
  const k = key(`B${currencyId}${opening}`);
  const row = await prisma.mCashBank.create({
    data: { cash_bank_code: `test.${k}`, cash_bank_label: k, cash_bank_name: `Bank ${k}`, cash_bank_type: "Bank", currency_id: currencyId, account_id: await makeAccount({ subcategoryLabel: CASH_BANK_SUBCATEGORY }), created_by: f.actor },
  });
  await openCashBankBook(prisma, { cashBankId: row.id, openingBalance: opening, rate: 1, date: today, actorId: f.actor });
  return row.id;
}

const pool = async (item: number) => {
  const p = await prisma.logStockValuationBalance.findUnique({ where: { item_id: item } });
  return [p?.qty_balance.toNumber() ?? 0, p?.value_balance.toNumber() ?? 0];
};
const journalOf = (id: number | null) => (id ? prisma.accJournal.findUniqueOrThrow({ where: { id }, include: { lines: true } }) : null);

before(async () => {
  await openFiscalYear();
  f.actor = await systemUserId();
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: f.actor } })).id;
  f.kg = (await prisma.refUom.create({ data: { uom_code: `test.${key("KG")}`, uom_label: key("KG"), uom_name: "Kg", created_by: f.actor } })).id;
  f.wip = await makeAccount({ subcategoryLabel: "1.1.5" });
  f.hpp = await makeAccount({ subcategoryLabel: "5.1.1" });
  f.inv = await makeAccount({ subcategoryLabel: "1.1.5" });
  f.fee = await makeAccount({ subcategoryLabel: "5.1.9" });
  f.expense = await makeAccount({ subcategoryLabel: "5.1.1" });
  for (const s of SETTINGS) saved[s] = (await prisma.sysSetting.findUnique({ where: { setting_key: s } }))?.setting_value ?? null;
  const put = (k: string, v: number) => prisma.sysSetting.upsert({ where: { setting_key: k }, update: { setting_value: String(v) }, create: { setting_key: k, setting_value: String(v), updated_by: f.actor } });
  await put("inventory_account", f.inv);
  await put("bank_charge_account", f.fee);
  f.group = (
    await prisma.mklHppGroup.create({ data: { hpp_group_code: `test.${key("G")}`, hpp_group_label: key("G"), hpp_group_name: "Makloon", uom_id: f.pcs, wip_account_id: f.wip, hpp_account_id: f.hpp, created_by: f.actor } })
  ).id;
  const cat = async (label: string) => (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: label } })).id;
  const item = async (l: string, category: string, uom: number, makloon: boolean) =>
    (
      await prisma.mItem.create({
        data: { item_code: `test.${key(l)}`, item_label: key(l), item_name: l, item_type: "Barang", category_id: await cat(category), base_uom_id: uom, track_stock: true, is_makloon_fg: makloon, mkl_hpp_group_id: makloon ? f.group : null, created_by: f.actor },
      })
    ).id;
  f.fg = await item("FG", "BRG-JADI", f.pcs, true);
  f.material = await item("BAHAN", "BHN-BAKU", f.kg, false);
  f.wh = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("W")}`, warehouse_label: key("W"), warehouse_name: "Gudang Makloon", created_by: f.actor } })).id;
  f.lot = await stockIn(f.material, f.wh, key("BHN1"), 100, 1_000_000);
  f.available = (await prisma.sysStockStatus.findUniqueOrThrow({ where: { status_label: "TERSEDIA" } })).id;
  f.idr = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
  f.usd = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "USD" } })).id;
  f.bank = await makeBank(f.idr, 10_000_000);
  f.poor = await makeBank(f.idr, 1_000);
  f.usdBank = await makeBank(f.usd, 0);
  f.costType = (
    await prisma.mklCostType.create({ data: { cost_type_code: `test.${key("CT")}`, cost_type_label: key("CT"), cost_type_name: "Gaji Produksi", expense_account_id: f.expense, created_by: f.actor } })
  ).id;
});

after(async () => {
  for (const [table, ids] of [["mkl_receipt", docs.receipt], ["mkl_issue", docs.issue], ["mkl_cost_payment", docs.pay]] as const) await prisma.auditLog.deleteMany({ where: { entity_key: table, row_id: { in: ids } } });
  await prisma.mklReceipt.deleteMany({ where: { id: { in: docs.receipt } } });
  await prisma.mklIssue.deleteMany({ where: { id: { in: docs.issue } } });
  await prisma.mklCostPayment.deleteMany({ where: { id: { in: docs.pay } } });
  const banks = [f.bank, f.poor, f.usdBank];
  await prisma.cashBankLedger.deleteMany({ where: { cash_bank_id: { in: banks } } });
  await prisma.cashBankPeriod.deleteMany({ where: { cash_bank_id: { in: banks } } });
  await prisma.cashBankBalance.deleteMany({ where: { cash_bank_id: { in: banks } } });
  await prisma.mCashBank.deleteMany({ where: { id: { in: banks } } });
  await prisma.mklCostType.deleteMany({ where: { id: f.costType } });
  await cleanupStock([f.fg, f.material]);
  await prisma.mItem.deleteMany({ where: { id: { in: [f.fg, f.material] } } });
  await prisma.mklHppGroup.deleteMany({ where: { id: f.group } });
  await prisma.refWarehouse.deleteMany({ where: { id: f.wh } });
  await prisma.refUom.deleteMany({ where: { id: { in: [f.pcs, f.kg] } } });
  for (const s of SETTINGS) {
    if (saved[s] === null) await prisma.sysSetting.deleteMany({ where: { setting_key: s } });
    else await prisma.sysSetting.update({ where: { setting_key: s }, data: { setting_value: saved[s] } });
  }
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("Penerimaan Barang Jadi (step 2)", () => {
  const line = (over: Partial<MakloonReceiptLineInput> = {}): MakloonReceiptLineInput => ({ item_id: f.fg, base_qty: 10, tracking_no: "", expiry_date: "", location_id: null, stock_status_id: f.available, ...over });
  const make = async (lines: MakloonReceiptLineInput[]) => {
    const r = await createMakloonReceipt({ receipt_date: today, warehouse_id: f.wh, note: "" }, lines, f.actor);
    if (r.ok) docs.receipt.push(r.id);
    return r;
  };

  test("only a Barang Jadi Makloon, a new No. Stok and four decimals are taken", async () => {
    const plain = await make([line({ item_id: f.material })]);
    assert.ok(!plain.ok && /Barang Jadi Makloon/.test(plain.errors["lines.0.item_id"]));
    const taken = await make([line({ tracking_no: key("BHN1") })]);
    assert.ok(!taken.ok && /sudah ada/.test(taken.errors["lines.0.tracking_no"]));
    const fine = await make([line({ base_qty: "1,23456" })]);
    assert.ok(!fine.ok && /4 angka desimal/.test(fine.errors["lines.0.base_qty"]));
  });

  test("Terima brings the goods in at 0 with no journal, numbering an empty No. Stok", async () => {
    const r = await make([line({ tracking_no: key("fg1") }), line({ base_qty: "5,5" })]);
    assert.ok(r.ok, JSON.stringify(r));
    const done = await transitionMakloonReceipt(r.id, "step", f.actor);
    assert.ok(done.ok, JSON.stringify(done));
    const doc = await prisma.mklReceipt.findUniqueOrThrow({ where: { id: r.id }, include: { lines: { orderBy: { line_no: "asc" }, include: { tracking: true } } } });
    assert.equal(doc.status, "Received");
    assert.deepEqual(
      doc.lines.map((l) => l.tracking?.tracking_no),
      [key("FG1"), `${doc.receipt_no}-2`]
    );
    assert.deepEqual(await pool(f.fg), [15.5, 0]);
    const type = await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: "mkl_receipt" } });
    assert.equal(await prisma.accJournal.count({ where: { source_doc_type_id: type.id, source_doc_id: r.id } }), 0);
    // Received once, the step is not taken again.
    assert.equal((await transitionMakloonReceipt(r.id, "step", f.actor)).ok, false);
  });

  test("its Kelompok HPP keeps its unit once goods of it were received", async () => {
    const errors = await checkHppGroup({ uom_id: f.kg, wip_account_id: f.wip, hpp_account_id: f.hpp }, f.group);
    assert.match(errors.uom_id ?? "", /sudah punya Penerimaan Barang Jadi/);
  });

  test("Batalkan needs a reason and is final", async () => {
    const r = await make([line()]);
    assert.ok(r.ok);
    assert.equal((await transitionMakloonReceipt(r.id, "cancel", f.actor, " ")).ok, false);
    assert.ok((await transitionMakloonReceipt(r.id, "cancel", f.actor, "salah input")).ok);
    assert.equal((await prisma.mklReceipt.findUniqueOrThrow({ where: { id: r.id } })).status, "Cancelled");
  });
});

describe("Pemakaian Bahan (step 3)", () => {
  const row = (over: Partial<MakloonIssueRowInput> = {}): MakloonIssueRowInput => ({ item_id: f.material, tracking_no: key("BHN1"), location_id: null, stock_status_id: f.available, book_qty: 100, base_qty: 30, ...over });
  const make = async (rows: MakloonIssueRowInput[]) => {
    const r = await createMakloonIssue({ issue_date: today, warehouse_id: f.wh, hpp_group_id: f.group, note: "" }, rows, f.actor);
    if (r.ok) docs.issue.push(r.id);
    return r;
  };

  test("a Barang Jadi Makloon is no material, and no more than the stock is taken", async () => {
    const lot = await prisma.mklReceiptLine.findFirstOrThrow({ where: { receipt_id: docs.receipt[0], line_no: 1 }, include: { tracking: true } });
    const fg = await make([row({ item_id: f.fg, tracking_no: lot.tracking!.tracking_no })]);
    assert.ok(!fg.ok && /tidak dapat menjadi bahan/.test(fg.errors["lines.0.item_id"]));
    const over = await make([row({ base_qty: 101 })]);
    assert.ok(!over.ok && /Melebihi stok/.test(over.errors["lines.0.base_qty"]));
  });

  test("Posting takes the material at the average into the group's WIP", async () => {
    const r = await make([row()]);
    assert.ok(r.ok, JSON.stringify(r));
    const preview = await makloonIssuePreview(r.id, f.actor);
    assert.ok(preview.ok && preview.lines.length === 2, JSON.stringify(preview));
    assert.deepEqual(await pool(f.material), [100, 1_000_000], "the dry run writes nothing");
    const done = await transitionMakloonIssue(r.id, "step", f.actor);
    assert.ok(done.ok, JSON.stringify(done));
    assert.deepEqual(await pool(f.material), [70, 700_000]);
    const doc = await prisma.mklIssue.findUniqueOrThrow({ where: { id: r.id }, include: { lines: { include: { trackings: true } } } });
    assert.equal(doc.status, "Posted");
    assert.equal(doc.base_cost_amount.toNumber(), 300_000);
    assert.equal(doc.lines[0].trackings[0].base_cost_amount.toNumber(), 300_000);
    const journal = await journalOf(doc.journal_id);
    const wip = journal!.lines.find((l) => l.account_id === f.wip)!;
    assert.equal(wip.debit_amount.toNumber(), 300_000);
    assert.equal(journal!.lines.reduce((s, l) => s + l.kredit_amount.toNumber(), 0), 300_000);
  });
});

describe("Pengeluaran Biaya (step 4)", () => {
  const make = async (cashBank: number, fee = 0) => {
    const r = await createMakloonCostPayment(
      { payment_date: today, cash_bank_id: cashBank, payee_name: "Bengkel Jaya", reference_no: "TRF-1", note: "", fee_amount: fee },
      [
        { cost_type_id: f.costType, description: "gaji minggu 1", amount: 2_000_000 },
        { cost_type_id: f.costType, description: "", amount: 500_000 },
      ],
      f.actor
    );
    if (r.ok) docs.pay.push(r.id);
    return r;
  };

  test("only a rupiah Kas & Bank and whole rupiah are taken", async () => {
    const usd = await make(f.usdBank);
    assert.ok(!usd.ok && /rupiah/.test(usd.errors.cash_bank_id));
    const cents = await createMakloonCostPayment({ payment_date: today, cash_bank_id: f.bank, payee_name: "", reference_no: "", note: "", fee_amount: "" }, [{ cost_type_id: f.costType, description: "", amount: "10,5" }], f.actor);
    assert.ok(!cents.ok && /rupiah utuh/.test(cents.errors["lines.0.amount"]));
  });

  test("Posting takes costs and the charge out of the bank and books each to its account", async () => {
    const r = await make(f.bank, 6_500);
    assert.ok(r.ok, JSON.stringify(r));
    const done = await transitionMakloonCostPayment(r.id, "step", f.actor);
    assert.ok(done.ok, JSON.stringify(done));
    const balance = await prisma.cashBankBalance.findUniqueOrThrow({ where: { cash_bank_id: f.bank } });
    assert.equal(balance.balance.toNumber(), 10_000_000 - 2_506_500);
    const doc = await prisma.mklCostPayment.findUniqueOrThrow({ where: { id: r.id }, include: { lines: true } });
    assert.equal(doc.total_amount.toNumber(), 2_500_000);
    assert.ok(doc.lines.every((l) => l.expense_account_id === f.expense));
    const journal = await journalOf(doc.journal_id);
    const debit = (account: number) => journal!.lines.filter((l) => l.account_id === account).reduce((s, l) => s + l.debit_amount.toNumber(), 0);
    assert.equal(debit(f.expense), 2_500_000);
    assert.equal(debit(f.fee), 6_500);
    assert.equal(journal!.lines.reduce((s, l) => s + l.kredit_amount.toNumber(), 0), 2_506_500);
    assert.ok(journal!.lines.every((l) => l.partner_id === null), "no Partner (M14)");
  });

  test("a bank that does not hold enough refuses Posting and writes nothing", async () => {
    const r = await make(f.poor);
    assert.ok(r.ok);
    const done = await transitionMakloonCostPayment(r.id, "step", f.actor);
    assert.ok(!done.ok && /tidak mencukupi/.test(done.errors._form), JSON.stringify(done));
    assert.equal((await prisma.mklCostPayment.findUniqueOrThrow({ where: { id: r.id } })).status, "Draft");
  });
});
