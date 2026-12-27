import test, { after } from "node:test";
import assert from "node:assert/strict";

import { imageById, storeImage } from "../src/lib/erp/files";
import { listSigners, saveSigners } from "../src/lib/erp/signers";
import { allDocSignatures, printSigners, saveDocSignatures } from "../src/lib/erp/doc-signatures";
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

test("signers are added, renamed and deactivated, never deleted; a nameless one is refused (P412)", async () => {
  const actor = await systemUserId();
  const before = await listSigners();
  try {
    assert.equal((await saveSigners([...before, { id: null, name: "  ", fileId: null, active: true }], actor)).ok, false);

    assert.equal((await saveSigners([...before, { id: null, name: "Uji Penanda", fileId: null, active: true }], actor)).ok, true);
    const added = (await listSigners()).find((s) => s.name === "Uji Penanda");
    assert.ok(added?.id);

    const next = (await listSigners()).map((s) => (s.id === added.id ? { ...s, name: "Uji Dua", active: false } : s));
    assert.equal((await saveSigners(next, actor)).ok, true);
    const after = (await listSigners()).find((s) => s.id === added.id);
    assert.deepEqual([after?.name, after?.active], ["Uji Dua", false]);
  } finally {
    await prisma.auditLog.deleteMany({ where: { entity_key: "sys_signer", row_id: { notIn: before.map((s) => s.id!) } } });
    await prisma.sysSigner.deleteMany({ where: { id: { notIn: before.map((s) => s.id!) } } });
  }
});

test("a document type's signature rows are ordered, replaced whole and validated (P412)", async () => {
  const actor = await systemUserId();
  const signer = await prisma.sysSigner.create({ data: { signer_code: "sgn.9998", signer_name: "Uji TTD", created_by: actor } });
  const type = await prisma.sysDocType.findFirstOrThrow({ orderBy: { id: "asc" } });
  const before = await prisma.sysDocSignature.findMany({ where: { doc_type_id: type.id } });
  try {
    assert.equal((await saveDocSignatures({ [type.id]: [{ label: " ", signerId: signer.id }] }, actor)).ok, false);
    assert.equal((await saveDocSignatures({ [type.id]: [{ label: "Hormat kami", signerId: null }] }, actor)).ok, false);
    const rows = [
      { label: "Dibuat oleh", signerId: signer.id },
      { label: "Disetujui", signerId: signer.id },
    ];
    const saved = await saveDocSignatures({ [type.id]: rows }, actor);
    assert.deepEqual(saved, { ok: true, changed: 1 });
    assert.deepEqual((await allDocSignatures())[type.id], rows);
    const header = await printSigners(type.doc_table);
    assert.deepEqual(header.map((r) => [r.seq, r.label, r.name, r.signatureUrl]), [[1, "Dibuat oleh", "Uji TTD", null], [2, "Disetujui", "Uji TTD", null]]);
    assert.deepEqual(await saveDocSignatures({ [type.id]: rows }, actor), { ok: true, changed: 0 });
  } finally {
    await prisma.sysDocSignature.deleteMany({ where: { doc_type_id: type.id } });
    if (before.length)
      await prisma.sysDocSignature.createMany({ data: before.map((r) => ({ doc_type_id: r.doc_type_id, seq: r.seq, label: r.label, signer_id: r.signer_id })) });
    await prisma.auditLog.deleteMany({ where: { entity_key: "sys_doc_signature", row_id: type.id } });
    await prisma.sysSigner.delete({ where: { id: signer.id } });
  }
});
