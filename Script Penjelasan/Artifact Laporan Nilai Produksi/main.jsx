// The three value reports of the Produksi application on its own shell, filters, blocks and tables. The menu
// group and the catalogue entries added here are what nav.ts and reports.ts will gain when they are built.
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "@/components/shell/app-shell";
import { ToastProvider } from "@/components/ui/toast";
import { ProductionCardParams, TraceParams, WipBalanceParams } from "@/components/report/production-report-params";
import { ProductionCardBody, WipBalanceBody } from "@/components/report/production-card-reports";
import { TraceBody } from "@/components/report/production-reports";
import { ReportNeedsSubject, ReportView } from "@/components/report/report-view";
import { MODULES, appOfModule } from "@/lib/erp/nav";
import { reportBySlug } from "@/lib/erp/reports";
import { formatDate } from "@/lib/format";
import { Nav } from "./stubs.jsx";
import { Guide } from "./guide.jsx";
import { PairToggle } from "./shared.jsx";
import { PartaiCardBody, PartaiCardParams } from "./partai-card.jsx";
import { ProductionValueCardBody, ProductionValueCardParams, WipValueBody } from "./value-reports.jsx";
import { ITEMS, LOTS, PARTAI, TODAY, UNITS, partaiCards, qtyCards, traceOf, valueCards, wipRows } from "./data.js";

const NEW = [
  { slug: "partai-card", name: "Kartu Partai", icon: "book", desc: "History, biaya dan HPP setiap partai." },
  { slug: "production-value-card", name: "Kartu Nilai Produksi", icon: "trend", desc: "Mutasi nilai setiap No. Stok." },
  { slug: "wip-value", name: "Saldo Nilai Produksi", icon: "layers", desc: "Jumlah dan nilai barang di produksi pada satu tanggal." },
];
const QTY = ["wip-balance", "production-card", "trace"], GUIDE = "panduan";
const reports = MODULES.find((m) => m.key === "production-report");
reports.groups[0].name = "Laporan Jumlah";
reports.groups.push({ key: "production-report-value", name: "Laporan Nilai", entities: NEW.map((r) => ({ ...r, key: r.slug, slug: `report/${r.slug}` })) });
reports.groups.unshift({ key: "guide", name: "Panduan", entities: [{ key: GUIDE, slug: `report/${GUIDE}`, name: "Panduan Laporan", icon: "book", desc: "Laporan mana untuk pertanyaan apa." }] });

const options = (rows) => rows.map((r) => ({ id: r.id, label: r.label ?? r.no, name: r.name ?? "", active: true }));
const hrefOf = (slug, q = {}) => { const s = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== null && v !== undefined && v !== "")).toString(); return `/production/report/${slug}${s ? `?${s}` : ""}`; };
const slugOf = (url) => url.split("?")[0].split("/").pop();
const urlOf = (hash) => hrefOf([GUIDE, ...QTY, ...NEW.map((r) => r.slug)].includes(hash) ? hash : GUIDE);
const ids = (v) => (v ?? "").split(",").map(Number).filter(Boolean);

