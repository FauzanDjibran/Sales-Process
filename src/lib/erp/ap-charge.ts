import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { BASE_CURRENCY_LABEL } from "./currency";
import { nextDocumentNumber, taxSeriesPrefix } from "./document-number";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { checkAccountIsLeaf } from "./records";
import { apPaidByDocument, createApItem } from "./ap-item";
import { type PpnRates, type PriceMode } from "./sales-tax";
import { postingAccounts, ppnRates } from "./system-settings";
import { chargeAccountError } from "./charge-type";
import { CHARGE_TRANSITIONS, computeCharge, type ChargeFigures } from "./charge-shape";
import { purchaseWithholdingRate } from "./purchase-order-workflow";
import { invoiceIsEditable, invoiceTransitionAllowed, type InvoiceAction, type InvoiceStatus } from "./ar-invoice-workflow";
import {
  checkChargeLines,
  checkChargeTax,
  chargeTypeOptions,
  termOptions,
  withholdingOptions,
  type ChargeListRow,
  type ChargeLineInput,
  type ChargeResult,
  type ChargeTransitionResult,
  type ChargeTypeOption,
  type ChargeViewLine,
  type CheckedChargeLine,
} from "./ar-charge";

/**
 * Tagihan Lain-lain Pembelian (Tagihan-Lain-lain-Plan.md): `fin_ap_charge` and
 * `fin_ap_charge_line`, named by nothing else — the sales bill mirrored (P58).
 * A supplier's bill for a cost outside any Purchase Order (kurir, ekspedisi,
 * sewa, listrik): B29a is untouched, because no goods are billed. The
 * supplier's number is required and held once per supplier (as P128); Kena
 * PPN only for a PKP supplier; the company's PPh is booked here (B31), doubled
 * without an NPWP (B12), so the Pengeluaran pays it in cash only.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type ApChargeInput = {
  supplier_id: number | null;
  charge_date: string;
  payment_term_id: number | null;
  supplier_invoice_no: string;
  supplier_invoice_date: string;
  supplier_tax_invoice_no: string;
  is_taxable: boolean;
  price_mode: PriceMode;
  withholding_tax_id: number | null;
  note: string;
  lines: ChargeLineInput[];
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const dmy = (iso: string) => iso.split("-").reverse().join("/");
const LIVE: InvoiceStatus[] = ["Draft", "Posted"];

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

export type ApChargeOptions = {
  suppliers: { id: number; label: string; name: string; active: boolean; termId: number | null; priceMode: PriceMode | null; isPkp: boolean; hasTaxId: boolean }[];
  terms: { id: number; label: string; name: string; active: boolean; days: number }[];
  taxes: { id: number; label: string; name: string; active: boolean; rate: number }[];
  types: ChargeTypeOption[];
  rates: PpnRates | null;
};

export async function apChargeOptions(): Promise<ApChargeOptions> {
  const [suppliers, terms, taxes, types, rates] = await Promise.all([
    prisma.mPartner.findMany({ where: { category: { category_label: "Supplier" } }, orderBy: { partner_label: "asc" } }),
    termOptions(),
    withholdingOptions("Purchase"),
    chargeTypeOptions("Purchase"),
    ppnRates(),
  ]);
  return {
    suppliers: suppliers.map((s) => ({
      id: s.id,
      label: s.partner_label,
      name: s.partner_name,
      active: s.status === "Active",
      termId: s.purchase_term_id,
      priceMode: s.purchase_price_mode,
      isPkp: s.is_pkp,
      hasTaxId: Boolean(s.tax_id),
    })),
    terms,
    taxes,
    types,
    rates,
  };
}

// ------------------------------------------------------------- validation

export type CheckedApCharge = {
  figures: ChargeFigures;
  supplierName: string;
  lines: CheckedChargeLine[];
  data: {
    supplier_id: number;
    payment_term_id: number;
    supplier_invoice_no: string;
    supplier_invoice_date: Date;
    supplier_tax_invoice_no: string | null;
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
    pph_amount: number;
    payable_amount: number;
    note: string | null;
  };
};

export async function checkApCharge(db: Db, input: ApChargeInput, selfId: number | null): Promise<{ ok: true; c: CheckedApCharge } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const supplierId = Number(input.supplier_id) || null;
  const supplier = supplierId ? await db.mPartner.findUnique({ where: { id: supplierId }, include: { category: true } }) : null;
  if (!supplierId) errors.supplier_id = "Pilih Supplier.";
  else if (!supplier || supplier.category.category_label !== "Supplier") errors.supplier_id = "Supplier tidak ditemukan.";
  else if (supplier.status !== "Active") errors.supplier_id = "Supplier sudah nonaktif.";

  const date = String(input.charge_date ?? "").trim();
  if (!DAY.test(date)) errors.charge_date = "Tanggal tagihan wajib diisi.";

  const supplierNo = String(input.supplier_invoice_no ?? "").trim();
  if (!supplierNo) errors.supplier_invoice_no = "No. tagihan supplier wajib diisi.";
  else if (supplier) {
    const dup = await db.finApCharge.findFirst({
      where: { supplier_id: supplier.id, supplier_invoice_no: { equals: supplierNo, mode: "insensitive" }, status: { in: LIVE }, ...(selfId ? { id: { not: selfId } } : {}) },
      select: { charge_no: true },
    });
    if (dup) errors.supplier_invoice_no = `Sudah dicatat pada ${dup.charge_no}.`;
  }
  const supplierDate = String(input.supplier_invoice_date ?? "").trim();
  if (!DAY.test(supplierDate)) errors.supplier_invoice_date = "Tanggal tagihan supplier wajib diisi.";
  else if (DAY.test(date) && supplierDate > date) errors.supplier_invoice_date = "Tidak boleh setelah Tanggal Tagihan.";

  const termId = Number(input.payment_term_id) || null;
  const term = termId ? await db.refPaymentTerm.findUnique({ where: { id: termId } }) : null;
  if (!termId) errors.payment_term_id = "Pilih Termin Pembayaran.";
  else if (!term) errors.payment_term_id = "Termin tidak ditemukan.";
  else if (term.status !== "Active") errors.payment_term_id = "Termin sudah nonaktif.";

  // Only a PKP issues a faktur pajak, so only its bill carries PPN (B10).
  if (input.is_taxable === true && supplier && !supplier.is_pkp) errors.is_taxable = "Supplier bukan PKP: tagihan tidak dapat Kena PPN.";
  const tax = await checkChargeTax(db, input, "Purchase", errors);
  const lines = await checkChargeLines(db, input.lines, "Purchase", errors);
  if (Object.keys(errors).length || !supplier || !term) return { ok: false, errors };

  const whtRate = tax.withholdingRate == null ? null : purchaseWithholdingRate(tax.withholdingRate, Boolean(supplier.tax_id));
  const figures = computeCharge({ amounts: lines.map((l) => l.amount), mode: tax.mode, taxable: tax.taxable, rates: tax.rates, withholdingRate: whtRate });
  return {
    ok: true,
    c: {
      figures,
      supplierName: supplier.partner_name,
      lines: lines.map((l, i) => ({ ...l, line_no: i + 1, dpp_amount: figures.lineDpp[i] })),
      data: {
        supplier_id: supplier.id,
        payment_term_id: term.id,
        supplier_invoice_no: supplierNo,
        supplier_invoice_date: asDate(supplierDate),
        supplier_tax_invoice_no: String(input.supplier_tax_invoice_no ?? "").trim() || null,
        charge_date: asDate(date),
        due_date: asDate(addDays(supplierDate, term.due_days)),
        price_mode: tax.mode,
        is_taxable: tax.taxable,
        ppn_rate: tax.rates?.rate ?? null,
        ppn_dpp_other_numerator: tax.rates?.otherNum ?? null,
        ppn_dpp_other_denominator: tax.rates?.otherDen ?? null,
        withholding_tax_id: tax.withholdingTaxId,
        withholding_rate: whtRate,
        amount: figures.amount,
        dpp_amount: figures.dpp,
        dpp_other_amount: figures.dppOther,
        ppn_amount: figures.ppn,
        total_amount: figures.total,
        pph_amount: figures.pph,
        payable_amount: figures.total - figures.pph,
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
  await db.auditLog.create({ data: { entity_key: "fin_ap_charge", row_id: id, action, event, by } });
}

async function writeLines(tx: Prisma.TransactionClient, id: number, lines: CheckedChargeLine[]) {
  await tx.finApChargeLine.deleteMany({ where: { charge_id: id } });
  await tx.finApChargeLine.createMany({
    data: lines.map((l) => ({ charge_id: id, line_no: l.line_no, charge_type_id: l.charge_type_id, amount: l.amount, dpp_amount: l.dpp_amount, description: l.description })),
  });
}

export async function createApCharge(input: ApChargeInput, actorId: number): Promise<ChargeResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const r = await checkApCharge(tx, input, null);
      if (!r.ok) throw new Refused(r.errors);
      const chargeNo = await nextDocumentNumber(taxSeriesPrefix("TLB", r.c.data.is_taxable), r.c.data.charge_date, async (series) => {
        const row = await tx.finApCharge.findFirst({ where: { charge_no: { startsWith: series } }, orderBy: { id: "desc" }, select: { charge_no: true } });
        return row?.charge_no ?? null;
      });
      const row = await tx.finApCharge.create({ data: { ...r.c.data, charge_no: chargeNo, created_by: actorId } });
      await writeLines(tx, row.id, r.c.lines);
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, chargeNo: made.charge_no };
  });
}

export async function updateApCharge(id: number, input: ApChargeInput, actorId: number): Promise<ChargeResult> {
  const current = await prisma.finApCharge.findUnique({ where: { id }, select: { status: true, charge_no: true } });
  if (!current) return { ok: false, errors: { _form: "Tagihan tidak ditemukan." } };
  if (!invoiceIsEditable(current.status as InvoiceStatus)) return { ok: false, errors: { _form: "Hanya tagihan berstatus Draft yang dapat diubah." } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const r = await checkApCharge(tx, input, id);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.finApCharge.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Tagihan berubah saat diproses. Muat ulang halaman." });
      await writeLines(tx, id, r.c.lines);
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, chargeNo: current.charge_no };
  });
}

type Stored = Prisma.FinApChargeGetPayload<{ include: { lines: true } }>;

function asInput(n: Stored): ApChargeInput {
  return {
    supplier_id: n.supplier_id,
    charge_date: isoDay(n.charge_date),
    payment_term_id: n.payment_term_id,
    supplier_invoice_no: n.supplier_invoice_no,
    supplier_invoice_date: isoDay(n.supplier_invoice_date),
    supplier_tax_invoice_no: n.supplier_tax_invoice_no ?? "",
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
 * Dr each Jenis Tagihan's account (its lines' DPP) · Dr PPN Masukan / Cr Hutang
 * Usaha (the supplier, total − PPh) · Cr Hutang PPh (the Jenis PPh's account).
 */
