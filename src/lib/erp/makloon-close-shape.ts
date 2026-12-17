/**
 * The arithmetic of Penutupan HPP Makloon (Makloon-Plan.md step 5), pure and
 * client-safe: the close page previews with it, the close posts from it and the
 * stored close is read back into the same shape. It follows the artifact's
 * `figures`: per Kelompok HPP, WIP awal + pemakaian = tersedia; tersedia − WIP
 * akhir (typed) = bahan terpakai; BOP shared over the groups by quantity
 * produced; modal = terpakai + BOP, shared over the group's items by quantity
 * produced; per item, HPP = round(V tersedia × terjual ÷ Q tersedia), V whole
 * when all of it is sold (M16, M17).
 */

export type CloseGroupIn = { id: number; label: string; name: string; uomId: number; uom: string; active: boolean; wipOpen: number; issued: number };
export type CloseItemIn = { id: number; label: string; name: string; groupId: number; openQ: number; openV: number; prod: number; sold: number };
export type CloseCostIn = { costTypeId: number; label: string; name: string; amount: number };

export type CloseItemRow = CloseItemIn & { cost: number; avQ: number; avV: number; hpp: number; endQ: number; endV: number };
export type CloseGroupRow = {
  group: CloseGroupIn;
  wipOpen: number;
  issued: number;
  avail: number;
  used: number;
  wipEnd: number;
  /** A WIP Akhir was typed for it. */
  typed: boolean;
  q: number;
  bop: number;
  cost: number;
  openQ: number;
  openV: number;
  avQ: number;
  avV: number;
  sold: number;
  hpp: number;
  endQ: number;
  endV: number;
  items: CloseItemRow[];
};
export type CloseFigures = {
  rows: CloseGroupRow[];
  items: CloseItemRow[];
  costs: CloseCostIn[];
  bop: number;
  wipOpen: number;
  issued: number;
  avail: number;
  used: number;
  wipEnd: number;
  tq: number;
  cost: number;
  openV: number;
  sold: number;
  hpp: number;
  endQ: number;
  endV: number;
};

const EPS = 1e-9;
const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);
const qty6 = (n: number) => Math.round(n * 1e6) / 1e6;
/** Half up, away from zero, to whole rupiah (tax_concept.md §7). */
const rupiah = (n: number) => Math.sign(n) * Math.round(Math.abs(n));

/** Share `total` over rows by weight; the heaviest absorbs the remainder. */
export function shareByWeight<T>(total: number, rows: T[], w: (r: T) => number): number[] {
  const tw = sum(rows, w);
  if (!tw || !rows.length) return rows.map(() => 0);
  const out = rows.map((r) => Math.floor((total * w(r)) / tw));
  const big = rows.reduce((b, r, i) => (w(r) > w(rows[b]) ? i : b), 0);
  out[big] += total - sum(out, (x) => x);
  return out;
}

/** What a group with goods but no WIP Akhir typed is taken to have used: everything (the estimate of an open period). */
export function closeFigures(groups: CloseGroupIn[], items: CloseItemIn[], costs: CloseCostIn[], typed: Record<number, number | null | undefined> = {}): CloseFigures {
  const bop = sum(costs, (c) => c.amount);
  const all = groups.map((g) => {
    const its = items.filter((i) => i.groupId === g.id);
    const q = qty6(sum(its, (i) => i.prod));
    const avail = g.wipOpen + g.issued;
    const t = typed[g.id];
    const has = t != null && Number.isFinite(t);
    const used = !q ? 0 : has ? avail - Math.round(t as number) : avail;
    return { g, its, q, avail, used, has };
  });
  const bops = shareByWeight(bop, all, (r) => r.q);
  const rows: CloseGroupRow[] = all.map((r, k) => {
    const cost = r.used + bops[k];
    const shares = shareByWeight(cost, r.its, (i) => i.prod);
    const rowItems: CloseItemRow[] = r.its.map((i, j) => {
      const avQ = qty6(i.openQ + i.prod);
      const avV = i.openV + shares[j];
      const hpp = !i.sold ? 0 : Math.abs(i.sold - avQ) < EPS ? avV : avQ > EPS ? rupiah((avV * i.sold) / avQ) : 0;
      return { ...i, cost: shares[j], avQ, avV, hpp, endQ: qty6(avQ - i.sold), endV: avV - hpp };
    });
    const live = rowItems.filter((i) => i.openQ || i.prod || i.sold || i.openV);
    return {
      group: r.g,
      wipOpen: r.g.wipOpen,
      issued: r.g.issued,
      avail: r.avail,
      used: r.used,
      wipEnd: r.avail - r.used,
      typed: r.has,
      q: r.q,
      bop: bops[k],
      cost,
      openQ: qty6(sum(live, (i) => i.openQ)),
      openV: sum(live, (i) => i.openV),
      avQ: qty6(sum(live, (i) => i.avQ)),
      avV: sum(live, (i) => i.avV),
      sold: qty6(sum(live, (i) => i.sold)),
      hpp: sum(live, (i) => i.hpp),
      endQ: qty6(sum(live, (i) => i.endQ)),
      endV: sum(live, (i) => i.endV),
      items: live,
    };
  });
  const live = rows.filter((r) => r.group.active || r.avail || r.q || r.openQ || r.openV);
  const tot = (k: "wipOpen" | "issued" | "avail" | "used" | "wipEnd" | "q" | "cost" | "openV" | "sold" | "hpp" | "endQ" | "endV") => sum(live, (r) => r[k]);
  return {
    rows: live,
    items: live.flatMap((r) => r.items),
    costs: costs.filter((c) => c.amount),
    bop,
    wipOpen: tot("wipOpen"),
    issued: tot("issued"),
    avail: tot("avail"),
    used: tot("used"),
    wipEnd: tot("wipEnd"),
    tq: qty6(tot("q")),
    cost: tot("cost"),
    openV: tot("openV"),
    sold: qty6(tot("sold")),
    hpp: tot("hpp"),
    endQ: qty6(tot("endQ")),
    endV: tot("endV"),
  };
}

/** Why the typed WIP Akhir cannot close, per group id, or an empty object (M22). */
export function wipEndErrors(f: CloseFigures): Record<number, string> {
  const out: Record<number, string> = {};
  for (const r of f.rows) {
    if (!r.q || !r.avail) continue; // nothing to type: all of it carries, or there is none
    if (!r.typed) out[r.group.id] = "WIP Akhir wajib diisi (isi 0 bila seluruh bahan terpakai).";
    else if (r.wipEnd < 0) out[r.group.id] = "WIP Akhir tidak boleh negatif.";
    else if (r.wipEnd > r.avail) out[r.group.id] = "WIP Akhir melebihi bahan tersedia.";
  }
  return out;
}
