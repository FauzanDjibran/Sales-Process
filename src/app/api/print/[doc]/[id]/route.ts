import { actorCan } from "@/lib/erp/access";
import { currentActor } from "@/lib/erp/auth";
import { PRINT_DOCS } from "@/lib/erp/print-documents";
import { printPdf } from "@/lib/erp/print-pdf";
import type { PrintDoc } from "@/lib/erp/print-shape";

export const dynamic = "force-dynamic";

/** Cetak: a document as a PDF, under the permission that views it (P428). */
export async function GET(_: Request, { params }: { params: Promise<{ doc: string; id: string }> }) {
  const { doc, id } = await params;
  const kind = Object.hasOwn(PRINT_DOCS, doc) ? PRINT_DOCS[doc as PrintDoc] : null;
  if (!kind || !/^\d{1,9}$/.test(id)) return new Response("Tidak ditemukan", { status: 404 });

  const actor = await currentActor();
  if (!actor) return new Response("Silakan masuk kembali", { status: 401 });
  if (!actorCan(actor, kind.permission)) return new Response("Akses ditolak", { status: 403 });

  const printed = await kind.load(Number(id));
  if (!printed) return new Response("Tidak ditemukan", { status: 404 });
  if ("refusal" in printed) return new Response(printed.refusal, { status: 409 });

  return new Response(Buffer.from(await printPdf(printed.data)), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${printed.no.replaceAll("/", "-")}.pdf"`,
      "cache-control": "no-store",
    },
  });
}
