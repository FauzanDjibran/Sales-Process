/**
 * What the two demo seeds share (`seed-makloon.ts`, `seed-walet.ts`): the Sistem
 * actor, the audit entry every master gets, partners with addresses, banks with
 * their book, and the current fiscal year. Each writer is additive: it matches on
 * the label or name a person would recognise and creates only what is missing.
 */
import { prisma } from "../../src/lib/prisma";
import { ENTITIES, CUSTOMER_CATEGORY, SUPPLIER_CATEGORY } from "../../src/lib/erp/entities";
import { CASH_BANK_SUBCATEGORY, nextCode } from "../../src/lib/erp/records";
import { openCashBankBook } from "../../src/lib/erp/cash-bank";
import { ensureFiscalPeriods, fiscalYearShape } from "../../src/lib/erp/fiscal";
import { nextAccountLabel } from "./starter-accounts";

export const entity = (key: string) => {
  const e = ENTITIES.find((x) => x.key === key);
  if (!e) throw new Error(`Registry entity ${key} not found`);
  return e;
};

/** The Sistem user, author of every seeded row. Refuses production: demo data never goes there (P11). */
export async function seedActor(script: string): Promise<number> {
  if (process.env.NODE_ENV === "production") throw new Error(`${script} is development data and never runs in production.`);
  const sistem = await prisma.sysUser.findUnique({ where: { email: "sistem@erp.app" }, select: { id: true } });
  if (!sistem) throw new Error("System data is missing. Run `npm run db:seed` first.");
  return sistem.id;
}

export const audit = (actor: number, entityKey: string, rowId: number) =>
  prisma.auditLog.create({ data: { entity_key: entityKey, row_id: rowId, action: "TAMBAH", event: "create", by: actor } });

export type Address = { city: string; district: string; street: string; note?: string; billing?: boolean; shipping?: boolean };

/** A kelurahan in the named kecamatan of the named kota / kabupaten. */
export async function villageFor(a: Address): Promise<number> {
  const city = await prisma.sysRegionCity.findFirst({ where: { name: { equals: a.city, mode: "insensitive" } } });
  if (!city) throw new Error(`Region not found: ${a.city} — has npm run db:seed loaded the regions?`);
  // Refused rather than guessed: a silent fallback would put an address in
  // the wrong kecamatan, which a Faktur Pajak would later print.
  const district = await prisma.sysRegionDistrict.findFirst({ where: { city_id: city.id, name: { equals: a.district, mode: "insensitive" } } });
  if (!district) throw new Error(`Kecamatan not found: ${a.district}, ${a.city}`);
  const village = await prisma.sysRegionVillage.findFirst({ where: { district_id: district.id }, orderBy: { name: "asc" } });
  if (!village) throw new Error(`No kelurahan found in ${a.district}, ${a.city}`);
  return village.id;
}

export type PartnerSpec = {
  label: string;
  name: string;
  active?: boolean;
  taxpayer: "Badan" | "OrangPribadi" | "InstansiPemerintah";
  idType: "NPWP" | "NIK";
  taxId: string;
  taxName?: string;
  pkp: boolean;
  pph23?: boolean;
  pph22?: boolean;
  government?: boolean;
  /** Sales defaults for a customer, purchase defaults for a supplier (P51, P122). */
  term: string;
  mode: "Exclude" | "Include";
  /** Currency Default (P270); empty = IDR. */
  currency?: string;
  supplier?: boolean;
  addresses: Address[];
  contact?: [name: string, position: string, phone: string, email: string];
};

/** Creates the partner unless one of that name exists; true when it did. */
export async function ensurePartner(actor: number, c: PartnerSpec): Promise<boolean> {
  if (await prisma.mPartner.findFirst({ where: { partner_name: { equals: c.name, mode: "insensitive" } } })) return false;
  const category = await prisma.sysPartnerCategory.findFirstOrThrow({ where: { category_label: c.supplier ? SUPPLIER_CATEGORY : CUSTOMER_CATEGORY } });
  const term = await prisma.refPaymentTerm.findFirst({ where: { term_label: { equals: c.term, mode: "insensitive" } } });
  const currency = c.currency ? await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: c.currency } }) : null;
  const villages = await Promise.all(c.addresses.map(villageFor));
  const row = await prisma.mPartner.create({
    data: {
      partner_code: await nextCode(entity("m_partner")),
      partner_label: c.label,
      partner_name: c.name,
      category_id: category.id,
      status: c.active === false ? "Inactive" : "Active",
      taxpayer_type: c.taxpayer,
      tax_id_type: c.idType,
      tax_id: c.taxId,
      tax_name: c.taxName ?? c.name,
      is_pkp: c.pkp,
      withholds_pph23: Boolean(c.pph23),
      collects_pph22: Boolean(c.pph22),
      vat_collector: c.government ? "Government" : "None",
      default_term_id: c.supplier ? null : term?.id ?? null,
      default_price_mode: c.supplier ? null : c.mode,
      purchase_term_id: c.supplier ? term?.id ?? null : null,
      purchase_price_mode: c.supplier ? c.mode : null,
      sales_currency_id: c.supplier ? null : currency?.id ?? null,
      purchase_currency_id: c.supplier ? currency?.id ?? null : null,
      created_by: actor,
      addresses: {
        create: c.addresses.map((a, i) => ({
          village_id: villages[i],
          street: a.street,
          note: a.note ?? null,
          is_billing: Boolean(a.billing),
          is_shipping: Boolean(a.shipping),
          sort_order: i,
          created_by: actor,
        })),
      },
      contacts: c.contact
        ? { create: [{ contact_name: c.contact[0], position: c.contact[1], phone: c.contact[2], email: c.contact[3], sort_order: 0, created_by: actor }] }
        : undefined,
    },
  });
  await audit(actor, "m_partner", row.id);
  return true;
}

