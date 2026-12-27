import "server-only";
import { prisma } from "@/lib/prisma";
import type { RefOption } from "@/lib/erp/records";

/** One printed signature of a document type: a free label and who signs (P412). */
export type DocSignatureRow = { label: string; signerId: number | null };

/** Every document type's signature rows, in print order, keyed by document type id. */
export async function allDocSignatures(): Promise<Record<number, DocSignatureRow[]>> {
  const rows = await prisma.sysDocSignature.findMany({ orderBy: [{ doc_type_id: "asc" }, { seq: "asc" }] });
  const out: Record<number, DocSignatureRow[]> = {};
  for (const r of rows) (out[r.doc_type_id] ??= []).push({ label: r.label, signerId: r.signer_id });
  return out;
}

export async function docTypeOptions(): Promise<RefOption[]> {
  const rows = await prisma.sysDocType.findMany({ orderBy: { doc_name: "asc" } });
  return rows.map((r) => ({ id: r.id, label: r.doc_code, name: r.doc_name, active: true }));
}

export async function signerOptions(): Promise<RefOption[]> {
  const rows = await prisma.sysSigner.findMany({ orderBy: { signer_name: "asc" } });
  return rows.map((r) => ({ id: r.id, label: r.signer_code, name: r.signer_name, active: r.status === "Active" }));
}

/**
 * Replaces the signature rows of the document types in `map` (the page sends
 * the whole picture, so what it no longer lists is removed). One transaction;
 * each changed document type is audited once. An inactive signer may stay where
 * it already stood but cannot be newly placed.
 */
export async function saveDocSignatures(
  map: Record<number, DocSignatureRow[]>,
  actorId: number
): Promise<{ ok: true; changed: number } | { ok: false; errors: Record<string, string> }> {
  const [types, signers, current] = await Promise.all([
    prisma.sysDocType.findMany({ select: { id: true, doc_name: true } }),
    prisma.sysSigner.findMany(),
    allDocSignatures(),
  ]);
  const typeName = new Map(types.map((t) => [t.id, t.doc_name]));
  const signerById = new Map(signers.map((s) => [s.id, s]));
  const errors: Record<string, string> = {};
  const next: Record<number, DocSignatureRow[]> = {};

  for (const [key, rows] of Object.entries(map ?? {})) {
    const docId = Number(key);
    if (!typeName.has(docId)) {
      errors._form = "Jenis dokumen tidak ditemukan.";
      continue;
    }
    if (!Array.isArray(rows) || !rows.length) continue;
    const had = new Set((current[docId] ?? []).map((r) => r.signerId));
    for (const [i, r] of rows.entries()) {
      const where = `${typeName.get(docId)}, baris ${i + 1}`;
      const signer = r.signerId == null ? null : signerById.get(r.signerId);
      if (!String(r.label ?? "").trim()) errors[`${docId}_${i}`] = `${where}: label wajib diisi.`;
      else if (!signer) errors[`${docId}_${i}`] = `${where}: pilih penanda tangan.`;
      else if (signer.status !== "Active" && !had.has(signer.id))
        errors[`${docId}_${i}`] = `${where}: ${signer.signer_name} nonaktif.`;
    }
    next[docId] = rows.map((r) => ({ label: String(r.label).trim(), signerId: r.signerId }));
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  const touched = new Set([...Object.keys(current).map(Number), ...Object.keys(next).map(Number)]);
  const changedIds = [...touched].filter((id) => JSON.stringify(current[id] ?? []) !== JSON.stringify(next[id] ?? []));
  if (!changedIds.length) return { ok: true, changed: 0 };

  await prisma.$transaction(async (tx) => {
    await tx.sysDocSignature.deleteMany({ where: { doc_type_id: { in: changedIds } } });
    for (const id of changedIds) {
      const rows = next[id] ?? [];
      if (rows.length)
        await tx.sysDocSignature.createMany({
          data: rows.map((r, i) => ({ doc_type_id: id, seq: i + 1, label: r.label, signer_id: r.signerId! })),
        });
      await tx.auditLog.create({
        data: { entity_key: "sys_doc_signature", row_id: id, action: "UPDATE", event: "update", by: actorId },
      });
    }
  });
  return { ok: true, changed: changedIds.length };
}

/** What a printout of this document table draws as its signatures: label, name and image, in order. */
export async function printSigners(docTable: string) {
  const type = await prisma.sysDocType.findFirst({ where: { doc_table: docTable }, select: { id: true } });
  if (!type) return [];
  const rows = await prisma.sysDocSignature.findMany({
    where: { doc_type_id: type.id },
    orderBy: { seq: "asc" },
    include: { signer: true },
  });
  return rows.map((r) => ({
    seq: r.seq,
    label: r.label,
    name: r.signer.signer_name,
    signatureUrl: r.signer.signature_file_id ? `/api/files/${r.signer.signature_file_id}` : null,
  }));
}
