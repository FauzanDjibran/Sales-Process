import "server-only";

import { prisma } from "@/lib/prisma";
import { PAID_DOC_ROUTE, PAID_DOC_TEXT, SETTLED_DOC_ROUTE, SETTLED_DOC_TEXT, type PaidDocKind, type SettledDocKind } from "./cash-bank-purposes";
import { openReceivables } from "./cash-bank-tx";
import { openPayablesNow } from "./cash-payment";

/**
 * The open-bills card above the Penerimaan and Pengeluaran registers (P389):
 * every document still waiting to be received or paid, by kind, so the user
 * sees it without opening a form. Read from the readers *Pilih Tagihan* uses.
 */
export type OpenBillRow = {
  key: string;
  kind: string;
  no: string;
  href: string;
  partner: string;
  open: number;
  currency: string;
  /** Null for a document without a due date of its own (a permit cost, a credit). */
  dueDate: string | null;
};

type Doc = { key: string; id: number; no: string; date: string; dueDate: string; open: number; currency: string; partnerId: number | null };

async function rows<K extends string>(docs: (Doc & { kind: K })[], order: K[], text: Record<K, string>, route: Record<K, string>): Promise<OpenBillRow[]> {
  const partners = new Map(
    (await prisma.mPartner.findMany({ where: { id: { in: [...new Set(docs.flatMap((d) => (d.partnerId ? [d.partnerId] : [])))] } }, select: { id: true, partner_name: true } })).map((p) => [
      p.id,
      p.partner_name,
    ])
  );
  // Grouped by kind in the catalogue's order; within a kind the readers' order, earliest due first.
  return order.flatMap((kind) =>
    docs
      .filter((d) => d.kind === kind)
      .map((d) => ({
        key: d.key,
        kind: ({ "UM Perizinan": "Uang Muka Perizinan", "Inv. Perizinan": "Invoice Perizinan" } as Record<string, string>)[text[kind]] ?? text[kind],
        no: d.no,
        href: `${route[kind]}/${d.id}`,
        partner: d.partnerId ? (partners.get(d.partnerId) ?? "—") : "Tanpa partner",
        open: d.open,
        currency: d.currency,
        // A document whose "due date" is only its own date has none to show.
        dueDate: d.dueDate && d.dueDate !== d.date ? d.dueDate : null,
      }))
  );
}

export async function openReceivableRows(): Promise<OpenBillRow[]> {
  const docs = (await openReceivables()).map((b) => ({ ...b, partnerId: b.customerId }));
  const order: SettledDocKind[] = ["fin_ar_invoice", "fin_ar_advance", "fin_ar_permit_invoice", "fin_ar_permit_advance", "fin_ar_charge", "fin_ap_credit_note"];
  return rows(docs, order, SETTLED_DOC_TEXT, SETTLED_DOC_ROUTE);
}

export async function openPayableRows(): Promise<OpenBillRow[]> {
  const docs = (await openPayablesNow()).map((b) => ({ ...b, partnerId: b.supplierId }));
  const order: PaidDocKind[] = ["fin_ap_invoice", "fin_ap_advance", "fin_ap_charge", "prd_cost_bill", "sal_permit_realization", "fin_ar_credit_note"];
  return rows(docs, order, PAID_DOC_TEXT, PAID_DOC_ROUTE);
}
