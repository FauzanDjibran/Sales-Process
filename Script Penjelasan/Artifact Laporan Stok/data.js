// Sample movements, run through the same rules as inventory.ts: every quantity row has a value twin,
// an issue releases round(V × q ÷ Q), and the issue that empties a pool releases V whole (P114).
export const TODAY = "2026-12-29";

export const ITEMS = [
  { id: 1, label: "BD-SRM30", name: "Serum Vitamin C 30 ml", uomLabel: "PCS" },
  { id: 2, label: "BD-SBN80", name: "Sabun Batang Zaitun 80 g", uomLabel: "PCS" },
  { id: 3, label: "BD-MSK10", name: "Sheet Mask Aloe isi 10", uomLabel: "BOX" },
  { id: 4, label: "BB-GLY", name: "Glycerin USP", uomLabel: "KG" },
  { id: 5, label: "BB-NIA", name: "Niacinamide", uomLabel: "KG" },
  { id: 6, label: "BK-BTL30", name: "Botol Kaca Pipet 30 ml", uomLabel: "PCS" },
];
export const WAREHOUSES = [
  { id: 1, label: "GD-BB", name: "Gudang Bahan" },
  { id: 2, label: "GD-FG", name: "Gudang Barang Jadi" },
  { id: 3, label: "GD-SBY", name: "Gudang Surabaya" },
  { id: 4, label: "GD-TRS", name: "Gudang Transit" },
];
const LOCS = { A1: ["A-01", "Rak Cairan"], B1: ["B-01", "Rak Serbuk"], C1: ["C-01", "Rak Kemasan"] };
const EXP = {
  "SRM-2610-01": "2028-10-31", "SRM-2612-01": "2028-12-31", "SBN-2610-01": "2028-04-30", "SBN-2612-02": "2028-06-30",
  "MSK-2611-01": "2027-11-30", "GLY-88120": "2028-09-30", "GLY-90417": "2028-12-15", "NIA-0455": "2028-08-31", "BTL-2610": null,
};
const DOCS = {
  RN: ["log_receipt_note", "Receipt Note"], SJ: ["log_delivery_note", "Delivery Note"], TSK: ["log_stock_transfer", "Transfer Kirim"],
  TST: ["log_stock_transfer_receipt", "Transfer Terima"], SA: ["log_stock_adjustment", "Stock Adjustment"], SIS: ["log_stock_issue", "Stock Issue"],
  QCI: ["log_qc_inspection", "QC Inspection"], SRV: ["log_stock_revaluation", "Stock Revaluation"],
};

