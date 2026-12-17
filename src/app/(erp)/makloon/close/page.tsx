import { MakloonCloseList } from "@/components/makloon/makloon-close-list";
import { requirePermission } from "@/lib/erp/auth";
import { listMakloonCloses, makloonCloseYears } from "@/lib/erp/makloon-close";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  await requirePermission("MAKLOON_CLOSE_VIEW", "/makloon/close");
  const { year } = await searchParams;
  const { years, current } = await makloonCloseYears();
  const yearId = years.some((y) => y.id === Number(year)) ? Number(year) : current;
  return <MakloonCloseList years={years} yearId={yearId} rows={yearId ? await listMakloonCloses(yearId) : []} />;
}
