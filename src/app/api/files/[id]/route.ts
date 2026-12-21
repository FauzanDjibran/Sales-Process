import { currentActor } from "@/lib/erp/auth";
import { imageById } from "@/lib/erp/files";

export const dynamic = "force-dynamic";

/** An uploaded image (logo, signature) for a signed-in user; anything else is a plain 404. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!(await currentActor()) || !Number.isInteger(id)) return new Response(null, { status: 404 });
  const file = await imageById(id);
  if (!file) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(file.data), {
    headers: { "Content-Type": file.mime, "Cache-Control": "private, max-age=3600" },
  });
}