// [date, document, lines]; a line is [item, warehouse, location, lot, qty, value?, status?].
// + with a value comes in at it; + without one comes in at what the line before it released; − leaves at the average; qty 0 changes value only.
const POSTINGS = [
  ["2026-10-06", "RN/2026/10/0001", [[4, 1, "A1", "GLY-88120", 200, 5700000], [5, 1, "B1", "NIA-0455", 40, 11200000]]],
  ["2026-10-12", "RN/2026/10/0002", [[1, 2, null, "SRM-2610-01", 1200, 50400000], [2, 2, null, "SBN-2610-01", 3000, 25500000]]],
  ["2026-10-20", "RN/2026/10/0003", [[6, 1, "C1", "BTL-2610", 5000, 16250000]]],
  ["2026-11-05", "SJ/2026/11/0001", [[1, 2, null, "SRM-2610-01", -350], [2, 2, null, "SBN-2610-01", -900]]],
  ["2026-11-17", "RN/2026/11/0001", [[3, 2, null, "MSK-2611-01", 400, 22000000]]],
  ["2026-11-24", "SJ/2026/11/0002", [[1, 2, null, "SRM-2610-01", -250], [3, 2, null, "MSK-2611-01", -60]]],
  ["2026-12-02", "RN/2026/12/0001", [[1, 2, null, "SRM-2612-01", 800, 35600000], [2, 2, null, "SBN-2612-02", 1500, 13125000]]],
  ["2026-12-04", "SJ/2026/12/0001", [[1, 2, null, "SRM-2610-01", -400], [2, 2, null, "SBN-2610-01", -1100]]],
  ["2026-12-08", "RN/2026/12/0002", [[4, 1, "A1", "GLY-90417", 150, 4650000]]],
  ["2026-12-09", "TSK/2026/12/0001", [[1, 2, null, "SRM-2610-01", -200], [1, 4, null, "SRM-2610-01", 200], [1, 2, null, "SRM-2612-01", -100], [1, 4, null, "SRM-2612-01", 100], [2, 2, null, "SBN-2610-01", -600], [2, 4, null, "SBN-2610-01", 600]]],
  ["2026-12-11", "TST/2026/12/0001", [[1, 4, null, "SRM-2610-01", -200], [1, 3, null, "SRM-2610-01", 200], [1, 4, null, "SRM-2612-01", -100], [1, 3, null, "SRM-2612-01", 100], [2, 4, null, "SBN-2610-01", -500], [2, 3, null, "SBN-2610-01", 500]]],
  ["2026-12-14", "SIS/2026/12/0001", [[1, 2, null, "SRM-2612-01", -10], [4, 1, "A1", "GLY-88120", -2.5]]],
  ["2026-12-15", "QCI/2026/12/0001", [[2, 2, null, "SBN-2612-02", -120], [2, 2, null, "SBN-2612-02", 120, null, "Karantina"]]],
  ["2026-12-16", "SJ/2026/12/0002", [[1, 3, null, "SRM-2610-01", -150], [2, 3, null, "SBN-2610-01", -300], [3, 2, null, "MSK-2611-01", -120]]],
  ["2026-12-18", "SA/2026/12/0001", [[6, 1, "C1", "BTL-2610", -35], [4, 1, "A1", "GLY-88120", 0.75, "avg"]]],
  ["2026-12-21", "SRV/2026/12/0001", [[4, null, null, null, 0, 348000], [3, null, null, null, 0, -550000]]],
  ["2026-12-23", "SJ/2026/12/0003", [[1, 2, null, "SRM-2612-01", -260], [2, 2, null, "SBN-2612-02", -480]]],
  ["2026-12-28", "RN/2026/12/0003", [[3, 2, null, "MSK-2611-01", 200, 11300000]]],
];

export const STOCK = [];
export const VALUE = [];
{
  const pool = new Map(), seq = {};
  const next = (series, date) => {
    const k = `${series}/${date.slice(0, 4)}/${date.slice(5, 7)}`;
    seq[k] = (seq[k] ?? 0) + 1;
    return `${k}/${String(seq[k]).padStart(4, "0")}`;
  };
  POSTINGS.forEach(([date, no, lines], d) => {
    const [table, docName] = DOCS[no.split("/")[0]];
    const source = { table, id: d + 1, no, docName };
    const valueNo = next("MN", date);
    const stockNo = lines.some((l) => l[4]) ? next("MS", date) : null;
    let released = 0;
    lines.forEach(([itemId, warehouseId, loc, lot, qty, given, status = "Tersedia"], i) => {
      const p = pool.get(itemId) ?? { q: 0, v: 0 };
      let change;
      if (qty < 0) released = -(change = -(p.q + qty === 0 ? p.v : Math.round((p.v * -qty) / p.q)));
      else change = given === "avg" ? Math.round((p.v * qty) / p.q) : (given ?? released);
      pool.set(itemId, { q: p.q + qty, v: p.v + change });
      const at = { id: STOCK.length + VALUE.length + 1, date, lineNo: i + 1, source, itemId };
      if (qty) {
        const [locationLabel, locationName] = loc ? LOCS[loc] : [null, null];
        STOCK.push({ ...at, ledgerNo: stockNo, warehouseId, locationLabel, locationName, lotNo: lot, expiry: EXP[lot], statusName: status, change: qty });
      }
      VALUE.push({ ...at, ledgerNo: valueNo, qtyChange: qty, valueChange: change });
    });
  });
}

