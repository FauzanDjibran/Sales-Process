import "server-only";
import { prisma } from "@/lib/prisma";
import { imageExists } from "@/lib/erp/files";

/** A person who may sign a printed document (P412): a name and an optional signature image. */
export type SignerInput = {
  id: number | null;
  name: string;
  fileId: number | null;
  active: boolean;
};

export async function listSigners(): Promise<SignerInput[]> {
  const rows = await prisma.sysSigner.findMany({ orderBy: { id: "asc" } });
  return rows.map((r) => ({
    id: r.id,
    name: r.signer_name,
    fileId: r.signature_file_id,
    active: r.status === "Active",
  }));
}

/**
 * Writes the signer list the Profil page shows, in one transaction. A signer is
 * never deleted, only made inactive (master data); a row without an id is new.
 */
export async function saveSigners(
  list: SignerInput[],
  actorId: number
): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  for (const [i, s] of list.entries()) {
    if (!s.name.trim()) errors[`signer_${i}`] = "Nama wajib diisi.";
    else if (s.fileId != null && !(await imageExists(s.fileId))) errors[`signer_${i}`] = "Gambar tidak ditemukan.";
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  await prisma.$transaction(async (tx) => {
    const existing = await tx.sysSigner.findMany();
    const byId = new Map(existing.map((r) => [r.id, r]));
    let max = 0;
    for (const r of existing) max = Math.max(max, Number(r.signer_code.split(".")[1]) || 0);

    for (const s of list) {
      const data = {
        signer_name: s.name.trim(),
        signature_file_id: s.fileId,
        status: s.active ? ("Active" as const) : ("Inactive" as const),
      };
      const row = s.id == null ? null : byId.get(s.id);
      if (s.id != null && !row) throw new Error("Penanda tangan tidak ditemukan.");
      if (!row) {
        max += 1;
        const made = await tx.sysSigner.create({
          data: { ...data, signer_code: `sgn.${String(max).padStart(4, "0")}`, created_by: actorId },
        });
        await tx.auditLog.create({
          data: { entity_key: "sys_signer", row_id: made.id, action: "TAMBAH", event: "create", by: actorId },
        });
      } else if (
        row.signer_name !== data.signer_name ||
        row.signature_file_id !== data.signature_file_id ||
        row.status !== data.status
      ) {
        await tx.sysSigner.update({ where: { id: row.id }, data: { ...data, updated_by: actorId } });
        await tx.auditLog.create({
          data: { entity_key: "sys_signer", row_id: row.id, action: "UPDATE", event: "update", by: actorId },
        });
      }
    }
  });
  return { ok: true };
}
