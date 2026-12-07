/** Cabut's words, client-safe (P282, P371). */
export type WorkStatus = "Running" | "Finished" | "Cancelled";
export type WorkType = "Single" | "Team";
export const WORK_STATUS_TEXT: Record<WorkStatus, string> = { Running: "Berjalan", Finished: "Selesai", Cancelled: "Dibatalkan" };
export const WORK_BADGE: Record<WorkStatus, string> = { Running: "s-warn", Finished: "s-ok", Cancelled: "s-mute" };
export const WORK_TYPE_TEXT: Record<WorkType, string> = { Single: "Single", Team: "Team" };
