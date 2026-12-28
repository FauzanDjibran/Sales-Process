import "server-only";
import { prisma } from "@/lib/prisma";
import { formatAccounting, formatDate, formatMoney, formatPrice, formatQty } from "@/lib/format";
import { getSalesAdvance } from "./ar-advance";
import { getInvoice } from "./ar-invoice";
import { advanceItemsForInvoice } from "./ar-item";
import { getCustomerOrder } from "./customer-order";
import { invoiceSourceLines } from "./delivery-note";
import { imageById } from "./files";
import { printAddress, printCity } from "./partner-shape";
import type { PermissionCode } from "./permissions";
import type { PrintData } from "./print-pdf";
import type { PpnRates } from "./sales-tax";
import { printHeader } from "./system-settings";
import { terbilang } from "./terbilang";

/** What fills each printed document's template (P428); figures are the stored ones, never worked out again. */

type Printed = { no: string; data: PrintData } | { refusal: string } | null;

/** The printed documents: the permission that views one, and what fills its template. */
export const PRINT_DOCS: Record<string, { permission: PermissionCode; load: (id: number) => Promise<Printed> }> = {
  "sales-advance": { permission: "SALES_ADVANCE_VIEW", load: salesAdvance },
  "sales-invoice": { permission: "SALES_INVOICE_VIEW", load: salesInvoice },
};

async function letterhead(docTable: string, templateSlots: string[]) {
  const head = await printHeader(docTable);
  const image = async (id: number | null) => (id ? await imageById(id) : null);
  const values: Record<string, string> = {
    company_name: head.name ?? "",
    company_address: head.address ?? "",
    company_contact: head.contact ?? "",
    company_city: head.city ?? "",
  };
  const images: PrintData["images"] = { company_logo: await image(head.logoFileId) };
  for (const key of templateSlots) {
    const signer = head.signers.find((s) => s.key === key);
    // A name left empty is signed by hand, on a line.
    values[`${key}_name`] = signer?.name ?? "____________________";
    images[`${key}_signature`] = await image(signer?.signatureFileId ?? null);
  }
  return { values, images };
}

async function address(id: number): Promise<string> {
  const a = await prisma.mPartnerAddress.findUniqueOrThrow({
    where: { id },
    include: { village: { include: { district: { include: { city: true } } } } },
  });
  return printAddress({
    street: a.street,
    villageName: a.village.name,
    districtName: a.village.district.name,
    cityName: printCity(a.village.district.city.name),
    postalCode: a.village.postal_code,
  });
}

async function bank(id: number): Promise<Record<string, string>> {
  const b = await prisma.mCashBank.findUniqueOrThrow({ where: { id }, include: { bank: true } });
  return {
    bank_name: b.bank?.bank_name ?? b.cash_bank_name,
    bank_branch: b.bank_branch ?? "",
    bank_account_no: b.bank_account_no ?? "",
    bank_account_holder: b.bank_account_holder ?? "",
  };
}

const ppn = (rates: PpnRates | null) => ({
  ppn_rate: rates ? formatQty(rates.rate) : "0",
  ppn_factor: rates ? `${rates.otherNum}/${rates.otherDen}` : "-",
});

/** The PO Customer behind a bill, and the currency its figures are in. */
async function orderOf(id: number) {
  const order = (await getCustomerOrder(id))!;
  const currency = await prisma.refCurrency.findUniqueOrThrow({ where: { id: order.header.currency_id! } });
  const label = currency.currency_label;
  return { order, label, words: (n: number) => terbilang(n, { label, name: currency.currency_name }), money: (n: number) => formatMoney(n, label) };
}

