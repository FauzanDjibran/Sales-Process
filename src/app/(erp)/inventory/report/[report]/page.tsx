import { notFound } from "next/navigation";
import { ReportView } from "@/components/report/report-view";
import { StockReportParams } from "@/components/report/stock-report-params";
import { StockBalanceBody, StockLedgerBody } from "@/components/report/stock-card-reports";
import { Mismatch, ValuationBody, type InventoryGl } from "@/components/report/stock-reports";
import { ValuationLedgerBody } from "@/components/report/valuation-card-report";
import { requirePermission } from "@/lib/erp/auth";
import { inventoryAccountIds } from "@/lib/erp/item-account";
import { closingBalances } from "@/lib/erp/ledger";
import type { PeriodRange } from "@/lib/erp/period";
import { reportBySlug, reportHref } from "@/lib/erp/reports";
import {
  stockBalanceReport,
  stockBooksReconcile,
  stockItemOptions,
  stockLedgerReport,
  stockWarehouseOptions,
  valuationLedgerReport,
  valuationReport,
  type StockGroupBy,
} from "@/lib/erp/stock-report";
import { fallbackAccounts } from "@/lib/erp/system-settings";
import { formatDate } from "@/lib/format";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Every Report View in the Persediaan module (P120), driven by the catalogue
 * like Finance's and Accounting's: Kartu Stok and Kartu Nilai Persediaan over a
 * period, Saldo Stok and Nilai Persediaan as of a date. Parameters come from
 * the query string; the figures are read from the stock ledgers. Kartu Stok and
 * Saldo Stok take sets of items and warehouses (`items=1,4`, `warehouses=2`)
 * and a grouping (`group=item|warehouse`), Kartu Stok also lot numbers (`lots=`),
 * Saldo Stok its lots (`showLots=1`); the valuation reports items only.
 */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ report: string }>;
  searchParams: Promise<{ items?: string; warehouses?: string; group?: string; lots?: string; showLots?: string; asOf?: string; from?: string; to?: string }>;
}) {
  const { report: slug } = await params;
  const report = reportBySlug(slug);
  if (!report || report.module !== "inventory") notFound();
  await requirePermission(report.permission, reportHref(slug));

  const query = await searchParams;
  const itemIds = idList(query.items);
  const warehouseIds = idList(query.warehouses);
  const lotNos = [...new Set((query.lots ?? "").split(",").map((l) => l.trim()).filter(Boolean))];
  const groupBy: StockGroupBy = query.group === "warehouse" ? "warehouse" : "item";
  const showLots = query.showLots === "1";
  const range = resolveRange(query.from, query.to);
  const asOf = isDate(query.asOf) ? query.asOf : new Date().toISOString().slice(0, 10);
  const runAt = new Date().toISOString();
  // The valuation pool is the item's, over every warehouse: no warehouse filter and no grouping.
  const grouped = report.key === "stock_ledger" || report.key === "stock_balance";
  const [items, warehouses] = await Promise.all([stockItemOptions(), grouped ? stockWarehouseOptions() : null]);
  // Each run is keyed on its URL, so its blocks start folded afresh.
  const runKey = JSON.stringify(query);

  const filter = (
    <StockReportParams
      key={runKey}
      slug={slug}
      items={items}
      warehouses={warehouses}
      grouped={grouped}
      itemIds={itemIds}
      warehouseIds={warehouseIds}
      lots={report.key === "stock_ledger" ? lotNos.join(", ") : null}
      showLots={report.key === "stock_balance" ? showLots : null}
      groupBy={groupBy}
      groupHrefs={{ item: reportHref(slug, { ...query, group: "item" }), warehouse: reportHref(slug, { ...query, group: "warehouse" }) }}
      mode={report.params === "stock-asof" ? "asof" : "period"}
      asOf={asOf}
      from={range.from}
      to={range.to}
    />
  );
  if (report.key === "stock_ledger") {
    const [cards, reconciles] = await Promise.all([stockLedgerReport(itemIds, warehouseIds, range, lotNos), stockBooksReconcile(itemIds)]);
    return (
      <ReportView
        report={report}
        filter={filter}
        runAt={runAt}
        footnote={
          <>
            Jumlah dalam satuan dasar barang. Saldo berjalan per barang, menurut tanggal lalu urutan posting, dari saldo awal sebelum {formatDate(range.from)}; pindah antar gudang terhitung sebagai Masuk dan Keluar.
          </>
        }
      >
        <StockLedgerBody key={runKey} cards={cards} groupBy={groupBy} range={range} warehouseIds={warehouseIds} lotNos={lotNos} />
        <Mismatch show={!reconciles} />
      </ReportView>
    );
  }

  if (report.key === "stock_valuation_ledger") {
    const [cards, reconciles, { gl, note }] = await Promise.all([valuationLedgerReport(itemIds, range), stockBooksReconcile(itemIds), inventoryGl(range.to, itemIds)]);
    return (
      <ReportView
        report={report}
        filter={filter}
        runAt={runAt}
        footnote={<>Nilai rata-rata bergerak per barang untuk seluruh gudang; barang keluar dilepas sebesar nilai × qty ÷ jumlah, dibulatkan ke rupiah. Pindah gudang dan pindah status terhitung sebagai Masuk dan Keluar dengan nilai yang sama.{note}</>}
      >
        <ValuationLedgerBody key={runKey} cards={cards} range={range} gl={gl} />
        <Mismatch show={!reconciles} />
      </ReportView>
    );
  }

  if (report.key === "stock_balance") {
    const [positions, reconciles] = await Promise.all([stockBalanceReport(asOf, itemIds, warehouseIds), stockBooksReconcile(itemIds)]);
    return (
      <ReportView report={report} filter={filter} runAt={runAt} footnote={<>Saldo per {formatDate(asOf)} dari Kartu Stok, dalam satuan dasar barang.</>}>
        <StockBalanceBody key={runKey} positions={positions} groupBy={groupBy} showLots={showLots} asOf={asOf} />
        <Mismatch show={!reconciles} />
      </ReportView>
    );
  }

  const [rows, reconciles, { gl, note }] = await Promise.all([valuationReport(asOf, itemIds), stockBooksReconcile(itemIds), inventoryGl(asOf, itemIds)]);
  return (
    <ReportView
      report={report}
      filter={filter}
      runAt={runAt}
      footnote={<>Nilai per {formatDate(asOf)} dari Kartu Nilai Persediaan.{note}</>}
    >
      <ValuationBody rows={rows} gl={gl} reconciles={reconciles} />
    </ReportView>
  );
}

