import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { BASE_CURRENCY_LABEL } from "./currency";
import { nextDocumentNumber, taxSeriesPrefix } from "./document-number";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { checkAccountIsLeaf } from "./records";
import { arPaidByDocument, createArItem } from "./ar-item";
import { withholdingsOf, type PpnRates, type PriceMode } from "./sales-tax";
import { PPN_SETTINGS_MISSING, postingAccounts, ppnRates } from "./system-settings";
import { formatAddress } from "./partner-shape";
import { chargeAccountError } from "./charge-type";
import { CHARGE_TRANSITIONS, computeCharge, type ChargeFigures } from "./charge-shape";
import { invoiceIsEditable, invoiceTransitionAllowed, type InvoiceAction, type InvoiceStatus } from "./ar-invoice-workflow";

/**
 * Tagihan Lain-lain Penjualan (Tagihan-Lain-lain-Plan.md): `fin_ar_charge` and
 * `fin_ar_charge_line`, named by nothing else. A bill to a customer apart from
 * the goods flow — ongkir, handling, biaya dokumen — that names no order and no
 * invoice. PPN and one Jenis PPh sit on the header (as Perizinan); each line is
 * a Jenis Tagihan, its amount and a note, and posts to the Jenis' account.
 * Rupiah only for now. Its AR item is an ordinary Invoice item without scope,
 * so it takes no Uang Muka and the Penerimaan settles it like any Invoice.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type ChargeLineInput = { charge_type_id: number | null; amount: number | string; description: string };

export type ArChargeInput = {
  customer_id: number | null;
  charge_date: string;
  payment_term_id: number | null;
  address_id: number | null;
  cash_bank_id: number | null;
  is_taxable: boolean;
  price_mode: PriceMode;
  withholding_tax_id: number | null;
  note: string;
  lines: ChargeLineInput[];
};

export type ChargeResult = { ok: true; id: number; chargeNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const dmy = (iso: string) => iso.split("-").reverse().join("/");

function addDays(iso: string, days: number): string {
  const d = asDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDay(d);
}

async function docTypeId(db: Db, table: string): Promise<number> {
  const row = await db.sysDocType.findFirst({ where: { doc_table: table }, select: { id: true } });
  if (!row) throw new Error(`Jenis dokumen ${table} belum terdaftar. Jalankan db:seed.`);
  return row.id;
}

// ---------------------------------------------------------------- options

export type ChargeTypeOption = { id: number; label: string; name: string; active: boolean; defaultDescription: string | null };

export type ArChargeOptions = {
  customers: { id: number; label: string; name: string; active: boolean; termId: number | null; priceMode: PriceMode | null; addresses: { id: number; text: string; isBilling: boolean }[] }[];
  terms: { id: number; label: string; name: string; active: boolean; days: number }[];
  banks: { id: number; label: string; name: string; active: boolean }[];
  taxes: { id: number; label: string; name: string; active: boolean; rate: number }[];
  types: ChargeTypeOption[];
  rates: PpnRates | null;
};

export async function chargeTypeOptions(usage: "Sales" | "Purchase", db: Db = prisma): Promise<ChargeTypeOption[]> {
  const rows = await db.refChargeType.findMany({ where: { usage }, orderBy: { charge_label: "asc" } });
  return rows.map((t) => ({ id: t.id, label: t.charge_label, name: t.charge_name, active: t.status === "Active", defaultDescription: t.default_description }));
}

export async function termOptions(db: Db = prisma) {
  const rows = await db.refPaymentTerm.findMany({ orderBy: { due_days: "asc" } });
  return rows.map((t) => ({ id: t.id, label: t.term_label, name: t.term_name, active: t.status === "Active", days: t.due_days }));
}

export async function withholdingOptions(usage: "Sales" | "Purchase", db: Db = prisma) {
  const rows = await db.refWithholdingTax.findMany({ where: { usage }, orderBy: { wht_label: "asc" } });
  return rows.map((t) => ({ id: t.id, label: t.wht_label, name: t.wht_name, active: t.status === "Active", rate: t.rate.toNumber() }));
}

async function customerAddresses(db: Db, partnerIds: number[]) {
  const rows = await db.mPartnerAddress.findMany({
    where: { partner_id: { in: partnerIds } },
    orderBy: [{ sort_order: "asc" }, { id: "asc" }],
    include: { village: { include: { district: { include: { city: { include: { province: true } } } } } } },
  });
  return rows.map((a) => {
    const d = a.village.district;
    return {
      partnerId: a.partner_id,
      id: a.id,
      isBilling: a.is_billing,
      text: formatAddress({ provinceName: d.city.province.name, cityName: d.city.name, districtName: d.name, villageName: a.village.name, street: a.street, postalCode: a.village.postal_code ?? "" }),
    };
  });
}

export async function arChargeOptions(): Promise<ArChargeOptions> {
  const [customers, terms, banks, taxes, types, rates] = await Promise.all([
    prisma.mPartner.findMany({ where: { category: { category_label: "Customer" } }, orderBy: { partner_label: "asc" } }),
    termOptions(),
    prisma.mCashBank.findMany({ where: { cash_bank_type: "Bank", currency: { currency_label: BASE_CURRENCY_LABEL } }, orderBy: { cash_bank_label: "asc" } }),
    withholdingOptions("Sales"),
    chargeTypeOptions("Sales"),
    ppnRates(),
  ]);
  const addresses = await customerAddresses(prisma, customers.map((c) => c.id));
  return {
    customers: customers.map((c) => ({
      id: c.id,
      label: c.partner_label,
      name: c.partner_name,
      active: c.status === "Active",
      termId: c.default_term_id,
      priceMode: c.default_price_mode,
      addresses: addresses.filter((a) => a.partnerId === c.id).map(({ id, text, isBilling }) => ({ id, text, isBilling })),
    })),
    terms,
    banks: banks.map((b) => ({ id: b.id, label: b.cash_bank_label, name: b.cash_bank_name, active: b.status === "Active" })),
    taxes,
    types,
    rates,
  };
}

// ------------------------------------------------------------- validation

export type CheckedChargeLine = { line_no: number; charge_type_id: number; amount: number; dpp_amount: number; description: string | null; accountId: number; typeLabel: string };

/** The lines: a Jenis of the side, active, and a whole-rupiah amount above 0. Shared with the purchase side. */
export async function checkChargeLines(
  db: Db,
  raw: ChargeLineInput[],
  usage: "Sales" | "Purchase",
  errors: Record<string, string>
): Promise<{ charge_type_id: number; amount: number; description: string | null; accountId: number; typeLabel: string }[]> {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) errors._lines = "Tambahkan minimal satu baris tagihan.";
  const ids = [...new Set(list.map((l) => Number(l.charge_type_id)).filter(Boolean))];
  const types = new Map((await db.refChargeType.findMany({ where: { id: { in: ids } } })).map((t) => [t.id, t]));
  const out: { charge_type_id: number; amount: number; description: string | null; accountId: number; typeLabel: string }[] = [];
  for (const [i, l] of list.entries()) {
    const t = types.get(Number(l.charge_type_id));
    const amount = Number(String(l.amount ?? "").replace(",", "."));
    if (!t) errors[`lines.${i}.charge_type_id`] = "Pilih Jenis Tagihan.";
    else if (t.usage !== usage) errors[`lines.${i}.charge_type_id`] = `${t.charge_label} bukan Jenis Tagihan ${usage === "Sales" ? "Penjualan" : "Pembelian"}.`;
    else if (t.status !== "Active") errors[`lines.${i}.charge_type_id`] = `${t.charge_label} sudah nonaktif.`;
    if (!Number.isFinite(amount) || !(amount > 0)) errors[`lines.${i}.amount`] = "Isi nominal lebih dari 0.";
    else if (amount !== Math.round(amount)) errors[`lines.${i}.amount`] = "Nominal dalam rupiah penuh.";
    if (t && !errors[`lines.${i}.charge_type_id`] && !errors[`lines.${i}.amount`]) {
      out.push({ charge_type_id: t.id, amount, description: String(l.description ?? "").trim() || null, accountId: t.account_id, typeLabel: t.charge_label });
    }
  }
  if (Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines ??= "Ada baris yang perlu diperbaiki.";
  return out;
}

