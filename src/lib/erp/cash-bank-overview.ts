import "server-only";

import type { IconName } from "@/components/icon";
import type { QueueTileData } from "@/components/ui/queue-tile";
import { prisma } from "@/lib/prisma";
import { formatDate, formatMoney, formatNumber, todayIso } from "@/lib/format";
import { PAID_DOC_ROUTE, PAID_DOC_TEXT, SETTLED_DOC_ROUTE, SETTLED_DOC_TEXT, type PaidDocKind, type SettledDocKind } from "./cash-bank-purposes";
import { openReceivables } from "./cash-bank-tx";
import { openPayablesNow } from "./cash-payment";
import { dueTag } from "./purchasing-overview";

/**
 * The overview tiles above the Penerimaan and Pengeluaran registers: per kind
 * of document, what is still open to receive or pay, so the user sees it
 * without opening a form. Each tile's Rincian lists the documents, linked.
 */

type OpenDoc = {
  key: string;
  id: number;
  no: string;
  date: string;
  dueDate: string;
  partnerId: number;
  orderNo: string;
  total: number;
  open: number;
  currency: string;
};

type KindSpec = { label: string; icon: IconName; tone: QueueTileData["tone"]; route: string; ref: string };

const RECEIVE_KINDS: Record<SettledDocKind, Omit<KindSpec, "label" | "route">> = {
  fin_ar_invoice: { icon: "file", tone: "t-info", ref: "PO Customer" },
  fin_ar_advance: { icon: "wallet", tone: "t-acc", ref: "PO Customer" },
  fin_ar_permit_invoice: { icon: "file", tone: "t-vio", ref: "Pengajuan" },
  fin_ar_permit_advance: { icon: "wallet", tone: "t-vio", ref: "Pengajuan" },
};

const PAY_KINDS: Record<PaidDocKind, Omit<KindSpec, "label" | "route">> = {
  fin_ap_invoice: { icon: "file", tone: "t-info", ref: "Purchase Order" },
  fin_ap_advance: { icon: "wallet", tone: "t-acc", ref: "Purchase Order" },
  prd_cost_bill: { icon: "build", tone: "t-vio", ref: "Uraian" },
  sal_permit_request: { icon: "clip", tone: "t-vio", ref: "Pengajuan" },
  fin_ar_credit_note: { icon: "coin", tone: "t-warn", ref: "Invoice" },
};

/** Sums per currency, e.g. `Rp 12.000.000 · USD 1.500,00`. */
function sums(docs: OpenDoc[]): string {
  const by = new Map<string, number>();
  for (const d of docs) by.set(d.currency, (by.get(d.currency) ?? 0) + d.open);
  return [...by].map(([c, n]) => formatMoney(n, c)).join(" · ");
}

async function partnersOf(ids: number[]) {
  const rows = await prisma.mPartner.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, partner_label: true, partner_name: true } });
  return new Map(rows.map((p) => [p.id, p]));
}

function tile(kind: string, spec: KindSpec, docs: OpenDoc[], partners: Awaited<ReturnType<typeof partnersOf>>, partnerWord: string, verb: string, today: string): QueueTileData {
  const late = docs.filter((d) => d.dueDate < today).length;
  return {
    key: kind,
    icon: spec.icon,
    tone: late ? "t-bad" : spec.tone,
    label: `${spec.label} Terbuka`,
    value: docs.length,
    unit: "dokumen",
    detail: docs.length ? `${sums(docs)}${late ? ` · ${formatNumber(late)} lewat jatuh tempo` : ""}` : `Tidak ada yang menunggu ${verb}`,
    title: `${spec.label} Terbuka`,
    subtitle: `Dokumen yang masih menunggu ${verb}, jatuh tempo terdekat dulu`,
    columns: [
      { label: "Dokumen", width: 190 },
      { label: partnerWord },
      { label: spec.ref, width: 170 },
      { label: "Jatuh Tempo", width: 190 },
      { label: "Total", num: true, width: 140 },
      { label: "Sisa", num: true, width: 140 },
    ],
    rows: docs.map((d) => {
      const p = partners.get(d.partnerId);
      return {
        key: d.key,
        cells: [
          { text: d.no, sub: formatDate(d.date), href: `${spec.route}/${d.id}` },
          { text: p?.partner_label ?? "—", sub: p?.partner_name },
          { text: d.orderNo || "—" },
          { text: formatDate(d.dueDate), tag: dueTag(d.dueDate, today) },
          { text: formatMoney(d.total, d.currency), mono: true },
          { text: formatMoney(d.open, d.currency), mono: true },
        ],
      };
    }),
    empty: `Tidak ada ${spec.label.toLowerCase()} yang menunggu ${verb}.`,
  };
}

/** Tiles above the Penerimaan register, one per kind of customer document. */
export async function receivableTiles(today = todayIso()): Promise<QueueTileData[]> {
  const bills = await openReceivables();
  const partners = await partnersOf(bills.map((b) => b.customerId));
  return (Object.keys(RECEIVE_KINDS) as SettledDocKind[])
    .map((kind) => ({ kind, docs: bills.filter((b) => b.kind === kind).map((b) => ({ ...b, partnerId: b.customerId })) }))
    // Perizinan tiles only when such a document waits; goods tiles always.
    .filter(({ kind, docs }) => docs.length || kind === "fin_ar_invoice" || kind === "fin_ar_advance")
    .map(({ kind, docs }) =>
      tile(kind, { ...RECEIVE_KINDS[kind], label: kindLabel(SETTLED_DOC_TEXT[kind]), route: SETTLED_DOC_ROUTE[kind] }, docs, partners, "Customer", "diterima", today)
    );
}

/** Tiles above the Pengeluaran register, one per kind of document to pay. */
export async function payableTiles(today = todayIso()): Promise<QueueTileData[]> {
  const bills = await openPayablesNow();
  const partners = await partnersOf(bills.map((b) => b.supplierId));
  return (Object.keys(PAY_KINDS) as PaidDocKind[])
    .map((kind) => ({ kind, docs: bills.filter((b) => b.kind === kind).map((b) => ({ ...b, partnerId: b.supplierId })) }))
    .filter(({ kind, docs }) => docs.length || kind === "fin_ap_invoice" || kind === "fin_ap_advance")
    .map(({ kind, docs }) =>
      tile(kind, { ...PAY_KINDS[kind], label: kindLabel(PAID_DOC_TEXT[kind]), route: PAID_DOC_ROUTE[kind] }, docs, partners, "Partner", "dibayar", today)
    );
}

/** The register's words for a kind: the picker's short badge spelled out. */
const kindLabel = (text: string) => ({ "UM Perizinan": "Uang Muka Perizinan", "Inv. Perizinan": "Invoice Perizinan" })[text] ?? text;