function Report({ url }) {
  const slug = slugOf(url), query = Object.fromEntries(new URLSearchParams(url.split("?")[1]));
  const report = reportBySlug(slug) ?? { ...NEW.find((r) => r.slug === slug), module: "production" };
  const runAt = `${TODAY}T03:15:00.000Z`, month = `${TODAY.slice(0, 8)}01`;
  const unitIds = ids(query.units), itemIds = ids(query.items), partaiIds = ids(query.partai);
  const groupBy = query.group === "item" ? "item" : "unit";
  const groupHrefs = (more = {}) => ({ unit: hrefOf(slug, { ...query, ...more, group: "unit" }), item: hrefOf(slug, { ...query, ...more, group: "item" }) });

  // The same run on the other side of the pair.
  const pair = (side, to, q) => ({ value: side, qtyHref: hrefOf(side === "qty" ? slug : to, { ...q, pair: 1 }), valueHref: hrefOf(side === "value" ? slug : to, { ...q, pair: 1 }) });

  if (slug === GUIDE) return <Guide />;
  if (slug === "trace") {
    const no = query.q ?? "PCK-191226-002", trace = traceOf(no);
    return (
      <ReportView report={report} runAt={runAt} filter={<TraceParams query={no} />} footnote={<>Dibaca dari silsilah No. Stok; jumlah tiap langkah dari buku produksi.</>}>
        {trace ? <TraceBody report={trace} /> : <ReportNeedsSubject icon="tree" title="No. Stok tidak ditemukan" body={`Tidak ada No. Stok ${no}.`} />}
      </ReportView>
    );
  }
  if (slug === "partai-card") {
    const range = { from: query.from || month, to: query.to || TODAY };
    return (
      <ReportView
        report={report} runAt={runAt}
        filter={<PartaiCardParams partai={options(PARTAI)} partaiIds={partaiIds} range={range} />}
        footnote={<>Partai yang bergerak pada rentang ini, dengan history sejak lahir sampai {formatDate(range.to)}. Biaya memakai rate standar. Susut dan BJL mengurangi qty tanpa mengurangi nilai, jadi HPP naik; perpindahan yang tidak mengubah qty dan nilai tidak ditampilkan. HPP partai Lanjutan dihitung sampai barang masuk Packing, partai Persiapan sampai dilebur di Mixing.</>}
      >
        <PartaiCardBody cards={partaiCards({ partaiIds }, range)} range={range} />
      </ReportView>
    );
  }
  if (slug === "wip-value" || slug === "wip-balance") {
    const value = slug === "wip-value";
    const asOf = query.asOf || TODAY, f = { unitIds, itemIds, partaiIds, auxiliary: query.aux === "1" };
    return (
      <ReportView
        report={report} runAt={runAt}
        filter={<><PairToggle {...pair(value ? "value" : "qty", value ? "wip-balance" : "wip-value", query)} /><WipBalanceParams groupBy={groupBy} groupHrefs={groupHrefs()} units={options(UNITS)} items={options(ITEMS)} partai={options(PARTAI)} initial={f} asOf={asOf} /></>}
        footnote={!value ? <>Saldo per {formatDate(asOf)} dari buku produksi; jumlah dalam satuan dasar barang. Barang Dalam Perjalanan dihitung di unit pengirim.</> : <>Saldo per {formatDate(asOf)} dari buku produksi. Nilai WIP adalah nilai bahan ditambah rate standar setiap Unit yang sudah dilewati. BJL bernilai nol tidak ditampilkan.</>}
      >
        {value ? <WipValueBody rows={wipRows(asOf, f)} groupBy={groupBy} asOf={asOf} /> : <WipBalanceBody rows={wipRows(asOf, f, true)} groupBy={groupBy} asOf={asOf} />}
      </ReportView>
    );
  }
  const typed = (query.lots ?? "").split(",").filter(Boolean), lots = [...LOTS.values()].filter((l) => typed.includes(l.no));
  // A chosen No. Stok reads its whole life unless the filter says otherwise.
  const range = { from: query.from || lots.map((l) => l.first).sort()[0] || month, to: query.to || TODAY };
  const shared = { items: query.items, lots: query.lots, from: query.from, to: query.to };
  if (slug === "production-card") {
    const kind = typed.length ? "lot" : groupBy, f = { unitIds, itemIds, lotIds: lots.map((l) => l.id) };
    return (
      <ReportView
        report={report} runAt={runAt}
        filter={<><PairToggle {...pair("qty", "production-value-card", shared)} /><ProductionCardParams groupBy={groupBy} groupHrefs={groupHrefs({ lots: undefined })} units={options(UNITS)} items={options(ITEMS)} initial={{ unitIds, itemIds }} lots={lots.map((l) => l.no)} from={range.from} to={range.to} /></>}
        footnote={<>Jumlah dalam satuan dasar barang. Masuk dan Keluar hanya yang melintasi batas unit; perpindahan tahap terbaca di kolom tahapnya. Bahan penolong tidak ikut jumlah unit.</>}
      >
        <ProductionCardBody cards={qtyCards(kind, f, range)} truncated={false} kind={kind} filter={f} range={range} />
      </ReportView>
    );
  }
  return (
    <ReportView
      report={report} runAt={runAt}
      filter={<><PairToggle {...pair("value", "production-card", shared)} /><ProductionValueCardParams items={options(ITEMS)} itemIds={itemIds} lots={lots.map((l) => l.no)} range={range} /></>}
      footnote={<>Satu kartu per No. Stok; angka kecil adalah qty. Pindah tahap dan pindah unit tidak mengubah nilai, jadi tidak ditampilkan. BJL bernilai nol tidak ikut, kecuali nomornya dicari.</>}
    >
      <ProductionValueCardBody cards={valueCards({ itemIds, lotIds: lots.map((l) => l.id) }, range)} range={range} />
    </ReportView>
  );
}

const modules = MODULES.filter((m) => appOfModule(m.key) === "production" && !m.hidden);

function App({ first }) {
  const [url, setUrl] = useState(first);
  const go = useCallback((next) => {
    setUrl(next);
    location.hash = slugOf(next);
  }, []);
  useEffect(() => {
    // Kept over a new version; the hash alone names only the report.
    window.claude?.hot?.snapshot(() => ({ url }));
    const onHash = () => setUrl((u) => (slugOf(u) === location.hash.slice(1) ? u : urlOf(location.hash.slice(1))));
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, [url]);
  return (
    <Nav.Provider value={{ url, go }}>
      <ToastProvider>
        <AppShell app="production" canSwitch={false} user={{ name: "Administrator", initials: "AD", email: "Data contoh", roles: ["Administrator"] }} modules={modules}>
          <Report key={url} url={url} />
        </AppShell>
      </ToastProvider>
    </Nav.Provider>
  );
}

const start = (data) => createRoot(document.getElementById("root")).render(<App first={data?.url ?? urlOf(location.hash.slice(1))} />);
if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start();
