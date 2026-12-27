import "server-only";
import { prisma } from "@/lib/prisma";
import { imageExists } from "@/lib/erp/files";

/** One signature slot: key and label come with the data, the user fills the name and an optional image (P412). */
export type SlotInput = { id: number; name: string | null; fileId: number | null };

export type DocSlots = {
  docTypeId: number;
  docName: string;
  slots: (SlotInput & { key: string; label: string })[];
};

/** Every document type that has signature slots, with them in print order. */
export async function allDocSlots(): Promise<DocSlots[]> {
  const types = await prisma.sysDocType.findMany({
    where: { signatures: { some: {} } },
    orderBy: { doc_name: "asc" },
    include: { signatures: { orderBy: { seq: "asc" } } },
  });
  return types.map((t) => ({
    docTypeId: t.id,
    docName: t.doc_name,
    slots: t.signatures.map((s) => ({ id: s.id, key: s.slot_key, label: s.label, name: s.signer_name, fileId: s.signature_file_id })),
  }));
}

/**
 * Writes the names and images of existing slots, in one transaction. Slots are
 * never added or removed here; a name left empty prints as a blank line.
 */
export async function saveDocSlots(
  list: SlotInput[],
  actorId: number
): Promise<{ ok: true; changed: number } | { ok: false; errors: Record<string, string> }> {
  const rows = await prisma.sysDocSignature.findMany();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const errors: Record<string, string> = {};
  for (const s of list) {
    if (!byId.has(s.id)) errors._form = "Baris tanda tangan tidak ditemukan.";
    else if (s.fileId != null && !(await imageExists(s.fileId))) errors[`slot_${s.id}`] = "Gambar tidak ditemukan.";
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  const changed = list.filter((s) => {
    const r = byId.get(s.id)!;
    return (s.name?.trim() || null) !== r.signer_name || s.fileId !== r.signature_file_id;
  });
  if (!changed.length) return { ok: true, changed: 0 };
  await prisma.$transaction(async (tx) => {
    for (const s of changed) {
      await tx.sysDocSignature.update({
        where: { id: s.id },
        data: { signer_name: s.name?.trim() || null, signature_file_id: s.fileId, updated_by: actorId },
      });
      await tx.auditLog.create({
        data: { entity_key: "sys_doc_signature", row_id: s.id, action: "UPDATE", event: "update", by: actorId },
      });
    }
  });
  return { ok: true, changed: changed.length };
}

/** What a printout of this document table draws as its signatures, in order; an empty name prints a blank line. */
export async function printSigners(docTable: string) {
  const type = await prisma.sysDocType.findFirst({ where: { doc_table: docTable }, select: { id: true } });
  if (!type) return [];
  const rows = await prisma.sysDocSignature.findMany({ where: { doc_type_id: type.id }, orderBy: { seq: "asc" } });
  return rows.map((r) => ({
    seq: r.seq,
    key: r.slot_key,
    label: r.label,
    name: r.signer_name,
    signatureUrl: r.signature_file_id ? `/api/files/${r.signature_file_id}` : null,
  }));
}