async function buildPosting(db: Db, chargeNo: string, c: CheckedApCharge): Promise<{ ok: true; lines: JournalLineInput[] } | { ok: false; message: string }> {
  const f = c.figures;
  const keys = ["payable_account", ...(f.ppn > 0 ? (["input_vat_account"] as const) : [])] as const;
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
  const wht = f.pph > 0 && c.data.withholding_tax_id ? await db.refWithholdingTax.findUnique({ where: { id: c.data.withholding_tax_id } }) : null;
  if (f.pph > 0 && (!wht?.account_id || (await accountProblem(db, wht.account_id)))) problems.push(`Account Hutang PPh pada Jenis PPh ${wht?.wht_label ?? ""}`.trim());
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
  const out: JournalLineInput[] = [];
  for (const [accId, g] of byAccount) if (g.dpp > 0) out.push(line(accId, g.dpp, 0, `${g.labels.join(", ")} — ${chargeNo} · tagihan supplier ${c.data.supplier_invoice_no}`));
  if (f.ppn > 0) out.push(line(ids.input_vat_account, f.ppn, 0, `PPN Masukan — ${chargeNo}`));
  out.push(line(ids.payable_account, 0, c.data.payable_amount, `Hutang ${chargeNo} · tagihan supplier ${c.data.supplier_invoice_no} — jatuh tempo ${dmy(isoDay(c.data.due_date))}`, c.data.supplier_id));
  if (f.pph > 0 && wht?.account_id) out.push(line(wht.account_id, 0, f.pph, `${wht.wht_label} dipotong atas ${c.supplierName} — ${chargeNo}`));
  return { ok: true, lines: out };
}

