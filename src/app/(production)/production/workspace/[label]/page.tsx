import { notFound } from "next/navigation";
import { UnitBoard } from "@/components/production/unit-board";
import { requirePermission } from "@/lib/erp/auth";
import { requireUnit } from "@/lib/erp/production-access";
import { GRADING_WORKFLOW, QC_CHECK_WORKFLOW, ASSIGN_WORKFLOW } from "@/lib/erp/production-execution-workflow";
import { unitBoard, unitByLabel } from "@/lib/erp/production-workspace";
import { incomingTransfers } from "@/lib/erp/production-transfer";
import { waitingShipments } from "@/lib/erp/production-receipt";
import { runningByBuckets } from "@/lib/erp/production-work";
import { jobOrderRunningByBuckets } from "@/lib/erp/production-job-order";
import { MIXING_WORKFLOW, PACKING_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

/** The page composes what waits for Terima beside the ledger's rows (§3.1). */
export default async function Page({ params, searchParams }: { params: Promise<{ label: string }>; searchParams: Promise<{ tab?: string }> }) {
  const label = decodeURIComponent((await params).label);
  const { tab } = await searchParams;
  const actor = await requirePermission("PRODUCTION_UNIT_VIEW", `/production/workspace/${encodeURIComponent(label)}`);
  const unit = await unitByLabel(label);
  if (!unit) notFound();
  await requireUnit(actor, unit.id);

  const [board, issues, transfers] = await Promise.all([unitBoard(unit.id), waitingShipments(), incomingTransfers()]);
  // Who works each row of the Cabut process and under which Cabut: composed from the Cabut module (§3.1). A row without one waits for its Cabut.
  const working = board.filter((r) => r.stage === "Working").map((r) => r.id);
  // Likewise the Job Order lines still being worked (P374, Pola Kerja).
  const [running, jobOrders] = await Promise.all([runningByBuckets(working), jobOrderRunningByBuckets(working)]);
  const rows = board.map((r) => {
    const k = running.get(r.id) ?? jobOrders.get(r.id);
    return k ? { ...r, notes: [...r.notes, `${k.employee} · ${k.no}`] } : r;
  });
  const incoming = issues
    .filter((i) => i.unitId === unit.id)
    .map((i) => ({ id: i.id, no: i.no, date: i.date, warehouseName: i.warehouseName, purpose: i.purpose, lines: i.lines.map((l) => ({ lotNo: l.lotNo, qty: l.qty, uomLabel: l.uomLabel })) }));
  const stepTabs = unit.steps.map((s) => `p${s.id}`);
  // `masuk`, `persiapan`, `qc`, `standby` or a process `p<id>`; a form returns to its process by name (`?tab=Grading`), since it does not know the step id (P286).
  const byProcess = unit.steps.find((s) => s.process === tab);
  const initial = byProcess ? `p${byProcess.id}` : tab && ["masuk", "persiapan", "qc", "standby", ...stepTabs].includes(tab) ? tab : "persiapan";

  return (
    <UnitBoard
      unit={{
        label: unit.label,
        name: unit.name,
        workstation: unit.workstation,
        pre: unit.pre,
        checkpoint: unit.checkpoint,
        afterCheckpoint: unit.afterCheckpoint,
        endsLine: unit.endsLine,
        steps: unit.steps,
        hasQc: unit.hasQc,
        lines: unit.lines.map((l) => ({ id: l.id, name: l.name })),
      }}
      rows={rows}
      incoming={incoming}
      transfers={transfers.filter((t) => t.toUnitId === unit.id)}
      canReceive={actor.permissions.has("PRODUCTION_TRANSFER_RECEIVE")}
      can={{
        grading: GRADING_WORKFLOW.abilities(actor.permissions).create,
        assign: ASSIGN_WORKFLOW.abilities(actor.permissions).create,
        qc: QC_CHECK_WORKFLOW.abilities(actor.permissions).create,
        transfer: actor.permissions.has("PRODUCTION_TRANSFER_CREATE"),
        workStart: actor.permissions.has("PRODUCTION_WORK_START"),
        workFinish: actor.permissions.has("PRODUCTION_WORK_FINISH"),
        jobOrder: actor.permissions.has("PRODUCTION_JOB_ORDER_POST"),
        jobOrderFinish: actor.permissions.has("PRODUCTION_JOB_ORDER_FINISH"),
        mixing: MIXING_WORKFLOW.abilities(actor.permissions).create,
        packing: PACKING_WORKFLOW.abilities(actor.permissions).create,
        finishGoods: actor.permissions.has("PRODUCTION_ISSUE_SEND"),
      }}
      canTakeIn={actor.permissions.has("PRODUCTION_RECEIPT_RECEIVE")}
      initialTab={initial}
      running={[...[...running].map(([id, k]) => ({ id, teamWorkId: k.team ? k.workId : null })), ...[...jobOrders.keys()].map((id) => ({ id, teamWorkId: null }))]}
    />
  );
}