/** PPN and the Jenis PPh, as Perizinan (header). Shared with the purchase side. */
export async function checkChargeTax(
  db: Db,
  input: { is_taxable: boolean; price_mode: PriceMode; withholding_tax_id: number | null },
  usage: "Sales" | "Purchase",
  errors: Record<string, string>
): Promise<{ taxable: boolean; mode: PriceMode; rates: PpnRates | null; withholdingTaxId: number | null; withholdingRate: number | null }> {
  const taxable = input.is_taxable === true;
  const mode: PriceMode = taxable && input.price_mode === "Include" ? "Include" : "Exclude";
  const rates = taxable ? await ppnRates() : null;
  if (taxable && !rates) errors.is_taxable = PPN_SETTINGS_MISSING;
  const whtId = Number(input.withholding_tax_id) || null;
  let withholdingRate: number | null = null;
  if (whtId) {
    const w = await db.refWithholdingTax.findUnique({ where: { id: whtId } });
    if (!w || w.usage !== usage) errors.withholding_tax_id = "Pilih Jenis PPh yang sesuai.";
    else if (w.status !== "Active") errors.withholding_tax_id = `${w.wht_label} sudah nonaktif.`;
    else withholdingRate = w.rate.toNumber();
  }
  return { taxable, mode, rates, withholdingTaxId: whtId, withholdingRate };
}