export type BankSpec = {
  label: string;
  name: string;
  account: string;
  currency: string;
  type?: "Cash" | "Bank";
  /** Saldo Awal, and the kurs it is valued at (1 for rupiah). */
  opening: number;
  rate?: number;
  /** A Bank's bank (a `sys_bank` label), branch and account number, required on its form (P411). */
  bank?: string;
  branch?: string;
  accountNo?: string;
};

/** Every demo Bank is held in the demo company's name. */
const DEMO_HOLDER = "PT Demo ERP";

/** The Kas & Bank both demo companies start with. */
export const DEMO_BANKS: BankSpec[] = [
  { label: "KAS", name: "Kas", account: "Kas", currency: "IDR", type: "Cash", opening: 25_000_000 },
  { label: "MANDIRI", name: "Bank Mandiri · 070-00-1234567-8", account: "Bank Mandiri", currency: "IDR", opening: 500_000_000, bank: "MANDIRI", branch: "Solo Slamet Riyadi", accountNo: "0700012345678" },
  { label: "BCA", name: "Bank BCA · 123-456-7890", account: "Bank BCA", currency: "IDR", opening: 500_000_000, bank: "BCA", branch: "Solo Slamet Riyadi", accountNo: "1234567890" },
  { label: "MANDIRI-USD", name: "Bank Mandiri USD · 070-00-7654321-0", account: "Bank Mandiri USD", currency: "USD", opening: 10_000, rate: 16_500, bank: "MANDIRI", branch: "Solo Slamet Riyadi", accountNo: "0700076543210" },
  { label: "BCA-USD", name: "Bank BCA USD · 123-888-9999", account: "Bank BCA USD", currency: "USD", opening: 10_000, rate: 15_000, bank: "BCA", branch: "Solo Slamet Riyadi", accountNo: "1238889999" },
];

/**
 * The resource's account (created when no account has its name), then the
 * resource with its Saldo Awal dated 1 January — an `Opening` entry without a
 * journal, as the registration form writes it. An existing resource is left as
 * it is. True when the resource was created.
 */
export async function ensureBank(actor: number, b: BankSpec): Promise<boolean> {
  if (await prisma.mCashBank.findFirst({ where: { cash_bank_label: b.label } })) return false;
  let account = await prisma.accAccount.findFirst({ where: { account_name: { equals: b.account, mode: "insensitive" } } });
  if (!account) {
    const cashSub = await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: CASH_BANK_SUBCATEGORY } });
    account = await prisma.accAccount.create({
      data: {
        account_code: await nextCode(entity("acc_account")),
        account_label: await nextAccountLabel(CASH_BANK_SUBCATEGORY),
        account_name: b.account,
        account_subcategory_id: cashSub.id,
        is_postable: true,
        normal_balance: "Debit",
        is_control_account: true,
        created_by: actor,
      },
    });
    await audit(actor, "acc_account", account.id);
  }
  const currency = await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: b.currency } });
  const code = await nextCode(entity("m_cash_bank"));
  const isBank = (b.type ?? "Bank") === "Bank";
  const bank = isBank && b.bank ? await prisma.sysBank.findUniqueOrThrow({ where: { bank_label: b.bank } }) : null;
  const account_details = isBank
    ? { bank_id: bank?.id ?? null, bank_branch: b.branch ?? null, bank_account_no: b.accountNo ?? null, bank_account_holder: DEMO_HOLDER }
    : {};
  const accountId = account.id;
  const row = await prisma.$transaction(async (tx) => {
    const cb = await tx.mCashBank.create({
      data: { cash_bank_code: code, cash_bank_label: b.label, cash_bank_name: b.name, cash_bank_type: b.type ?? "Bank", currency_id: currency.id, account_id: accountId, ...account_details, created_by: actor },
    });
    await openCashBankBook(tx, { cashBankId: cb.id, openingBalance: b.opening, rate: b.rate ?? 1, date: `${new Date().getUTCFullYear()}-01-01`, actorId: actor });
    return cb;
  });
  await audit(actor, "m_cash_bank", row.id);
  return true;
}

