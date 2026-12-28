import test, { after } from "node:test";
import assert from "node:assert/strict";

import { imageById, storeImage } from "../src/lib/erp/files";
import { allDocSlots, printSigners, saveDocSlots } from "../src/lib/erp/doc-signatures";
import { disconnect, prisma, systemUserId } from "./helpers";

const made: number[] = [];
after(async () => {
  if (made.length) await prisma.sysFile.deleteMany({ where: { id: { in: made } } });
  await disconnect();
});

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

test("an uploaded image is kept as what its bytes say it is, up to 1 MB (P412)", async () => {
  const actor = await systemUserId();
  const ok = await storeImage(new File([png], "logo.jpg", { type: "image/jpeg" }), actor);
  assert.ok("id" in ok);
  made.push(ok.id);
  assert.equal((await imageById(ok.id))?.mime, "image/png");

  assert.ok("error" in (await storeImage(new File(["<html>"], "x.png", { type: "image/png" }), actor)));
  const big = new Uint8Array(1024 * 1024 + 1);
  big.set(png);
  assert.ok("error" in (await storeImage(new File([big], "big.png"), actor)));
});

test("every printed document has as many slots as its template has signatures (P427)", async () => {
  const labels = async (table: string) => (await printSigners(table)).map((s) => s.label);
  assert.deepEqual(await labels("sal_order"), ["Dibuat oleh", "Disetujui oleh", "Diterima oleh"]);
  assert.deepEqual(await labels("sal_delivery_order"), ["Dibuat oleh", "Disetujui oleh", "Diterima oleh"]);
  assert.deepEqual(await labels("log_delivery_note"), ["Diterima oleh", "Dibawa oleh", "Disiapkan oleh", "Disetujui oleh"]);
  assert.deepEqual(await labels("pur_order"), ["Dibuat oleh", "Diterima oleh", "Mengetahui"]);
  assert.deepEqual(await labels("pur_request"), ["Yang Menyerahkan", "Yang Menerima"]);
});

test("a signature slot comes with its key and label; the user fills name and image only (P412)", async () => {
  const actor = await systemUserId();
  const docs = await allDocSlots();
  const doc = docs.find((d) => d.docName === "Invoice Penjualan");
  assert.ok(doc, "seeded slot on Invoice Penjualan");
  const slot = doc.slots[0];
  assert.deepEqual([slot.key, slot.label], ["issuer", "Hormat kami"]);
  try {
    assert.equal((await saveDocSlots([{ id: -1, name: "x", fileId: null }], actor)).ok, false);
    assert.equal((await saveDocSlots([{ id: slot.id, name: "x", fileId: 2147483000 }], actor)).ok, false);
    assert.deepEqual(await saveDocSlots([{ id: slot.id, name: "  Indri  ", fileId: null }], actor), { ok: true, changed: 1 });
    const printed = await printSigners("fin_ar_invoice");
    assert.deepEqual(printed.map((r) => [r.seq, r.label, r.name, r.signatureFileId]), [[1, "Hormat kami", "Indri", null]]);
    assert.deepEqual(await saveDocSlots([{ id: slot.id, name: "Indri", fileId: null }], actor), { ok: true, changed: 0 });
    // An empty name still prints its slot, as a blank line.
    await saveDocSlots([{ id: slot.id, name: " ", fileId: null }], actor);
    assert.equal((await printSigners("fin_ar_invoice"))[0].name, null);
  } finally {
    await prisma.sysDocSignature.update({ where: { id: slot.id }, data: { signer_name: slot.name, signature_file_id: slot.fileId } });
    await prisma.auditLog.deleteMany({ where: { entity_key: "sys_doc_signature", row_id: slot.id } });
  }
});
