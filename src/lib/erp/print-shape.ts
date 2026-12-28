/** Which documents print, and from which status (P428, P429). Client-safe: the button and the route read the same list. */

export const PRINT_STATUSES = {
  "sales-advance": ["Issued", "Closed"],
  "sales-invoice": ["Posted"],
  "sales-order": ["PreSO", "Open", "Closed"],
  "delivery-order": ["Issued", "Closed"],
  "delivery-note": ["Posted"],
  "purchase-order": ["Open", "Closed"],
  "purchase-request": ["Open", "Closed"],
} as const satisfies Record<string, readonly string[]>;

export type PrintDoc = keyof typeof PRINT_STATUSES;

export const isPrintable = (doc: PrintDoc, status: string): boolean => (PRINT_STATUSES[doc] as readonly string[]).includes(status);