export type CheckedArCharge = {
  figures: ChargeFigures;
  customerName: string;
  lines: CheckedChargeLine[];
  data: {
    customer_id: number;
    address_id: number;
    cash_bank_id: number;
    payment_term_id: number;
    charge_date: Date;
    due_date: Date;
    price_mode: PriceMode;
    is_taxable: boolean;
    ppn_rate: number | null;
    ppn_dpp_other_numerator: number | null;
    ppn_dpp_other_denominator: number | null;
    withholding_tax_id: number | null;
    withholding_rate: number | null;
    amount: number;
    dpp_amount: number;
    dpp_other_amount: number;
    ppn_amount: number;
    total_amount: number;
    note: string | null;
  };
};

export async function checkArCharge(db: Db, input: ArChargeInput): Promise<{ ok: true; c: CheckedArCharge } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const customerId = Number(input.customer_id) || null;
  const customer = customerId ? await db.mPartner.findUnique({ where: { id: customerId }, include: { category: true } }) : null;
  if (!customerId) errors.customer_id = "Pilih Customer.";
  else if (!customer || customer.category.category_label !== "Customer") errors.customer_id = "Customer tidak ditemukan.";
  else if (customer.status !== "Active") errors.customer_id = "Customer sudah nonaktif.";

  const date = String(input.charge_date ?? "").trim();
  if (!DAY.test(date)) errors.charge_date = "Tanggal tagihan wajib diisi.";

  const termId = Number(input.payment_term_id) || null;
  const term = termId ? await db.refPaymentTerm.findUnique({ where: { id: termId } }) : null;
  if (!termId) errors.payment_term_id = "Pilih Termin Pembayaran.";
  else if (!term) errors.payment_term_id = "Termin tidak ditemukan.";
  else if (term.status !== "Active") errors.payment_term_id = "Termin sudah nonaktif.";

  const addressId = Number(input.address_id) || null;
  if (!addressId) errors.address_id = "Pilih alamat penagihan.";
  else if (customerId) {
    const a = await db.mPartnerAddress.findUnique({ where: { id: addressId }, select: { partner_id: true } });
    if (!a || a.partner_id !== customerId) errors.address_id = "Alamat bukan milik customer ini.";
  }

  const bankId = Number(input.cash_bank_id) || null;
  if (!bankId) errors.cash_bank_id = "Pilih rekening pembayaran.";
  else {
    const b = await db.mCashBank.findUnique({ where: { id: bankId }, include: { currency: true } });
    if (!b) errors.cash_bank_id = "Rekening tidak ditemukan.";
    else if (b.cash_bank_type !== "Bank") errors.cash_bank_id = "Pilih rekening bank, bukan kas.";
    else if (b.currency.currency_label !== BASE_CURRENCY_LABEL) errors.cash_bank_id = "Rekening harus dalam Rupiah.";
    else if (b.status !== "Active") errors.cash_bank_id = "Rekening tersebut sudah nonaktif.";
  }

  const tax = await checkChargeTax(db, input, "Sales", errors);
  const lines = await checkChargeLines(db, input.lines, "Sales", errors);
  if (Object.keys(errors).length || !customer || !term) return { ok: false, errors };

  const figures = computeCharge({ amounts: lines.map((l) => l.amount), mode: tax.mode, taxable: tax.taxable, rates: tax.rates, withholdingRate: tax.withholdingRate });
  return {
    ok: true,
    c: {
      figures,
      customerName: customer.partner_name,
      lines: lines.map((l, i) => ({ ...l, line_no: i + 1, dpp_amount: figures.lineDpp[i] })),
      data: {
        customer_id: customer.id,
        address_id: addressId!,
        cash_bank_id: bankId!,
        payment_term_id: term.id,
        charge_date: asDate(date),
        due_date: asDate(addDays(date, term.due_days)),
        price_mode: tax.mode,
        is_taxable: tax.taxable,
        ppn_rate: tax.rates?.rate ?? null,
        ppn_dpp_other_numerator: tax.rates?.otherNum ?? null,
        ppn_dpp_other_denominator: tax.rates?.otherDen ?? null,
        withholding_tax_id: tax.withholdingTaxId,
        withholding_rate: tax.withholdingRate,
        amount: figures.amount,
        dpp_amount: figures.dpp,
        dpp_other_amount: figures.dppOther,
        ppn_amount: figures.ppn,
        total_amount: figures.total,
        note: String(input.note ?? "").trim() || null,
      },
    },
  };
}