const sum = (rows, f) => Math.round(rows.reduce((s, r) => s + f(r), 0) * 1e6) / 1e6;
const itemBy = new Map(ITEMS.map((i) => [i.id, i])), whBy = new Map(WAREHOUSES.map((w) => [w.id, w]));
const keep = (r, itemIds, warehouseIds = [], lots = []) =>
  (!itemIds.length || itemIds.includes(r.itemId)) && (!warehouseIds.length || warehouseIds.includes(r.warehouseId)) &&
  (!lots.length || lots.some((l) => l.toUpperCase() === r.lotNo.toUpperCase()));
const groups = (rows, key) => [...Map.groupBy(rows, key).values()];
const byLabel = (a, b) => a.item.label.localeCompare(b.item.label) || (a.warehouse?.label ?? "").localeCompare(b.warehouse?.label ?? "");

export function stockCards(itemIds, warehouseIds, range, lots) {
  return groups(STOCK.filter((r) => r.date <= range.to && keep(r, itemIds, warehouseIds, lots)), (r) => `${r.itemId}:${r.warehouseId}`)
    .map((rows) => {
      const within = rows.filter((r) => r.date >= range.from);
      const opening = sum(rows.filter((r) => r.date < range.from), (r) => r.change);
      const totalIn = sum(within, (r) => Math.max(r.change, 0)), totalOut = sum(within, (r) => Math.max(-r.change, 0));
      return { item: itemBy.get(rows[0].itemId), warehouse: whBy.get(rows[0].warehouseId), opening, totalIn, totalOut, closing: sum(rows, (r) => r.change), entryCount: within.length };
    })
    .filter((c) => c.opening || c.entryCount)
    .sort(byLabel);
}

export function stockEntries({ itemIds, warehouseIds }, from, to, lots) {
  return STOCK.filter((r) => r.date >= from && r.date <= to && keep(r, itemIds, warehouseIds, lots))
    .map((r) => ({ ...r, itemLabel: itemBy.get(r.itemId).label, warehouseLabel: whBy.get(r.warehouseId).label }));
}

export function stockPositions(asOf, itemIds, warehouseIds) {
  const live = groups(STOCK.filter((r) => r.date <= asOf && keep(r, itemIds, warehouseIds)), (r) => [r.itemId, r.warehouseId, r.locationLabel, r.lotNo, r.statusName].join("|"))
    .map((rows) => ({ ...rows[0], qty: sum(rows, (r) => r.change) })).filter((b) => b.qty);
  return groups(live, (b) => `${b.itemId}:${b.warehouseId}`)
    .map((lots) => ({ item: itemBy.get(lots[0].itemId), warehouse: whBy.get(lots[0].warehouseId), qty: sum(lots, (l) => l.qty), lots: lots.sort((a, b) => (a.expiry ?? "9999").localeCompare(b.expiry ?? "9999")) }))
    .sort(byLabel);
}

export function valueCards(itemIds, range) {
  return groups(VALUE.filter((r) => r.date <= range.to && keep(r, itemIds)), (r) => r.itemId)
    .map((rows) => {
      const before = rows.filter((r) => r.date < range.from), within = rows.filter((r) => r.date >= range.from);
      return {
        item: itemBy.get(rows[0].itemId),
        openingQty: sum(before, (r) => r.qtyChange), openingValue: sum(before, (r) => r.valueChange),
        // By the value's own sign: a revaluation has no quantity to go by.
        valueIn: sum(within, (r) => Math.max(r.valueChange, 0)), valueOut: sum(within, (r) => Math.max(-r.valueChange, 0)),
        closingQty: sum(rows, (r) => r.qtyChange), closingValue: sum(rows, (r) => r.valueChange), entryCount: within.length,
      };
    })
    .sort(byLabel);
}

export const valueEntries = (itemId, from, to) => VALUE.filter((r) => r.itemId === itemId && r.date >= from && r.date <= to);

export const valueRows = (asOf, itemIds) =>
  valueCards(itemIds, { from: asOf, to: asOf }).filter((c) => c.closingQty || c.closingValue)
    .map((c) => ({ itemId: c.item.id, itemLabel: c.item.label, itemName: c.item.name, uomLabel: c.item.uomLabel, qty: c.closingQty, value: c.closingValue, average: c.closingQty ? c.closingValue / c.closingQty : 0 }));