/**
 * What every Persediaan account holds in the General Ledger on a day, to strike
 * the pools against: an item posts to its Kategori Item's, else to Account
 * Mapping's (P122). Only for every item, since an account is not one item's.
 */
async function inventoryGl(day: string, itemIds: number[]): Promise<{ gl: InventoryGl; note: string }> {
  if (itemIds.length) return { gl: { ok: false, missing: "Pencocokan dengan Buku Besar hanya untuk seluruh barang." }, note: "" };
  const ids = await inventoryAccountIds((await fallbackAccounts(["inventory_account"] as const)).inventory_account);
  if (!ids.length) return { gl: { ok: false, missing: "Account Persediaan belum diatur di Account Mapping atau Account Kategori Item." }, note: "" };
  const [balances, named] = await Promise.all([
    closingBalances(day),
    prisma.accAccount.findMany({ where: { id: { in: ids } }, orderBy: { account_label: "asc" }, select: { account_label: true, account_name: true } }),
  ]);
  // Added in cents: a sum over several accounts must not drift into a false difference.
  const cents = balances.filter((b) => ids.includes(b.accountId)).reduce((sum, b) => sum + Math.round(b.balance * 100), 0);
  return {
    gl: { ok: true, label: named.length === 1 ? named[0].account_label : `${named.length} account Persediaan`, balance: cents / 100 },
    note:
      " Stok yang diinjeksi tidak berjurnal, jadi selisih dengan Buku Besar sebesar nilainya adalah wajar." +
      (named.length > 1 ? ` Account Buku Besar: ${named.map((a) => `${a.account_label} ${a.account_name}`).join(", ")}.` : ""),
  };
}

function resolveRange(from?: string, to?: string): PeriodRange {
  const today = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const start = isDate(from) ? from : iso(monthStart);
  const end = isDate(to) ? to : iso(today);
  return start <= end ? { from: start, to: end } : { from: end, to: start };
}

function isDate(value: string | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));
}

/** `1,4,9` → [1, 4, 9]; anything that is not a positive whole number is dropped. */
function idList(value: string | undefined): number[] {
  return [...new Set((value ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}
