// The four reports on the application's own shell, filter, blocks and tables; page.tsx of
// inventory/report/[report] is what this file stands in for.
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "@/components/shell/app-shell";
import { ToastProvider } from "@/components/ui/toast";
import { ReportView } from "@/components/report/report-view";
import { StockReportParams } from "@/components/report/stock-report-params";
import { StockBalanceBody } from "@/components/report/stock-card-reports";
import { ValuationBody } from "@/components/report/stock-reports";
import { MODULES, appOfModule } from "@/lib/erp/nav";
import { reportBySlug, reportHref } from "@/lib/erp/reports";
import { formatDate } from "@/lib/format";
import { Nav } from "./stubs.jsx";
import { StockLedgerBody, StockLotsByWarehouse } from "./stock-cards.jsx";
import { ValuationCardsBody, ValuationParams } from "./valuation-card.jsx";
import { ITEMS, TODAY, WAREHOUSES, stockCards, stockPositions, valueCards, valueRows } from "./data.js";

const options = (rows) => rows.map((r) => ({ id: r.id, code: r.label, label: r.label, name: r.name, status: "Active" }));
const SLUGS = ["stock-ledger", "stock-balance", "stock-valuation-ledger", "stock-valuation"];
const urlOf = (hash) => reportHref(SLUGS.includes(hash) ? hash : SLUGS[0]);
const ids = (v) => (v ?? "").split(",").map(Number).filter(Boolean);
const slugOf = (url) => url.split("?")[0].split("/").pop();

function Report({ url }) {
  const slug = slugOf(url);
  const query = Object.fromEntries(new URLSearchParams(url.split("?")[1]));
  const report = reportBySlug(slug);
  const itemIds = ids(query.items), warehouseIds = ids(query.warehouses);
  const lotNos = (query.lots ?? "").split(",").map((l) => l.trim()).filter(Boolean);
  const range = { from: query.from || `${TODAY.slice(0, 8)}01`, to: query.to || TODAY };
  const asOf = query.asOf || TODAY;
  const groupBy = query.group === "warehouse" ? "warehouse" : "item";
  const showLots = query.showLots === "1";
  const runAt = `${TODAY}T03:15:00.000Z`;
  const all = !itemIds.length;

  if (slug === "stock-ledger" || slug === "stock-balance") {
    const ledger = slug === "stock-ledger";
    const filter = (
      <StockReportParams
        slug={slug} items={options(ITEMS)} warehouses={options(WAREHOUSES)} grouped itemIds={itemIds} warehouseIds={warehouseIds}
        lots={ledger ? lotNos.join(", ") : null} showLots={ledger ? null : showLots} groupBy={groupBy}
        groupHrefs={{ item: reportHref(slug, { ...query, group: "item" }), warehouse: reportHref(slug, { ...query, group: "warehouse" }) }}
        mode={ledger ? "period" : "asof"} asOf={asOf} from={range.from} to={range.to} itemRequired={false}
      />
    );
    return ledger ? (
      <ReportView report={report} filter={filter} runAt={runAt} footnote={<>Jumlah dalam satuan dasar barang. Saldo berjalan per barang, menurut tanggal lalu urutan posting, dari saldo awal sebelum {formatDate(range.from)}; pindah antar gudang terhitung sebagai Masuk dan Keluar.</>}>
        <StockLedgerBody cards={stockCards(itemIds, warehouseIds, range, lotNos)} groupBy={groupBy} range={range} warehouseIds={warehouseIds} lotNos={lotNos} />
      </ReportView>
    ) : (
      <ReportView report={report} filter={filter} runAt={runAt} footnote={<>Saldo per {formatDate(asOf)} dari Kartu Stok, dalam satuan dasar barang.</>}>
        {showLots && groupBy === "warehouse" ? (
          <StockLotsByWarehouse positions={stockPositions(asOf, itemIds, warehouseIds)} asOf={asOf} />
        ) : (
          <StockBalanceBody positions={stockPositions(asOf, itemIds, warehouseIds)} groupBy={groupBy} showLots={showLots} asOf={asOf} />
        )}
      </ReportView>
    );
  }

  const filter = <ValuationParams slug={slug} items={options(ITEMS)} itemIds={itemIds} asOf={asOf} range={range} />;
  // Every sample movement is journalled, so the General Ledger stands at the books' own total.
  const glAt = (day) => valueCards([], { from: day, to: day }).reduce((s, c) => s + c.closingValue, 0);
  if (slug === "stock-valuation-ledger") {
    return (
      <ReportView report={report} filter={filter} runAt={runAt} footnote={<>Nilai rata-rata bergerak per barang untuk seluruh gudang; barang keluar dilepas sebesar nilai × qty ÷ jumlah, dibulatkan ke rupiah. Pindah gudang dan pindah status terhitung sebagai Masuk dan Keluar dengan nilai yang sama.</>}>
        <ValuationCardsBody cards={valueCards(itemIds, range)} range={range} gl={all ? glAt(range.to) : null} />
      </ReportView>
    );
  }
  return (
    <ReportView report={report} filter={filter} runAt={runAt} footnote={<>Nilai per {formatDate(asOf)} dari Kartu Nilai Persediaan.</>}>
      <ValuationBody rows={valueRows(asOf, itemIds)} gl={all ? { ok: true, label: "3 account Persediaan", balance: glAt(asOf) } : { ok: false, missing: "Pencocokan dengan Buku Besar hanya untuk seluruh barang." }} reconciles />
    </ReportView>
  );
}

const modules = MODULES.filter((m) => appOfModule(m.key) === "erp" && !m.hidden);

function App({ first }) {
  const [url, setUrl] = useState(first);
  const go = useCallback((next) => {
    setUrl(next);
    location.hash = slugOf(next);
  }, []);
  useEffect(() => {
    // Kept over a republish; the hash alone names only the report.
    window.claude?.hot?.snapshot(() => ({ url }));
    const onHash = () => setUrl((u) => (slugOf(u) === location.hash.slice(1) ? u : urlOf(location.hash.slice(1))));
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, [url]);
  return (
    <Nav.Provider value={{ url, go }}>
      <ToastProvider>
        <AppShell app="erp" canSwitch={false} user={{ name: "Administrator", initials: "AD", email: "Data contoh", roles: ["Administrator"] }} modules={modules}>
          <Report key={url} url={url} />
        </AppShell>
      </ToastProvider>
    </Nav.Provider>
  );
}

const start = (data) => createRoot(document.getElementById("root")).render(<App first={data?.url ?? urlOf(location.hash.slice(1))} />);
if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start();
