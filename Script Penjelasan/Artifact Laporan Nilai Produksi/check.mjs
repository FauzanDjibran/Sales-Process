// `node check.mjs`: the three reports must tell the same story in different cuts.
import assert from "node:assert/strict";
import { LEDGER, PARTAI, TODAY, UNITS, partaiCards, qtyCards, qtyEntries, traceOf, valueCards, wipRows } from "./data.js";
const none = { unitIds: [], itemIds: [], partaiIds: [], lotIds: [] }, add = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
const range = { from: "2026-12-01", to: TODAY };
const held = wipRows(TODAY, none), total = add(held, (r) => r.value);
assert(held.every((r) => r.qty > 0 && r.value >= 0));
// Value held = came in + Unit rates − what left.
const came = add(LEDGER.filter((r) => r.movement === "Issued"), (r) => r.value), left = -add(LEDGER.filter((r) => r.movement === "Released"), (r) => r.value);
const cost = add(LEDGER.filter((r) => ["Consumed", "Produced"].includes(r.movement)), (r) => r.value);
assert.equal(total, came + cost - left);
const cards = valueCards(none, range);
assert.equal(add(cards, (c) => c.closingValue), total);
for (const c of cards) {
  assert.equal(c.openingValue + c.valueIn - c.valueOut, c.closingValue, c.no);
  if (c.closingValue) assert.equal(c.openingQty + add(c.rows, (e) => e.qty), add(held.filter((h) => h.lotNo === c.no), (h) => h.qty), c.no);
}
for (const p of partaiCards({ partaiIds: PARTAI.map((x) => x.id) }, range)) {
  assert.equal(p.inValue + p.cost - p.rejectValue, p.resultValue, p.no);
  if (p.running) assert.equal(p.rows.at(-1).v, add(held.filter((r) => r.partai?.id === p.id), (r) => r.value));
  else assert.deepEqual([p.rows.at(-1).q, p.rows.at(-1).v], [0, 0], p.no);
  console.log(p.no, p.running ? "jalan" : "selesai", "masuk", p.inQty, p.inValue, "biaya", p.cost, "reject", p.rejectValue, "hasil", p.resultQty, "HPP", Math.round(p.resultValue / p.resultQty), "baris", p.rows.length);
}
const every = wipRows(TODAY, none, true);
for (const kind of ["unit", "item", "lot"]) for (const c of qtyCards(kind, none, range)) for (const x of c.figures) {
  const now = add(every.filter((h) => h.item.uomLabel === x.uomLabel && (kind === "unit" ? h.unit.id : kind === "item" ? h.item.id : h.lotNo) === (kind === "lot" ? c.label : c.id)), (h) => h.qty);
  assert.equal(x.closing, now, c.label);
  if (kind === "unit") assert.equal(x.opening + x.totalIn - x.totalOut, x.closing, c.label);
  assert.equal(x.opening + add(qtyEntries(kind, c.id, none, range.from, range.to).filter((e) => e.uomLabel === x.uomLabel), (e) => e.qty), x.closing);
}
const back = traceOf("PCK-191226-002").backward;
assert(back.some((n) => n.lotNo === "STK-0002" && n.origin), "a kotak goes back to what the warehouse sent");
assert(traceOf("STK-0002").forward.some((n) => n.now.sent.length));
console.log("OK", LEDGER.length, "baris,", held.length, "saldo, nilai", total, "tgl akhir", LEDGER.at(-1).date, UNITS.length);
