import assert from "node:assert/strict";

import { PRINT_DOCS } from "../src/lib/erp/print-documents";
import { placeholdersOf, printPdf } from "../src/lib/erp/print-pdf";
import type { PrintDoc } from "../src/lib/erp/print-shape";

/** Prints a stored document: every placeholder of its template is given, and the file is a PDF. Returns what filled it. */
export async function printed(doc: PrintDoc, id: number) {
  const p = await PRINT_DOCS[doc].load(id);
  assert.ok(p && "data" in p, JSON.stringify(p));
  const given = new Set([...Object.keys(p.data.values), ...Object.keys(p.data.images), ...Object.keys(p.data.lines[0])]);
  assert.deepEqual((await placeholdersOf(p.data.template)).filter((k) => !given.has(k)), [], doc);
  assert.equal(Buffer.from(await printPdf(p.data)).subarray(0, 5).toString(), "%PDF-");
  return p.data;
}
