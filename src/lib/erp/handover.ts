import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { JournalLineInput } from "./journal";

/**
 * The contract between the ERP and Produksi for goods crossing between them
 * (P317, `Goods-Movement-Plan.md` §7). Each side writes only its own documents
 * and books and tells the other by one of these messages; a message names
 * things by number and code, never by id, so it still reads when the two sides
 * have a database each.
 *
 * The sender's document freezes the value; the receiver never works it out
 * again. A receiver takes a message once: the same one again changes nothing.
 *
 * Each message is written as a `connect_` row on the receiving side (P341): a shipment
 * waits there for the receiving document, a receipt there tells the sender.
 *
 * shortcut: one database, so a message is delivered inside the sender's own
 * transaction; with two it becomes an outbox row here and the connect_ row there.
 */

/** One No. Stok of a message: quantity in the item's base unit, value in whole rupiah. */
export type HandoverLine = {
  trackingNo: string;
  itemCode: string;
  qty: string;
  value: number;
  /** YYYY-MM-DD. */
  expiry: string | null;
  /** Production's identities, as printed. */
  jobNo: string | null;
  partaiNo: string | null;
};

/** A Unit cost charged to a No. Stok (P281). */
export type HandoverCost = { unitLabel: string; rateVersionCode: string; trackingNo: string; partaiNo: string | null; lineCode: string | null; qty: string; rate: string; amount: number; isRework: boolean };

export type HandoverMessage =
  | { type: "IssueSent"; no: string; purpose: "production_issue" | "auxiliary_issue"; date: string; unitCode: string; unitLabel: string; lineCode: string | null; warehouseCode: string; warehouseName: string; note: string | null; lines: HandoverLine[] }
  | { type: "IssueReceived"; no: string; receiptNo: string; date: string }
  | { type: "ReceiptSent"; no: string; purpose: "finish_goods" | "return"; date: string; unitLabel: string; warehouseCode: string; note: string | null; valueMode: "carried" | "none"; lines: (HandoverLine & { lineCode: string | null })[] }
  | { type: "ReceiptReceived"; no: string; receiptNo: string; date: string }
  /** What a posting inside production did: value gained or lost per item, Unit costs, value with no receiver, the bahan penolong used (already in `moves`) and the Line whose goods it worked. `docId` is the sender's own, kept as printed. */
  | { type: "ProductionPosted"; no: string; docTable: string; docId: number; date: string; description: string; moves: { itemCode: string; amount: number }[]; costs: HandoverCost[]; scrap: number; aux: number; lineCode: string | null };

/** What the ERP answers to `ProductionPosted`; only one database can answer at once. */
export type PostedReply = { journalId: number | null; lines: JournalLineInput[] };

/** A message the other side cannot take; the sender's posting is refused with it. */
export class HandoverRefusal extends Error {}

/** Loaded on delivery: the two sides must not import each other. */
export async function deliver(tx: Prisma.TransactionClient, m: Exclude<HandoverMessage, { type: "ProductionPosted" }>, actorId: number): Promise<void> {
  switch (m.type) {
    case "IssueSent":
      return (await import("./production-receipt")).takeIssueSent(tx, m);
    case "IssueReceived":
      return (await import("./stock-issue")).takeIssueReceived(tx, m, actorId);
    case "ReceiptSent":
      return (await import("./stock-receipt")).takeReceiptSent(tx, m);
    case "ReceiptReceived":
      return (await import("./production-issue")).takeReceiptReceived(tx, m, actorId);
  }
}

/** A posting inside production: the ERP writes its journal and its Unit costs. */
export async function deliverPosted(tx: Prisma.TransactionClient, m: Extract<HandoverMessage, { type: "ProductionPosted" }>, actorId: number): Promise<PostedReply> {
  return (await import("./production-posting")).takeProductionPosted(tx, m, actorId);
}
