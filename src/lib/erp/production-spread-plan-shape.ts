/**
 * Planning Penyebaran's words and arithmetic, client-safe (P437,
 * `docs/produksi/Perintah-Penyebaran-Plan.md`): the form and the server read the same.
 */
export const SPREAD_PLAN_PATH = "/production/spread-plan";

export type SpreadPlanStatus = "Draft" | "Released" | "Cancelled";
export const SPREAD_PLAN_STATUS_TEXT: Record<SpreadPlanStatus, string> = { Draft: "Draft", Released: "Dirilis", Cancelled: "Dibatalkan" };
export const SPREAD_PLAN_STATUS_BADGE: Record<SpreadPlanStatus, string> = { Draft: "s-warn", Released: "s-ok", Cancelled: "s-mute" };

export type SpreadPlanAbilities = { create: boolean; edit: boolean; release: boolean; close: boolean };
export const spreadPlanAbilities = (held: ReadonlySet<string>): SpreadPlanAbilities => ({
  create: held.has("SPREAD_PLAN_CREATE"),
  edit: held.has("SPREAD_PLAN_EDIT"),
  release: held.has("SPREAD_PLAN_RELEASE"),
  close: held.has("SPREAD_PLAN_CLOSE"),
});

/** One form covers at most a month. */
export const MAX_DAYS = 31;

/** Every day from one ISO date to another, both included; none for a period that is not one. */
export function daysOf(from: string, to: string): string[] {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  const n = (b - a) / 86_400_000 + 1;
  return n >= 1 && n <= MAX_DAYS ? Array.from({ length: n }, (_, i) => new Date(a + i * 86_400_000).toISOString().slice(0, 10)) : [];
}

const DAY_NAMES = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
export const dayName = (iso: string) => DAY_NAMES[new Date(`${iso}T00:00:00Z`).getUTCDay()];

export type BoxQty = { itemId: number; qty: number };

const SCALE = 10_000;

/** The sum of boxes of one unit of measure. */
export const totalQty = (boxes: BoxQty[]) => Math.round(boxes.reduce((a, b) => a + b.qty, 0) * SCALE) / SCALE;

/** Sent ÷ asked in percent, one decimal, rounded down so 100 only ever means all of it. */
export const achieved = (asked: number, sent: number) => (asked > 0 ? Math.floor((Math.round(sent * SCALE) * 1000) / Math.round(asked * SCALE)) / 10 : 0);

/** Sent after its day, or still waiting past it; a closed order is never late. */
export const isLate = (o: { date: string; sent: { date: string } | null; closedReason: string | null }, today: string) => (o.sent ? o.sent.date > o.date : !o.closedReason && o.date < today);

/** What boxes ask per item, first asked first. */
export function perItem(boxes: BoxQty[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const b of boxes) out.set(b.itemId, Math.round(((out.get(b.itemId) ?? 0) + b.qty) * SCALE) / SCALE);
  return out;
}

/**
 * What each order still lacks, taking the stock in the order given (earliest first): an order
 * later in the queue counts only what the earlier ones leave. A reading, not a reservation.
 */
export function shortages(stock: ReadonlyMap<number, number>, orders: { id: number; boxes: BoxQty[] }[]): Map<number, BoxQty[]> {
  const left = new Map([...stock].map(([k, v]) => [k, Math.round(v * SCALE)]));
  return new Map(
    orders.map((o) => {
      const short: BoxQty[] = [];
      for (const [itemId, qty] of perItem(o.boxes)) {
        const rest = (left.get(itemId) ?? 0) - Math.round(qty * SCALE);
        left.set(itemId, Math.max(0, rest));
        if (rest < 0) short.push({ itemId, qty: -rest / SCALE });
      }
      return [o.id, short];
    })
  );
}
