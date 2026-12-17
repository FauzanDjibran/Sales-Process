import { notFound } from "next/navigation";
import { MakloonClosePageView } from "@/components/makloon/makloon-close-page";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getMakloonClosePage } from "@/lib/erp/makloon-close";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ periodId: string }> }) {
  const { periodId } = await params;
  const actor = await requirePermission("MAKLOON_CLOSE_VIEW", `/makloon/close/${periodId}`);
  const page = await getMakloonClosePage(Number(periodId));
  if (!page) notFound();
  return (
    <MakloonClosePageView
      key={page.close?.id ?? "open"}
      page={page}
      canRun={actor.permissions.has("MAKLOON_CLOSE_RUN")}
      history={page.close ? <RecordHistoryCard entityKey="mkl_close" rowId={page.close.id} /> : null}
    />
  );
}
