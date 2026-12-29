/**
 * The words and the path of Push and BSTB, client-safe: the forms and lists read
 * them without importing the database module (P277).
 */
export type TransferKind = "Push" | "Bstb" | "Start";
export const TRANSFER_KIND_TEXT: Record<TransferKind, string> = { Push: "Dokumen Push", Bstb: "BSTB Transfer", Start: "Mulai Proses" };
export type TransferStatus = "InTransit" | "Received";
export const TRANSFER_STATUS_TEXT: Record<TransferStatus, string> = { InTransit: "Dalam Perjalanan", Received: "Diterima" };
export const TRANSFER_PATH = "/production/transfer";
export const LINE_TRANSFER_PATH = "/production/line-transfer";
