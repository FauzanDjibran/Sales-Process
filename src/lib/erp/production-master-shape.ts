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
  /** Buat Partai: what leaves this step for the next becomes one partai (P379). */
  forms_partai: boolean;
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

/**
 * The rules of a Line's one routing (P379), shared by the Server Action and the seed. At most one
 * step forms the partai, never the last; goods at or before it hold no partai, so no checkpoint
 * (which sends a partai whole) and no Job Order (which mixes No. Stok, P347) stand there. A routing
 * without the mark never has a partai.
 */
export function stepRuleErrors(
  steps: Pick<StepDraft, "unit_id" | "is_checkpoint" | "forms_partai">[],
  unitOf: (unitId: number) => RouteUnit | undefined
): string[] {
  const out: string[] = [];
  if (steps.length === 0) return ["Routing butuh minimal satu langkah."];
  const marks = steps.map((s, i) => (s.forms_partai ? i : -1)).filter((i) => i >= 0);
  if (marks.length > 1) out.push("Hanya satu langkah yang boleh bertanda Buat Partai.");
  if (marks.includes(steps.length - 1)) out.push("Langkah terakhir tidak bisa Buat Partai: tidak ada Unit sesudahnya.");
  const born = marks.length ? marks[0] : steps.length - 1; // the last index without a partai
  if (steps.some((s, i) => s.is_checkpoint && i <= born)) {
    out.push(marks.length ? "Checkpoint hanya boleh sesudah langkah Buat Partai." : "Checkpoint butuh langkah Buat Partai sebelumnya.");
  }
  const jobOrder = steps.findIndex((s, i) => i <= born && unitOf(s.unit_id!)?.processes.includes("JobOrder"));
  if (jobOrder >= 0) out.push(`Langkah ${jobOrder + 1}: Unit dengan proses Job Order hanya boleh sesudah langkah Buat Partai.`);
  return out;
}
