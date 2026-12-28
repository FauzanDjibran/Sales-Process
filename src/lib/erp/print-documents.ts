import "server-only";
import { prisma } from "@/lib/prisma";
import { formatAccounting, formatDate, formatMoney, formatPrice, formatQty } from "@/lib/format";
import { getSalesAdvance } from "./ar-advance";
import { getInvoice } from "./ar-invoice";
import { advanceItemsForInvoice } from "./ar-item";
import { getCustomerOrder, invoiceSourceOrders } from "./customer-order";
import { getDeliveryNote, invoiceSourceLines } from "./delivery-note";
import { DEFAULT_DELIVERY_NOTE_PURPOSE, deliveryNotePurpose } from "./delivery-note-purposes";
import { customerOrderIdsOfDeliveryOrders, deliveryNoteSources, getDeliveryOrder } from "./delivery-order";
import { imageById } from "./files";
import { printAddress, printCity } from "./partner-shape";
import type { PermissionCode } from "./permissions";
import type { PrintData } from "./print-pdf";
import { isPrintable, type PrintDoc } from "./print-shape";
import { getPurchaseOrder } from "./purchase-order";
import { getPurchaseRequest } from "./purchase-request";
import { getSalesOrder } from "./sales-order";
import type { PpnRates } from "./sales-tax";
import { printHeader } from "./system-settings";
import { terbilang } from "./terbilang";

/** What fills each printed document's template (P428); figures are the stored ones, never worked out again. */

type Printed = { no: string; data: PrintData } | { refusal: string } | null;

/** The printed documents: the permission that views one, and what fills its template. */
export const PRINT_DOCS: Record<PrintDoc, { permission: PermissionCode; load: (id: number) => Promise<Printed> }> = {
  "sales-advance": { permission: "SALES_ADVANCE_VIEW", load: salesAdvance },
  "sales-invoice": { permission: "SALES_INVOICE_VIEW", load: salesInvoice },
  "sales-order": { permission: "SALES_ORDER_VIEW", load: salesOrder },
  "delivery-order": { permission: "DELIVERY_ORDER_VIEW", load: deliveryOrder },
  "delivery-note": { permission: "DELIVERY_NOTE_VIEW", load: deliveryNote },
  "purchase-order": { permission: "PURCHASE_ORDER_VIEW", load: purchaseOrder },
  "purchase-request": { permission: "PURCHASE_REQUEST_VIEW", load: purchaseRequest },
};

