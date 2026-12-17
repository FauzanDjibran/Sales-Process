import { notFound } from "next/navigation";
import { MakloonHppBody, MakloonHppParams } from "@/components/makloon/makloon-hpp-report";
import { ReportView } from "@/components/report/report-view";
import { requirePermission } from "@/lib/erp/auth";
import { makloonCloseYears, makloonHppReport, makloonReportPeriods } from "@/lib/erp/makloon-close";
import { reportBySlug, reportHref } from "@/lib/erp/reports";

export const dynamic = "force-dynamic";

/** Laporan HPP Makloon per Fiscal Period (Makloon-Plan.md step 6); defaults to the fiscal year holding today. */
export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const report = reportBySlug("hpp");
  if (!report) notFound();
  await requirePermission(report.permission, reportHref("hpp"));
  const query = await searchParams;
  const [{ years, current }, periods] = await Promise.all([makloonCloseYears(), makloonReportPeriods()]);
  const ofYear = periods.filter((p) => p.yearId === current);
  const known = (v: string | undefined) => periods.find((p) => p.id === Number(v))?.id;
  const from = known(query.from) ?? ofYear[0]?.id ?? 0;
  const to = known(query.to) ?? ofYear[ofYear.length - 1]?.id ?? 0;
  const rows = from && to ? await makloonHppReport(from, to) : [];
  const name = (id: number) => periods.find((p) => p.id === id)?.name ?? "";
  return (
    <ReportView report={report} runAt={new Date().toISOString()} filter={<MakloonHppParams key={`${from}-${to}`} years={years} periods={periods} from={from} to={to} />}>
      <MakloonHppBody periods={rows} when={`${name(from)} – ${name(to)}`} />
    </ReportView>
  );
}
