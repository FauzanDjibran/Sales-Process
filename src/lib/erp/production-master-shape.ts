/**
 * A Routing's steps and a Standard Cost's rates on their way between the form
 * and the Server Action (P225), and the rules both sides apply to them.
 *
 * Client-safe on purpose — no `server-only`, no database — so the dialog
 * refuses exactly what the Server Action refuses.
 */

/** The form values the two collections travel under (`_<tab key>`). */
export const STEPS_KEY = "_steps";
export const RATES_KEY = "_rates";

/** The kinds of work an engine in code knows (W33); a Unit does them in order, each once (T1). */
export const STEP_PROCESSES = ["Grading", "Mixing", "JobOrder", "Assign", "Work", "Packing"] as const;
export type StepProcess = (typeof STEP_PROCESSES)[number];
export const STEP_PROCESS_LABEL: Record<string, string> = {
  Grading: "Grading",
  Mixing: "Mixing",
  JobOrder: "Job Order",
  Assign: "Assign",
  Work: "Cabut",
  Packing: "Packing",
};

/** The form value the Unit steps travel under. */
export const UNIT_STEPS_KEY = "_unit_steps";

export type UnitStepDraft = { id?: number; key: string; process: StepProcess | null };

/**
 * The rules of one Unit steps (T1): at least one, each process once, Packing
 * alone. QC is a feature of the Unit, not a step (P281). Shared by the dialog and the Server Action.
 */
export function unitStepRuleErrors(steps: Pick<UnitStepDraft, "process">[]): string[] {
  const out: string[] = [];
  const list = steps.map((s) => s.process);
  if (!list.length) return ["Unit butuh minimal satu proses."];
  if (list.some((p) => !p)) return ["Pilih proses untuk tiap langkah."];
  if (new Set(list).size !== list.length) out.push("Satu proses hanya boleh sekali per Unit. Butuh urutan lain? Buat Unit lain.");
  if (list.includes("Packing") && list.length > 1) out.push("Packing berdiri sendiri, tanpa proses lain.");
  // Cabut charges the Unit rate at Selesai because it is the first process (P370, P371).
  if (list.includes("Work") && list[0] !== "Work") out.push("Cabut harus menjadi proses pertama Unit.");
  return out;
}

export type StepDraft = {
  id?: number;
  key: string;
  unit_id: number | null;
  is_checkpoint: boolean;
  is_skippable: boolean;
};

export type RateDraft = {
  id?: number;
  key: string;
  /** The Unit the rate belongs to, charged at its last step (P281). */
  unit_id: number | null;
  /** Unformatted, `.` decimal point; empty is refused (leave the unit out for 0). */
  rate: string;
};

/** Field errors for one step; `takenUnits` are the routing's other steps' units. */
export function stepErrors(s: Partial<StepDraft>, takenUnits: number[]): Record<string, string> {
  const e: Record<string, string> = {};
  if (!s.unit_id) e.unit_id = "Pilih unit.";
  else if (takenUnits.includes(s.unit_id)) e.unit_id = "Unit ini sudah ada di routing.";
  return e;
}

export function rateErrors(r: Partial<RateDraft>, takenUnits: number[]): Record<string, string> {
  const e: Record<string, string> = {};
  if (!r.unit_id) e.unit_id = "Pilih unit.";
  else if (takenUnits.includes(r.unit_id)) e.unit_id = "Unit ini sudah punya rate di versi ini.";
  const text = String(r.rate ?? "").trim();
  const n = Number(text);
  if (!text || !Number.isFinite(n) || n < 0) e.rate = "Isi rate 0 atau lebih.";
  else if (!/^\d+(\.\d{1,6})?$/.test(text)) e.rate = "Rate paling banyak 6 angka desimal.";
  else if (n >= 1e12) e.rate = "Rate terlalu besar.";
  return e;
}

export type RouteUnit = { id: number; processes: string[]; workstation_id: number | null };

/** Inside a Workstation always Push, across always BSTB (W64). */
export type ExitRoute = "Push" | "BSTB";
export const EXIT_ROUTE_LABEL: Record<ExitRoute, string> = { Push: "Dokumen Push", BSTB: "BSTB" };

/**
 * How goods leave each step, worked out and never typed (W64). The last step
 * has no next Unit, so it says nothing.
 */
export function exitRoutes(workstations: (number | null)[]): (ExitRoute | null)[] {
  return workstations.map((ws, i) => {
    if (i === workstations.length - 1) return null;
    return ws != null && ws === workstations[i + 1] ? "Push" : "BSTB";
  });
}

/** Start: bahan enters here (Persiapan). Main: a Transfer Line brings goods here (P433). */
export type LineType = "Start" | "Main";

/** What a Unit may not do on a Start line: its goods are not yet one partai of a Main line, so none merge into a Job or a finished good. */
export const START_LINE_REFUSED: StepProcess[] = ["JobOrder", "Packing"];

/**
 * The rules of a Line's one active routing (P379, P433), shared by the Server Action and the seed. A
 * Start line ends in Mixing, where its goods leave their first partai for a Transfer Line; it has
 * no checkpoint, no Job Order and no Packing.
 */
export function stepRuleErrors(
  steps: Pick<StepDraft, "unit_id" | "is_checkpoint">[],
  unitOf: (unitId: number) => RouteUnit | undefined,
  lineType: LineType
): string[] {
  if (steps.length === 0) return ["Routing butuh minimal satu langkah."];
  if (lineType === "Main") return [];
  const out: string[] = [];
  if (steps.some((s) => s.is_checkpoint)) out.push("Line Persiapan tidak punya checkpoint.");
  const refused = steps.findIndex((s) => unitOf(s.unit_id!)?.processes.some((p) => START_LINE_REFUSED.includes(p as StepProcess)));
  if (refused >= 0) out.push(`Langkah ${refused + 1}: Unit dengan proses Job Order atau Packing tidak boleh di line Persiapan.`);
  if (!unitOf(steps.at(-1)!.unit_id!)?.processes.includes("Mixing")) out.push("Unit terakhir line Persiapan harus punya proses Mixing: di sana barang keluar dari partai awalnya sebelum Transfer Line.");
  return out;
}
