import test, { after } from "node:test";
import assert from "node:assert/strict";

import { imageById, storeImage } from "../src/lib/erp/files";
import { listSigners, saveSigners } from "../src/lib/erp/signers";
import { systemDefaultDef, textSettingValue } from "../src/lib/erp/system-defaults";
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

test("a PKP status is one of its choices and a PKP date a real date", () => {
  const pkp = systemDefaultDef("company_pkp_status");
  const date = systemDefaultDef("company_pkp_date");
  assert.ok(pkp.type === "text" && date.type === "text");
  assert.deepEqual(textSettingValue(pkp, "PKP"), { value: "PKP" });
  assert.ok("error" in textSettingValue(pkp, "Mungkin"));
  assert.deepEqual(textSettingValue(date, "2026-12-21"), { value: "2026-12-21" });
  assert.ok("error" in textSettingValue(date, "21/12/2026"));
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
