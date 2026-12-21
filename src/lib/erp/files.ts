import "server-only";
import { prisma } from "@/lib/prisma";

export const MAX_IMAGE_BYTES = 1024 * 1024;

/** The kind an image really is, read from its first bytes — the browser's type is not trusted. */
function sniff(b: Uint8Array): "image/png" | "image/jpeg" | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return null;
}

/** Keeps one PNG or JPG of at most 1 MB (P412); returns its id, or why it was refused. */
export async function storeImage(
  file: File,
  actorId: number
): Promise<{ id: number } | { error: string }> {
  if (file.size > MAX_IMAGE_BYTES) return { error: "Gambar maksimal 1 MB." };
  const data = new Uint8Array(await file.arrayBuffer());
  const mime = sniff(data);
  if (!mime) return { error: "Gambar harus PNG atau JPG." };
  const row = await prisma.sysFile.create({
    data: { name: file.name.slice(0, 120), mime, size: data.length, data, created_by: actorId },
    select: { id: true },
  });
  return { id: row.id };
}

export async function imageById(id: number) {
  return prisma.sysFile.findUnique({ where: { id }, select: { mime: true, data: true } });
}

export async function imageExists(id: number) {
  return (await prisma.sysFile.count({ where: { id } })) > 0;
}