// ------------------------------------------------------------------ writes

class Refused extends Error {
  constructor(readonly errors: Record<string, string>) {
    super("refused");
  }
}

async function refusable<T>(run: () => Promise<T>): Promise<T | { ok: false; errors: Record<string, string> }> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof Refused) return { ok: false, errors: e.errors };
    if (e instanceof PeriodShut) return { ok: false, errors: { _form: e.message } };
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "fin_ar_charge", row_id: id, action, event, by } });
}

async function writeLines(tx: Prisma.TransactionClient, id: number, lines: CheckedChargeLine[]) {
  await tx.finArChargeLine.deleteMany({ where: { charge_id: id } });
  await tx.finArChargeLine.createMany({
    data: lines.map((l) => ({ charge_id: id, line_no: l.line_no, charge_type_id: l.charge_type_id, amount: l.amount, dpp_amount: l.dpp_amount, description: l.description })),
  });
}

export async function createArCharge(input: ArChargeInput, actorId: number): Promise<ChargeResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const r = await checkArCharge(tx, input);
      if (!r.ok) throw new Refused(r.errors);
      const chargeNo = await nextDocumentNumber(taxSeriesPrefix("TLJ", r.c.data.is_taxable), r.c.data.charge_date, async (series) => {
        const row = await tx.finArCharge.findFirst({ where: { charge_no: { startsWith: series } }, orderBy: { id: "desc" }, select: { charge_no: true } });
        return row?.charge_no ?? null;
      });
      const row = await tx.finArCharge.create({ data: { ...r.c.data, charge_no: chargeNo, created_by: actorId } });
      await writeLines(tx, row.id, r.c.lines);
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, chargeNo: made.charge_no };
  });
}