async function salesAdvance(id: number): Promise<Printed> {
  const a = await getSalesAdvance(id);
  if (!a) return null;
  if (a.status !== "Issued" && a.status !== "Closed") return { refusal: "Tagihan dicetak setelah diterbitkan." };
  const { order, label, words, money } = await orderOf(Number(a.input.order_id));
  const { values, images } = await letterhead("fin_ar_advance", ["issuer"]);
  return {
    no: a.advanceNo,
    data: {
      template: "Uang Muka",
      images,
      values: {
        ...values,
        ...(await bank(Number(a.input.cash_bank_id))),
        ...ppn(a.rates),
        doc_title: a.advanceType === "Proforma" ? "PROFORMA INVOICE" : "INVOICE UANG MUKA",
        advance_no: a.advanceNo,
        advance_date: formatDate(a.input.advance_date),
        due_date: formatDate(a.input.due_date),
        partner_label: order.customerLabel,
        partner_name: order.customerName,
        partner_address: await address(Number(order.header.address_id)),
        po_no: order.header.po_no || "-",
        term_name: order.termName,
        note: a.input.note ?? "",
        subtotal_amount: money(order.lines.reduce((s, l) => s + l.amount, 0)),
        amount: money(a.figures.amount),
        dpp_amount: money(a.figures.dpp),
        dpp_other_amount: money(a.figures.dppOther),
        ppn_amount: money(a.figures.ppn),
        total_amount: money(a.figures.total),
        terbilang: words(a.figures.total),
      },
      lines: order.lines.map((l, i) => ({
        line_no: String(i + 1),
        item_label: l.itemLabel,
        item_name: l.itemName,
        qty: formatQty(l.qty),
        uom_label: l.uomLabel,
        price: formatPrice(l.price, label),
        discount_amount: money(l.discountAmount),
        line_amount: money(l.amount),
      })),
    },
  };
}

async function salesInvoice(id: number): Promise<Printed> {
  const n = await getInvoice(id);
  if (!n) return null;
  if (n.status !== "Posted") return { refusal: "Invoice dicetak setelah diposting." };
  const { order, label, words, money } = await orderOf(Number(n.header.customer_order_id));
  const noteLines = new Map((await invoiceSourceLines({ lineIds: n.stored.lines.map((l) => l.delivery_note_line_id) })).map((l) => [l.id, l]));
  const advances = n.deductions.length ? await advanceItemsForInvoice({ ids: n.deductions.map((d) => d.ar_item_id) }) : [];
  const { values, images } = await letterhead("fin_ar_invoice", ["issuer"]);
  const s = n.stored;
  return {
    no: n.invoiceNo,
    data: {
      template: "Invoice",
      images,
      values: {
        ...values,
        ...(await bank(Number(n.header.cash_bank_id))),
        ...ppn(order.rates),
        invoice_no: n.invoiceNo,
        invoice_date: formatDate(n.header.invoice_date),
        due_date: formatDate(n.dueDate),
        partner_label: order.customerLabel,
        partner_name: order.customerName,
        partner_address: await address(Number(n.header.address_id)),
        po_no: order.header.po_no || "-",
        term_name: order.termName,
        advance_nos: advances.map((a) => a.sourceNo).join(", ") || "-",
        note: n.header.note ?? "",
        subtotal_amount: money(s.amount),
        dpp_amount: money(s.dpp),
        dpp_other_amount: money(s.dppOther),
        full_ppn_amount: money(s.fullPpn),
        // Exact in cents: the total is what is left after the Uang Muka's DPP and PPN.
        face_amount: money(s.dpp + s.fullPpn),
        advance_amount: formatAccounting(-(s.advanceUsed + s.advancePpn), label),
        total_amount: money(s.total),
        terbilang: words(s.total),
      },
      lines: s.lines.map((l, i) => {
        const from = noteLines.get(l.delivery_note_line_id);
        return {
          line_no: String(i + 1),
          dn_no: from?.dnNo ?? "",
          item_label: from?.itemLabel ?? "",
          item_name: from?.itemName ?? "",
          qty: formatQty(l.qty),
          uom_label: from?.uomLabel ?? "",
          price: formatPrice(l.price, label),
          discount_amount: money(l.discount),
          amount: money(l.amount),
        };
      }),
    },
  };
}