export async function transitionApCharge(id: number, action: InvoiceAction, actorId: number, reason?: string, options: { dryRun?: boolean } = {}): Promise<ChargeTransitionResult> {
  const n = await prisma.finApCharge.findUnique({ where: { id }, include: { lines: true } });
  if (!n) return { ok: false, errors: { _form: "Tagihan tidak ditemukan." } };
  const t = CHARGE_TRANSITIONS.purchase[action];
  if (!invoiceTransitionAllowed(action, n.status as InvoiceStatus)) return { ok: false, errors: { _form: `Tagihan berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  const moved = "Tagihan berubah saat diproses. Muat ulang halaman.";
  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      const done = await tx.finApCharge.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", cancel_reason: why, updated_by: actorId } });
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
      const r = await checkApCharge(tx, asInput(n), id);
      if (!r.ok) {
        const first = Object.entries(r.errors).find(([k]) => !k.startsWith("_"))?.[1] ?? Object.values(r.errors)[0];
        throw new Refused({ _form: `Belum bisa diposting: ${first}` });
      }
      const p = await buildPosting(tx, n.charge_no, r.c);
      if (!p.ok) throw new Refused({ _form: p.message });
      const done = await tx.finApCharge.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: moved });
      await writeLines(tx, id, r.c.lines);
      const typeId = await docTypeId(tx, "fin_ap_charge");
      const journal = await postJournal(tx, {
        description: `${n.charge_no} · Tagihan Lain-lain — ${r.c.supplierName}`,
        sourceDocTypeId: typeId,
        sourceDocId: id,
        postingDate: r.c.data.charge_date,
        actorId,
        lines: p.lines,
      });
      const doc = { docTypeId: typeId, docId: id, no: n.charge_no };
      const itemId = await createApItem(tx, {
        type: "Invoice",
        partnerId: r.c.data.supplier_id,
        currencyId: p.lines[0].currencyId,
        date: isoDay(r.c.data.charge_date),
        dueDate: isoDay(r.c.data.due_date),
        source: doc,
        createdBy: doc,
        amount: r.c.data.payable_amount,
        base: r.c.data.payable_amount, // rupiah only for now
        note: `Tagihan ${n.charge_no} (supplier ${r.c.data.supplier_invoice_no}) diposting`,
        actorId,
      });
      await tx.finApCharge.update({ where: { id }, data: { journal_id: journal.id, ap_item_id: itemId } });
      await audit(tx, id, "UPDATE", "post", actorId);
      if (options.dryRun) throw new PostingDryRun(p.lines);
    });
    return { ok: true as const };
  });
}

export async function apChargePreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  try {
    const r = await transitionApCharge(id, "post", actorId, undefined, { dryRun: true });
    if (!r.ok) return r;
    return { ok: true, lines: await describeJournalLines(r.journal ?? []) };
  } catch (e) {
    if (e instanceof Error) return { ok: false, errors: { _form: e.message } };
    throw e;
  }
}

// ------------------------------------------------------------------- reads

export async function listApCharges(): Promise<ChargeListRow[]> {
  const rows = await prisma.finApCharge.findMany({
    orderBy: [{ charge_date: "desc" }, { id: "desc" }],
    include: { supplier: true, lines: { include: { charge_type: true }, orderBy: { line_no: "asc" } } },
  });
  const paidOf = await apPaidByDocument(prisma, "fin_ap_charge", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    chargeNo: r.charge_no,
    chargeDate: isoDay(r.charge_date),
    dueDate: isoDay(r.due_date),
    status: r.status as InvoiceStatus,
    partnerLabel: r.supplier.partner_label,
    partnerName: r.supplier.partner_name,
    types: [...new Set(r.lines.map((l) => l.charge_type.charge_name))].join(", "),
    reference: r.supplier_invoice_no,
    // What the company owes: Hutang Usaha, the PPh being withheld.
    total: r.payable_amount.toNumber(),
    paid: paidOf.get(r.id) ?? 0,
  }));
}

export type ApChargeView = {
  id: number;
  chargeNo: string;
  status: InvoiceStatus;
  input: ApChargeInput;
  lines: ChargeViewLine[];
  dueDate: string;
  partnerLabel: string;
  partnerName: string;
  termLabel: string;
  withholdingLabel: string | null;
  withholdingRate: number | null;
  rates: PpnRates | null;
  cancelReason: string | null;
  journal: { id: number; no: string } | null;
  figures: { amount: number; dpp: number; dppOther: number; ppn: number; total: number; pph: number; payable: number };
  paid: number;
};

export async function getApCharge(id: number): Promise<ApChargeView | null> {
  const n = await prisma.finApCharge.findUnique({
    where: { id },
    include: { lines: { include: { charge_type: true }, orderBy: { line_no: "asc" } }, supplier: true, payment_term: true, withholding_tax: true },
  });
  if (!n) return null;
  return {
    id: n.id,
    chargeNo: n.charge_no,
    status: n.status as InvoiceStatus,
    input: asInput(n),
    lines: n.lines.map((l) => ({ charge_type_id: l.charge_type_id, typeLabel: l.charge_type.charge_label, typeName: l.charge_type.charge_name, amount: l.amount.toNumber(), dpp: l.dpp_amount.toNumber(), description: l.description ?? "" })),
    dueDate: isoDay(n.due_date),
    partnerLabel: n.supplier.partner_label,
    partnerName: n.supplier.partner_name,
    termLabel: n.payment_term.term_label,
    withholdingLabel: n.withholding_tax?.wht_label ?? null,
    withholdingRate: n.withholding_rate?.toNumber() ?? null,
    rates:
      n.is_taxable && n.ppn_rate && n.ppn_dpp_other_numerator && n.ppn_dpp_other_denominator
        ? { rate: n.ppn_rate.toNumber(), otherNum: n.ppn_dpp_other_numerator, otherDen: n.ppn_dpp_other_denominator }
        : null,
    cancelReason: n.cancel_reason,
    journal: n.journal_id ? { id: n.journal_id, no: (await journalNumbersByIds([n.journal_id])).get(n.journal_id) ?? "" } : null,
    figures: {
      amount: n.amount.toNumber(),
      dpp: n.dpp_amount.toNumber(),
      dppOther: n.dpp_other_amount.toNumber(),
      ppn: n.ppn_amount.toNumber(),
      total: n.total_amount.toNumber(),
      pph: n.pph_amount.toNumber(),
      payable: n.payable_amount.toNumber(),
    },
    paid: (await apPaidByDocument(prisma, "fin_ap_charge", [n.id])).get(n.id) ?? 0,
  };
}

export async function apChargeNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.finApCharge.findMany({ where: { id: { in: ids } }, select: { id: true, charge_no: true } });
  return new Map(rows.map((r) => [r.id, r.charge_no]));
}

// ------------------------------------------------------- for the payment

/** Shaped like the Invoice Pembelian's settlement row: paid in cash only (B27). */
export type SettlementApCharge = {
  id: number;
  chargeNo: string;
  chargeDate: string;
  dueDate: string;
  status: InvoiceStatus;
  supplierId: number;
  /** The supplier's number, where an Invoice names its order. */
  reference: string;
  owed: number;
  apItemId: number | null;
  paid: number;
};

export async function settlementApCharges(filter: { ids?: number[] }, db: Db = prisma): Promise<SettlementApCharge[]> {
  const rows = await db.finApCharge.findMany({ where: filter.ids ? { id: { in: filter.ids } } : {}, orderBy: [{ due_date: "asc" }, { id: "asc" }] });
  const paidOf = await apPaidByDocument(db, "fin_ap_charge", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    chargeNo: r.charge_no,
    chargeDate: isoDay(r.charge_date),
    dueDate: isoDay(r.due_date),
    status: r.status as InvoiceStatus,
    supplierId: r.supplier_id,
    reference: r.supplier_invoice_no,
    owed: r.payable_amount.toNumber(),
    apItemId: r.ap_item_id,
    paid: paidOf.get(r.id) ?? 0,
  }));
}

export async function unpaidApChargeIds(db: Db = prisma): Promise<number[]> {
  const rows = await db.finApCharge.findMany({ where: { status: "Posted", ap_item_id: { not: null } }, select: { id: true, payable_amount: true } });
  const paidOf = await apPaidByDocument(db, "fin_ap_charge", rows.map((r) => r.id));
  return rows.filter((r) => (paidOf.get(r.id) ?? 0) < r.payable_amount.toNumber()).map((r) => r.id);
}

export async function lockApCharges(tx: Prisma.TransactionClient, ids: number[]): Promise<void> {
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) await tx.$queryRaw`SELECT id FROM fin_ap_charge WHERE id = ${id} FOR UPDATE`;
}