export async function updateArCharge(id: number, input: ArChargeInput, actorId: number): Promise<ChargeResult> {
  const current = await prisma.finArCharge.findUnique({ where: { id }, select: { status: true, charge_no: true } });
  if (!current) return { ok: false, errors: { _form: "Tagihan tidak ditemukan." } };
  if (!invoiceIsEditable(current.status as InvoiceStatus)) return { ok: false, errors: { _form: "Hanya tagihan berstatus Draft yang dapat diubah." } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const r = await checkArCharge(tx, input);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.finArCharge.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Tagihan berubah saat diproses. Muat ulang halaman." });
      await writeLines(tx, id, r.c.lines);
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, chargeNo: current.charge_no };
  });
}

type Stored = Prisma.FinArChargeGetPayload<{ include: { lines: true } }>;

function asInput(n: Stored): ArChargeInput {
  return {
    customer_id: n.customer_id,
    charge_date: isoDay(n.charge_date),
    payment_term_id: n.payment_term_id,
    address_id: n.address_id,
    cash_bank_id: n.cash_bank_id,
    is_taxable: n.is_taxable,
    price_mode: n.price_mode,
    withholding_tax_id: n.withholding_tax_id,
    note: n.note ?? "",
    lines: [...n.lines].sort((a, b) => a.line_no - b.line_no).map((l) => ({ charge_type_id: l.charge_type_id, amount: l.amount.toNumber(), description: l.description ?? "" })),
  };
}

// ----------------------------------------------------------------- posting

async function accountProblem(db: Db, id: number): Promise<string | null> {
  const a = await db.accAccount.findUnique({ where: { id }, select: { is_postable: true, is_active: true } });
  if (!a) return "tidak ditemukan";
  if (!a.is_postable) return "bukan account postable";
  if (!a.is_active) return "non-aktif";
  return checkAccountIsLeaf(id);
}

/**
 * Dr Piutang Usaha (the customer, total) / Cr each Jenis Tagihan's account (its
 * lines' DPP, per account) · Cr PPN Keluaran. No PPh: the customer withholds it
 * at the Penerimaan (P302).
 */
async function buildPosting(db: Db, chargeNo: string, c: CheckedArCharge): Promise<{ ok: true; lines: JournalLineInput[] } | { ok: false; message: string }> {
  const f = c.figures;
  const keys = ["receivable_account", ...(f.ppn > 0 ? (["output_vat_account"] as const) : [])] as const;
  const mapped = await postingAccounts([...keys]);
  const problems: string[] = mapped.ok ? [] : [...mapped.missing];
  const ids = (mapped.ok ? mapped.ids : {}) as Record<string, number>;
  for (const [k, accId] of Object.entries(ids)) {
    const p = await accountProblem(db, accId);
    if (p) problems.push(`${k}: ${p}`);
  }
  const byAccount = new Map<number, { dpp: number; labels: string[] }>();
  for (const l of c.lines) {
    const g = byAccount.get(l.accountId) ?? { dpp: 0, labels: [] };
    g.dpp += l.dpp_amount;
    if (!g.labels.includes(l.typeLabel)) g.labels.push(l.typeLabel);
    byAccount.set(l.accountId, g);
  }
  for (const [accId, g] of byAccount) {
    const e = await chargeAccountError(accId, db);
    if (e) problems.push(`Account Jenis Tagihan ${g.labels.join(", ")}: ${e}`);
  }
  if (problems.length) return { ok: false, message: `Lengkapi account dulu: ${problems.join("; ")}.` };
  const currency = await db.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  const line = (accountId: number, debit: number, credit: number, description: string, partnerId: number | null = null): JournalLineInput => ({
    accountId,
    partnerId,
    debit,
    credit,
    description,
    currencyId: currency!.id,
    rate: 1,
  });
  const out: JournalLineInput[] = [line(ids.receivable_account, f.total, 0, `Piutang ${chargeNo} — jatuh tempo ${dmy(isoDay(c.data.due_date))}`, c.data.customer_id)];
  for (const [accId, g] of byAccount) if (g.dpp > 0) out.push(line(accId, 0, g.dpp, `${g.labels.join(", ")} — ${chargeNo}`));
  if (f.ppn > 0) out.push(line(ids.output_vat_account, 0, f.ppn, `PPN Keluaran — ${chargeNo}`));
  return { ok: true, lines: out };
}