/** The current calendar year, Open, with its twelve periods. True when it was created. */
export async function ensureFiscalYear(actor: number): Promise<boolean> {
  const year = new Date().getUTCFullYear();
  if (await prisma.accFiscalYear.findFirst({ where: { year_label: String(year) } })) return false;
  const code = await nextCode(entity("acc_fiscal_year"));
  const fy = await prisma.$transaction(async (tx) => {
    const row = await tx.accFiscalYear.create({ data: { year_code: code, year_label: String(year), ...fiscalYearShape(year), status: "Open", created_by: actor } });
    await ensureFiscalPeriods(tx, { fiscalYearId: row.id, year, actorId: actor });
    return row;
  });
  await audit(actor, "acc_fiscal_year", fy.id);
  return true;
}

export type ItemSpec = {
  label: string;
  name: string;
  type?: "Barang" | "Jasa";
  category: string;
  base: string;
  /** Base units in one of the unit: [unit, factor] (P320). */
  conversions?: [string, number][];
  buy?: boolean;
  sell?: boolean;
  stock?: boolean;
  expiry?: boolean;
  bjl?: boolean;
  /** Weighed at receipt: Kg per base unit, tolerance % (P321). */
  weighting?: [number, number];
};

/** Creates the Satuan that are missing; returns how many. */
export async function ensureUoms(actor: number, uoms: [label: string, name: string][]): Promise<number> {
  let made = 0;
  for (const [label, name] of uoms) {
    if (await prisma.refUom.findFirst({ where: { uom_label: { equals: label, mode: "insensitive" } } })) continue;
    const row = await prisma.refUom.create({ data: { uom_code: await nextCode(entity("ref_uom")), uom_label: label, uom_name: name, created_by: actor } });
    await audit(actor, "ref_uom", row.id);
    made++;
  }
  return made;
}

/**
 * Creates the item, or adds to the one already there only the conversions and
 * the Timbangan it lacks — and only when its Satuan Dasar is the seed's, since
 * another would give the factors and the weight another meaning.
 */
export async function ensureItem(actor: number, it: ItemSpec): Promise<"made" | "completed" | null> {
  const uomId = new Map((await prisma.refUom.findMany({ select: { id: true, uom_label: true } })).map((u) => [u.uom_label.toUpperCase(), u.id]));
  const uom = (label: string) => {
    const id = uomId.get(label);
    if (!id) throw new Error(`Satuan ${label} is missing. Run \`npm run db:seed\` first.`);
    return id;
  };
  const conversions = (it.conversions ?? []).map(([label, factor], i) => ({ uom_id: uom(label), factor, sort_order: i, created_by: actor }));
  const weighting = it.weighting ? { item_weight: it.weighting[0], receiving_tolerance: it.weighting[1], created_by: actor } : null;
  const known = await prisma.mItem.findFirst({
    where: { OR: [{ item_name: { equals: it.name, mode: "insensitive" } }, { item_label: { equals: it.label, mode: "insensitive" } }] },
    include: { uoms: true, weighting: true, base_uom: true },
  });
  if (known) {
    const sameBase = known.base_uom.uom_label.toUpperCase() === it.base;
    const missing = sameBase ? conversions.filter((c) => !known.uoms.some((u) => u.uom_id === c.uom_id)) : [];
    const weighs = sameBase && weighting && !known.weighting && known.track_stock;
    if (!missing.length && !weighs) return null;
    await prisma.$transaction(async (tx) => {
      for (const [i, c] of missing.entries()) await tx.mItemUom.create({ data: { ...c, item_id: known.id, sort_order: known.uoms.length + i } });
      if (weighs) await tx.mItemWeighting.create({ data: { ...weighting, item_id: known.id } });
      await tx.auditLog.create({ data: { entity_key: "m_item", row_id: known.id, action: "UPDATE", event: "update", by: actor } });
    });
    return "completed";
  }
  const category = await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: it.category } });
  const row = await prisma.mItem.create({
    data: {
      item_code: await nextCode(entity("m_item")),
      item_label: it.label,
      item_name: it.name,
      item_type: it.type ?? "Barang",
      category_id: category.id,
      base_uom_id: uom(it.base),
      can_sell: Boolean(it.sell),
      can_buy: Boolean(it.buy),
      track_stock: Boolean(it.stock),
      has_expiry: Boolean(it.expiry),
      is_bjl: Boolean(it.bjl),
      created_by: actor,
      uoms: { create: conversions },
      ...(weighting ? { weighting: { create: weighting } } : {}),
    },
  });
  await audit(actor, "m_item", row.id);
  return "made";
}