/** Letterhead and signatures; every slot the document has is one its template draws (P427). */
async function letterhead(docTable: string) {
  const head = await printHeader(docTable);
  const image = async (id: number | null) => (id ? await imageById(id) : null);
  const values: Record<string, string> = {
    company_name: head.name ?? "",
    company_address: head.address ?? "",
    company_contact: head.contact ?? "",
    company_city: head.city ?? "",
  };
  const images: PrintData["images"] = { company_logo: await image(head.logoFileId) };
  for (const signer of head.signers) {
    // A name left empty is signed by hand, on a line.
    values[`${signer.key}_name`] = signer.name ?? "____________________";
    images[`${signer.key}_signature`] = await image(signer.signatureFileId);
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

/** A currency's way of writing figures and words. */
async function writing(currencyId: number) {
  const currency = await prisma.refCurrency.findUniqueOrThrow({ where: { id: currencyId } });
  const label = currency.currency_label;
  return { label, words: (n: number) => terbilang(n, { label, name: currency.currency_name }), money: (n: number) => formatMoney(n, label) };
}

/** The PO Customer behind a bill, and the currency its figures are in. */
async function orderOf(id: number) {
  const order = (await getCustomerOrder(id))!;
  return { order, ...(await writing(order.header.currency_id!)) };
}

async function salesAdvance(id: number): Promise<Printed> {
  const a = await getSalesAdvance(id);
  if (!a) return null;
  if (!isPrintable("sales-advance", a.status)) return { refusal: "Tagihan dicetak setelah diterbitkan." };
  const { order, label, words, money } = await orderOf(Number(a.input.order_id));
  const { values, images } = await letterhead("fin_ar_advance");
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
  if (!isPrintable("sales-invoice", n.status)) return { refusal: "Invoice dicetak setelah diposting." };
  const { order, label, words, money } = await orderOf(Number(n.header.customer_order_id));
  const noteLines = new Map((await invoiceSourceLines({ lineIds: n.stored.lines.map((l) => l.delivery_note_line_id) })).map((l) => [l.id, l]));
  const advances = n.deductions.length ? await advanceItemsForInvoice({ ids: n.deductions.map((d) => d.ar_item_id) }) : [];
  const { values, images } = await letterhead("fin_ar_invoice");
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

async function salesOrder(id: number): Promise<Printed> {
  const o = await getSalesOrder(id);
  if (!o) return null;
  if (!isPrintable("sales-order", o.status)) return { refusal: "Sales Order dicetak setelah disetujui." };
  const [order] = await invoiceSourceOrders({ ids: [Number(o.header.customer_order_id)] });
  const source = new Map(order.lines.map((l) => [l.id, l]));
  const items = await prisma.mItem.findMany({ where: { id: { in: order.lines.map((l) => l.itemId) } }, select: { id: true, sample_code: true } });
  const sample = new Map(items.map((i) => [i.id, i.sample_code]));
  const { values, images } = await letterhead("sal_order");
  return {
    no: o.orderNo,
    data: {
      template: "Sales Order",
      images,
      values: {
        ...values,
        order_no: o.orderNo,
        order_date: formatDate(o.header.order_date),
        delivery_date: formatDate(o.header.delivery_date),
        partner_label: order.customerLabel,
        partner_name: order.customerName,
        partner_address: await address(Number(o.header.address_id)),
        po_no: order.poNo || "-",
        note: o.header.note,
      },
      lines: o.lines.map((l, i) => {
        const from = source.get(Number(l.customer_order_line_id));
        return {
          line_no: String(i + 1),
          sample_code: (from && sample.get(from.itemId)) || "-",
          item_label: from?.itemLabel ?? "",
          item_name: from?.itemName ?? "",
          qty: formatQty(l.qty),
          uom_label: from?.uomLabel ?? "",
          // Status BPOM waits for a system of its own (P427).
          bpom_status: "",
        };
      }),
    },
  };
}

async function deliveryOrder(id: number): Promise<Printed> {
  const d = await getDeliveryOrder(id);
  if (!d) return null;
  if (!isPrintable("delivery-order", d.status)) return { refusal: "Delivery Order dicetak setelah diterbitkan." };
  const [source] = await deliveryNoteSources({ ids: [id] });
  const { values, images } = await letterhead("sal_delivery_order");
  return {
    no: d.doNo,
    data: {
      template: "Delivery Order",
      images,
      values: {
        ...values,
        do_no: d.doNo,
        do_date: formatDate(d.header.do_date),
        order_no: [...new Set(source.lines.map((l) => l.salesOrderNo))].join(", "),
        partner_label: source.customerLabel,
        partner_name: source.customerName,
        partner_address: await address(Number(d.header.address_id)),
        po_no: source.poNo || "-",
        note: d.header.note,
      },
      // Both read the stored lines in line order.
      lines: source.lines.map((l, i) => ({
        line_no: String(i + 1),
        item_label: l.itemLabel,
        item_name: l.itemName,
        qty: formatQty(l.qty),
        uom_label: l.uomLabel,
        line_note: d.lines[i].note,
      })),
    },
  };
}

async function deliveryNote(id: number): Promise<Printed> {
  const n = await getDeliveryNote(id);
  if (!n) return null;
  if (!isPrintable("delivery-note", n.status)) return { refusal: "Surat Jalan dicetak setelah diposting." };
  const purpose = deliveryNotePurpose(n.header.purpose ?? DEFAULT_DELIVERY_NOTE_PURPOSE)!;
  const sold = purpose.key === "sales_delivery" ? (await customerOrderIdsOfDeliveryOrders([Number(n.header.source_doc_id)])).values().next().value : undefined;
  const [partner, items, uoms, order, { values, images }] = await Promise.all([
    prisma.mPartner.findUniqueOrThrow({ where: { id: n.partnerId } }),
    prisma.mItem.findMany({ where: { id: { in: n.lines.map((l) => l.itemId) } }, select: { id: true, item_label: true, item_name: true } }),
    prisma.refUom.findMany({ where: { id: { in: n.lines.map((l) => l.uomId) } }, select: { id: true, uom_label: true } }),
    sold ? getCustomerOrder(sold) : null,
    letterhead("log_delivery_note"),
  ]);
  const item = new Map(items.map((i) => [i.id, i]));
  const uom = new Map(uoms.map((u) => [u.id, u.uom_label]));
  return {
    no: n.dnNo,
    data: {
      template: "Surat Jalan",
      images,
      values: {
        ...values,
        dn_no: n.dnNo,
        dn_date: formatDate(n.header.dn_date),
        partner_role: purpose.partnerCategory === "Supplier" ? "Supplier" : "Pelanggan",
        partner_label: partner.partner_label,
        partner_name: partner.partner_name,
        partner_address: await address(n.addressId),
        source_noun: purpose.sourceNoun,
        source_no: n.sourceNo,
        po_no: order?.header.po_no || "-",
        vehicle_no: n.header.vehicle_no || "-",
        note: n.header.note,
      },
      // A row per lot, so each quantity stands beside the lot it left from.
      lines: n.lines
        .flatMap((l) => l.pickedLots.map((lot) => ({ l, lot })))
        .map(({ l, lot }, i) => ({
          line_no: String(i + 1),
          item_label: item.get(l.itemId)?.item_label ?? "",
          item_name: item.get(l.itemId)?.item_name ?? "",
          qty: formatQty(lot.baseQty / l.uomFactor),
          uom_label: uom.get(l.uomId) ?? "",
          tracking_no: lot.lotNo,
          expiry_date: lot.expiry ? formatDate(lot.expiry) : "-",
          line_note: l.note,
        })),
    },
  };
}

async function purchaseOrder(id: number): Promise<Printed> {
  const o = await getPurchaseOrder(id);
  if (!o) return null;
  if (!isPrintable("purchase-order", o.status)) return { refusal: "Purchase Order dicetak setelah disetujui." };
  const { label, money } = await writing(o.header.currency_id!);
  // An order names no address: the supplier's billing one, else its first.
  const place = await prisma.mPartnerAddress.findFirst({
    where: { partner_id: o.header.supplier_id! },
    orderBy: [{ is_billing: "desc" }, { sort_order: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  const warehouse = o.header.warehouse_id ? await prisma.refWarehouse.findUnique({ where: { id: o.header.warehouse_id } }) : null;
  const { values, images } = await letterhead("pur_order");
  return {
    no: o.orderNo,
    data: {
      template: "Purchase Order",
      images,
      values: {
        ...values,
        ...ppn(o.rates),
        order_no: o.orderNo,
        order_date: formatDate(o.header.order_date),
        delivery_date: o.header.delivery_date ? formatDate(o.header.delivery_date) : "-",
        partner_label: o.supplierLabel,
        partner_name: o.supplierName,
        partner_address: place ? await address(place.id) : "-",
        warehouse_name: warehouse?.warehouse_name ?? "-",
        note: o.header.note,
        dpp_amount: money(o.totals.dpp),
        dpp_other_amount: money(o.totals.dppOther),
        ppn_amount: money(o.totals.ppn),
        total_amount: money(o.totals.total),
      },
      lines: o.lines.map((l, i) => ({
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

async function purchaseRequest(id: number): Promise<Printed> {
  const r = await getPurchaseRequest(id);
  if (!r) return null;
  if (!isPrintable("purchase-request", r.status)) return { refusal: "Purchase Request dicetak setelah diajukan." };
  const items = await prisma.mItem.findMany({
    where: { id: { in: r.lines.map((l) => Number(l.item_id)) } },
    select: { id: true, item_label: true, item_name: true, base_uom: { select: { uom_label: true } } },
  });
  const item = new Map(items.map((i) => [i.id, i]));
  const { values, images } = await letterhead("pur_request");
  return {
    no: r.requestNo,
    data: {
      template: "Request Order",
      images,
      values: { ...values, request_no: r.requestNo, request_date: formatDate(r.header.request_date), requester: r.header.requester || "-", note: r.header.note },
      lines: r.lines.map((l, i) => ({
        line_no: String(i + 1),
        item_label: item.get(Number(l.item_id))?.item_label ?? "",
        item_name: item.get(Number(l.item_id))?.item_name ?? "",
        qty: formatQty(l.qty),
        uom_label: item.get(Number(l.item_id))?.base_uom.uom_label ?? "",
        needed_date: formatDate(l.needed_date),
        line_note: l.note,
      })),
    },
  };
}
