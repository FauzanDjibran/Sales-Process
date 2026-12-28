import { shareByWeight } from "./production-execution";

/**
 * The arithmetic of Penutupan Biaya Produksi (Closing-Produksi-Plan.md §4–§6), pure and client-safe:
 * the projection of an open period and the close itself read the same figures. Money is rupiah.
 */

/** What one Line's books say of a period; `lineId` null: cost or value whose Line is not known. */
export type CloseLineIn = {
  lineId: number | null;
  label: string;
  name: string;
  /** Bahan ke Produksi sent (Stock Issue), and bahan penolong its documents used. */
  issued: number;
  aux: number;
  /** Standard cost its Units charged. */
  standard: number;
  /** Value no output received, and goods sent back by BSTB Pengeluaran. */
  scrap: number;
  returned: number;
  /** Goods sent by Production Issue ke Finish Goods. */
  output: number;
  outputQty: number;
  /** The one unit its output is counted in; null: none yet, or more than one, which has no HPP per unit. */
  uomId: number | null;
  uom: string | null;
};
export type CloseCostIn = { accountId: number; label: string; name: string; amount: number };

export type CloseLineRow = CloseLineIn & {
  material: number;
  /** What is left of this month's material and cost: not finished yet. Negative when output came from earlier material. */
  unfinished: number;
  weight: number;
  actual: number;
  variance: number;
  outputActual: number;
  hppStandard: number | null;
  hppActual: number | null;
};
export type CloseFigures = { basis: string; costs: CloseCostIn[]; lines: CloseLineRow[]; standard: number; actual: number; variance: number };

const cents = (n: number) => Math.round(n * 100) / 100;
const sum = <T>(rows: T[], f: (r: T) => number) => cents(rows.reduce((a, r) => a + f(r), 0));

/** How the actual cost was shared, kept with each close so a later change leaves closed periods as they were (CP5). */
export const SHARE_BASIS = "standard_cost";

/**
 * What each Line bears of the actual cost: the one place that knows how it is shared.
 * shortcut: every cost is shared by standard cost, replace here when the user decides another way.
 */
export function splitActual(total: number, lines: { standard: number }[]): { weight: number; actual: number }[] {
  const weights = lines.map((l) => l.standard);
  // Whole rupiah over the Lines; a fraction (a cost paid in a foreign currency) stays with the heaviest.
  const whole = Math.trunc(total);
  const parts = shareByWeight(whole, weights);
  const heaviest = weights.indexOf(Math.max(...weights));
  return parts.map((p, i) => ({ weight: weights[i], actual: i === heaviest ? cents(p + total - whole) : p }));
}

const NO_LINE: CloseLineIn = { lineId: null, label: "", name: "Tanpa Line", issued: 0, aux: 0, standard: 0, scrap: 0, returned: 0, output: 0, outputQty: 0, uomId: null, uom: null };

/** One Line's flow, from its books and the actual cost it bears. */
export function lineRow(l: CloseLineIn, weight: number, actual: number): CloseLineRow {
  const material = cents(l.issued + l.aux);
  const variance = cents(actual - l.standard);
  const outputActual = cents(l.output + variance);
  const per = (v: number) => (l.uomId !== null && l.outputQty > 0 ? v / l.outputQty : null);
  return { ...l, material, unfinished: cents(material + l.standard - l.scrap - l.returned - l.output), weight, actual, variance, outputActual, hppStandard: per(l.output), hppActual: per(outputActual) };
}

export function totals(basis: string, costs: CloseCostIn[], lines: CloseLineRow[]): CloseFigures {
  const standard = sum(lines, (l) => l.standard);
  const actual = sum(lines, (l) => l.actual);
  return { basis, costs, lines, standard, actual, variance: cents(actual - standard) };
}

export function closeFigures(input: CloseLineIn[], costs: CloseCostIn[]): CloseFigures {
  const actual = sum(costs, (c) => c.amount);
  if (input.some((l) => l.standard > 0)) {
    const shares = splitActual(actual, input);
    return totals(SHARE_BASIS, costs, input.map((l, i) => lineRow(l, shares[i].weight, shares[i].actual)));
  }
  // Cost with nothing to share it by: one row without a Line bears it (§4).
  const lines = actual && !input.some((l) => l.lineId === null) ? [...input, NO_LINE] : input;
  return totals(SHARE_BASIS, costs, lines.map((l) => lineRow(l, 0, l.lineId === null ? actual : 0)));
}
