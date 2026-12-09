/** Cabut's words, client-safe (P282, P371). */
// shortcut: PrdCleaningStatus.Cancelled and cancelled_at stay in the schema unused, drop them with the next production migration.
export type WorkStatus = "Running" | "Finished";
export type WorkType = "Single" | "Team";
export const WORK_STATUS_TEXT: Record<WorkStatus, string> = { Running: "Berjalan", Finished: "Selesai" };
export const WORK_BADGE: Record<WorkStatus, string> = { Running: "s-warn", Finished: "s-ok" };
export const WORK_TYPE_TEXT: Record<WorkType, string> = { Single: "Single", Team: "Team" };
