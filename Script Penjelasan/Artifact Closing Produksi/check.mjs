// Self-check of the simulation's arithmetic: shares add up, the journal balances, WIP foots.
import { readFileSync } from "node:fs";
import assert from "node:assert";
const src = readFileSync(new URL("closing.js", import.meta.url), "utf8");
const logic = src.slice(0, src.indexOf("// ================================================================ state")).replace(/^const (Dash|Idc|Mny|Badge) = .*$/gm, "");
const { figures, journalOf } = new Function(logic + "return { figures, journalOf };")();
for (const p of ["2026-10", "2026-11", "2026-12"]) {
  const f = figures(p, { posted: true, closed: {} }), j = journalOf(f);
  assert.equal(f.lines.reduce((a, l) => a + l.std, 0), f.S);
  assert.equal(f.lines.reduce((a, l) => a + l.variance, 0), f.V);
  assert.equal(j.reduce((a, l) => a + l.d - l.c, 0), 0);
  for (const l of f.lines) assert.equal(l.close, l.open + l.issued + l.std - l.out - l.scrap);
  for (const l of f.lines) {
    assert.equal(l.material + l.std, l.out); // HPP standar is the value the warehouse received
    assert.ok(Math.abs((l.hppAct - l.hppStd) * l.outQty - l.variance) < 0.01); // selisih × qty = varians
  }
  console.log(p, "S", f.S, "A", f.A, "V", f.V, f.lines.map((l) => `${l.id} std ${l.std} var ${l.variance} actual ${l.actual} close ${l.close} hpp ${l.hppStd.toFixed(2)} / ${l.hppAct.toFixed(2)}`).join(" | "));
}
console.log("ok");
