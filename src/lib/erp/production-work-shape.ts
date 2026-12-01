/** Pengerjaan's words, client-safe (P282). */
export type WorkStatus = "Running" | "Finished" | "Cancelled";
export const WORK_STATUS_TEXT: Record<WorkStatus, string> = { Running: "Berjalan", Finished: "Selesai", Cancelled: "Dibatalkan" };
export const WORK_BADGE: Record<WorkStatus, string> = { Running: "s-warn", Finished: "s-ok", Cancelled: "s-mute" };