export type ChargeTransitionResult = { ok: true; journal?: JournalLineInput[] } | { ok: false; errors: Record<string, string> };

export async function transitionArCharge(id: number, action: InvoiceAction, actorId: number, reason?: string, options: { dryRun?: boolean } = {}): Promise<ChargeTransitionResult> {
  const n = await prisma.finArCharge.findUnique({ where: { id }, include: { lines: true } });
  if (!n) return { ok: false, errors: { _form: "Tagihan tidak ditemukan." } };
  const t = CHARGE_TRANSITIONS.sales[action];
  if (!invoiceTransitionAllowed(action, n.status as InvoiceStatus)) return { ok: false, errors: { _form: `Tagihan berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  const moved = "Tagihan berubah saat diproses. Muat ulang halaman.";
  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      const done = await tx.finArCharge.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", cancel_reason: why, updated_by: actorId } });
      if (done.count !== 1) throw new Error(moved);
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true };
  }

  const period = await checkTransactionDate(isoDay(n.charge_date));
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(n.charge_date));
      const r = await checkArCharge(tx, asInput(n));
      if (!r.ok) {
        const first = Object.entries(r.errors).find(([k]) => !k.startsWith("_"))?.[1] ?? Object.values(r.errors)[0];
        throw new Refused({ _form: `Belum bisa diposting: ${first}` });
      }
      const p = await buildPosting(tx, n.charge_no, r.c);
      if (!p.ok) throw new Refused({ _form: p.message });
      const done = await tx.finArCharge.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: moved });
      await writeLines(tx, id, r.c.lines);
      const typeId = await docTypeId(tx, "fin_ar_charge");
      const journal = await postJournal(tx, {
        description: `${n.charge_no} · Tagihan Lain-lain — ${r.c.customerName}`,
        sourceDocTypeId: typeId,
        sourceDocId: id,
        postingDate: r.c.data.charge_date,
        actorId,
        lines: p.lines,
      });
      const itemId = await createArItem(tx, {
        type: "Invoice",
        partnerId: r.c.data.customer_id,
        currencyId: p.lines[0].currencyId,
        date: isoDay(r.c.data.charge_date),
        dueDate: isoDay(r.c.data.due_date),
        source: { docTypeId: typeId, docId: id, no: n.charge_no },
        createdBy: { docTypeId: typeId, docId: id, no: n.charge_no },
        amount: r.c.figures.total,
        base: r.c.figures.total, // rupiah only for now
        note: `Tagihan ${n.charge_no} diposting`,
        actorId,
      });
      await tx.finArCharge.update({ where: { id }, data: { journal_id: journal.id, ar_item_id: itemId } });
      await audit(tx, id, "UPDATE", "post", actorId);
      if (options.dryRun) throw new PostingDryRun(p.lines);
    });
    return { ok: true as const };
  });
}

export async function arChargePreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  try {
    const r = await transitionArCharge(id, "post", actorId, undefined, { dryRun: true });
    if (!r.ok) return r;
    return { ok: true, lines: await describeJournalLines(r.journal ?? []) };
  } catch (e) {
    if (e instanceof Error) return { ok: false, errors: { _form: e.message } };
    throw e;
  }
}

// ------------------------------------------------------------------- reads

export type ChargeListRow = {
  id: number;
  chargeNo: string;
  chargeDate: string;
  dueDate: string;
  status: InvoiceStatus;
  partnerLabel: string;
  partnerName: string;
  /** The Jenis Tagihan of its lines, for the register. */
  types: string;
  reference: string | null;
  total: number;
  paid: number;
};

export async function listArCharges(): Promise<ChargeListRow[]> {
  const rows = await prisma.finArCharge.findMany({
    orderBy: [{ charge_date: "desc" }, { id: "desc" }],
    include: { customer: true, lines: { include: { charge_type: true }, orderBy: { line_no: "asc" } } },
  });
  const paidOf = await arPaidByDocument(prisma, "fin_ar_charge", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    chargeNo: r.charge_no,
    chargeDate: isoDay(r.charge_date),
    dueDate: isoDay(r.due_date),
    status: r.status as InvoiceStatus,
    partnerLabel: r.customer.partner_label,
    partnerName: r.customer.partner_name,
    types: [...new Set(r.lines.map((l) => l.charge_type.charge_name))].join(", "),
    reference: null,
    total: r.total_amount.toNumber(),
    paid: paidOf.get(r.id) ?? 0,
  }));
}

export type ChargeViewLine = { charge_type_id: number; typeLabel: string; typeName: string; amount: number; dpp: number; description: string };

export type ArChargeView = {
  id: number;
  chargeNo: string;
  status: InvoiceStatus;
  input: ArChargeInput;
  lines: ChargeViewLine[];
  dueDate: string;
  partnerLabel: string;
  partnerName: string;
  termLabel: string;
  addressText: string;
  bankLabel: string;
  bankName: string;
  withholdingLabel: string | null;
  withholdingRate: number | null;
  rates: PpnRates | null;
  cancelReason: string | null;
  journal: { id: number; no: string } | null;
  figures: { amount: number; dpp: number; dppOther: number; ppn: number; total: number; pph: number };
  paid: number;
};

const ratesOf = (n: { is_taxable: boolean; ppn_rate: Prisma.Decimal | null; ppn_dpp_other_numerator: number | null; ppn_dpp_other_denominator: number | null }): PpnRates | null =>
  n.is_taxable && n.ppn_rate && n.ppn_dpp_other_numerator && n.ppn_dpp_other_denominator
    ? { rate: n.ppn_rate.toNumber(), otherNum: n.ppn_dpp_other_numerator, otherDen: n.ppn_dpp_other_denominator }
    : null;

export async function getArCharge(id: number): Promise<ArChargeView | null> {
  const n = await prisma.finArCharge.findUnique({
    where: { id },
    include: { lines: { include: { charge_type: true }, orderBy: { line_no: "asc" } }, customer: true, cash_bank: true, payment_term: true, withholding_tax: true },
  });
  if (!n) return null;
  const [address] = (await customerAddresses(prisma, [n.customer_id])).filter((a) => a.id === n.address_id);
  const dpp = n.dpp_amount.toNumber();
  return {
    id: n.id,
    chargeNo: n.charge_no,
    status: n.status as InvoiceStatus,
    input: asInput(n),
    lines: n.lines.map((l) => ({ charge_type_id: l.charge_type_id, typeLabel: l.charge_type.charge_label, typeName: l.charge_type.charge_name, amount: l.amount.toNumber(), dpp: l.dpp_amount.toNumber(), description: l.description ?? "" })),
    dueDate: isoDay(n.due_date),
    partnerLabel: n.customer.partner_label,
    partnerName: n.customer.partner_name,
    termLabel: n.payment_term.term_label,
    addressText: address?.text ?? "",
    bankLabel: n.cash_bank.cash_bank_label,
    bankName: n.cash_bank.cash_bank_name,
    withholdingLabel: n.withholding_tax?.wht_label ?? null,
    withholdingRate: n.withholding_rate?.toNumber() ?? null,
    rates: ratesOf(n),
    cancelReason: n.cancel_reason,
    journal: n.journal_id ? { id: n.journal_id, no: (await journalNumbersByIds([n.journal_id])).get(n.journal_id) ?? "" } : null,
    figures: {
      amount: n.amount.toNumber(),
      dpp,
      dppOther: n.dpp_other_amount.toNumber(),
      ppn: n.ppn_amount.toNumber(),
      total: n.total_amount.toNumber(),
      pph: n.withholding_rate ? withholdingsOf([{ key: "w", rate: n.withholding_rate.toNumber(), dpp }])[0]?.amount ?? 0 : 0,
    },
    paid: (await arPaidByDocument(prisma, "fin_ar_charge", [n.id])).get(n.id) ?? 0,
  };
}

export async function arChargeNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.finArCharge.findMany({ where: { id: { in: ids } }, select: { id: true, charge_no: true } });
  return new Map(rows.map((r) => [r.id, r.charge_no]));
}

// ------------------------------------------------------- for the receipt

/** Shaped like the Invoice Perizinan's, so the receipt reads it as an Invoice. */
export type SettlementArCharge = {
  id: number;
  chargeNo: string;
  chargeDate: string;
  dueDate: string;
  status: InvoiceStatus;
  customerId: number;
  /** What the bill is for, where an Invoice names its order. */
  types: string;
  total: number;
  dpp: number;
  ppn: number;
  withholdings: { key: string; rate: number; dpp: number; amount: number }[];
  arItemId: number | null;
  paid: number;
};

export async function settlementArCharges(filter: { ids?: number[] }, db: Db = prisma): Promise<SettlementArCharge[]> {
  const rows = await db.finArCharge.findMany({
    where: filter.ids ? { id: { in: filter.ids } } : {},
    orderBy: [{ due_date: "asc" }, { id: "asc" }],
    include: { lines: { include: { charge_type: { select: { charge_name: true } } } } },
  });
  const paidOf = await arPaidByDocument(db, "fin_ar_charge", rows.map((r) => r.id));
  return rows.map((r) => {
    const dpp = r.dpp_amount.toNumber();
    return {
      id: r.id,
      chargeNo: r.charge_no,
      chargeDate: isoDay(r.charge_date),
      dueDate: isoDay(r.due_date),
      status: r.status as InvoiceStatus,
      customerId: r.customer_id,
      types: [...new Set(r.lines.map((l) => l.charge_type.charge_name))].join(", "),
      total: r.total_amount.toNumber(),
      dpp,
      ppn: r.ppn_amount.toNumber(),
      withholdings: withholdingsOf([{ key: r.withholding_tax_id ? String(r.withholding_tax_id) : null, rate: r.withholding_rate?.toNumber() ?? null, dpp }]),
      arItemId: r.ar_item_id,
      paid: paidOf.get(r.id) ?? 0,
    };
  });
}

export async function unpaidArChargeIds(db: Db = prisma): Promise<number[]> {
  const rows = await db.finArCharge.findMany({ where: { status: "Posted", ar_item_id: { not: null } }, select: { id: true, total_amount: true } });
  const paidOf = await arPaidByDocument(db, "fin_ar_charge", rows.map((r) => r.id));
  return rows.filter((r) => (paidOf.get(r.id) ?? 0) < r.total_amount.toNumber()).map((r) => r.id);
}

export async function lockArCharges(tx: Prisma.TransactionClient, ids: number[]): Promise<void> {
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) await tx.$queryRaw`SELECT id FROM fin_ar_charge WHERE id = ${id} FOR UPDATE`;
}
