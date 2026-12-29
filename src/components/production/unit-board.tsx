"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import { Pager, usePaging } from "@/components/ui/pager";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { closeWorkAction } from "@/app/actions/production-work";
import { todayIso, formatQty } from "@/lib/format";
import { TransferReceiveButton } from "@/components/production/transfer-receive-button";
import { LINE_TRANSFER_PATH, TRANSFER_KIND_TEXT } from "@/lib/erp/production-transfer-shape";
import type { IncomingTransfer } from "@/lib/erp/production-transfer";
import type { LineTransferRow } from "@/lib/erp/production-line-transfer";
import { idc } from "@/components/production/execution-parts";
import { PROCESS_TEXT } from "@/components/production/unit-cards";
import type { BoardRow } from "@/lib/erp/production-workspace";
import { PRODUCTION_RECEIPT_PATH, PRODUCTION_RECEIPT_PURPOSES, type ProductionReceiptPurpose } from "@/lib/erp/production-handover-shape";
import { formatDate } from "@/lib/format";

/**
 * One Unit's work (`Workspace-Alur-Proses-Plan.md`). The Alur Proses panel on
 * the left lists its stages — Penerimaan, Persiapan, each process under Proses,
 * QC Check, Stand By — and the chosen stage is one table, a row per No. Stok with its
 * Partai and Job (P433). A Job is one wadah, so its rows are picked and opened together.
 * BJL waits in Stand By for BSTB Pengeluaran only. Persiapan rows are ticked for Mulai Proses; rows of the
 * Cabut process for Mulai Cabut when no Cabut works them yet, else for Selesaikan
 * (P371); elsewhere a row opens its own work (grading, Job Order, Assign,
 * Packing, QC Check, or a Push / BSTB / Transfer Line from Stand By), and a No. Job or No. Stok
 * typed in the search and confirmed with Enter does the same, so a scanner
 * works. No prices anywhere (P275).
 */

export type BoardIncoming = { id: number; no: string; date: string; warehouseName: string; purpose: ProductionReceiptPurpose; lines: { lotNo: string; qty: number; uomLabel: string }[] };
export type BoardUnit = {
  label: string;
  name: string;
  workstation: string | null;
  checkpoint: boolean;
  /** Ends a line's routing: Stand By leaves by BSTB ke Finish Goods (P303). */
  endsLine: boolean;
  /** Ends a Persiapan Line: Stand By leaves by Transfer Line (P433). */
  endsStart: boolean;
  lines: { id: number; name: string }[];
  steps: { id: number; process: BoardProcess }[];
  hasQc: boolean;
};
type BoardProcess = keyof typeof PROCESS_TEXT;

/** `masuk`, `persiapan`, `p<step>` (goods in that process), `qc`, `standby`. */
export type BoardTab = string;
/** `qty` adds the goods' quantities as they are, whatever their unit (P377). */
type Group = { key: string; job: { id: number; no: string } | null; rows: BoardRow[]; qty: number };


function groupsOf(rows: BoardRow[]): Group[] {
  const out = new Map<string, Group>();
  for (const r of rows) {
    const key = r.jobId ? `j${r.jobId}` : `b${r.id}`;
    const g: Group = out.get(key) ?? { key, job: r.jobId ? { id: r.jobId, no: r.jobNo ?? "" } : null, rows: [], qty: 0 };
    g.rows.push(r);
    g.qty += r.qty;
    out.set(key, g);
  }
  return [...out.values()];
}

/** The goods' partai; BJL and what a Persiapan Line's last Mixing made have none. */
function PartaiCell({ row }: { row: BoardRow }) {
  return row.partaiNo ? <span className="mono">{row.partaiNo}</span> : <span className="dash">—</span>;
}

const STAGE_TEXT = { Preparation: "Persiapan", QcCheck: "QC Check", StandBy: "Stand By", InTransit: "Dalam Perjalanan" } as const;

function Notes({ rows }: { rows: BoardRow[] }) {
  const notes = [...new Set(rows.flatMap((r) => r.notes))];
  const parts = [
    rows.some((r) => r.balikQc) && <span key="b" className="bdg t-bad">Balik QC</span>,
    rows.some((r) => r.inDraft) && <span key="d" className="bdg t-slate">Ada di Draft</span>,
    ...notes.map((n) => <span key={n}>{n}</span>),
  ].filter(Boolean);
  return parts.length ? <>{parts.reduce<React.ReactNode[]>((a, p, i) => (i ? [...a, " ", p] : [p]), [])}</> : <span className="dash">—</span>;
}

function Next({ row }: { row: BoardRow }) {
  return row.next ? (
    <>
      <span className="lab">{row.next.label}</span> {(row.next.exit === "Push" || row.next.exit === "BSTB") && <span className="uw-hint">{row.next.exit}</span>}
    </>
  ) : (
    <span className="dash">—</span>
  );
}

const EMPTY: Record<string, [string, string]> = {
  Grading: ["Tidak ada barang untuk digrading", "Barang yang proses Gradingnya dimulai muncul di sini. Klik barisnya untuk menggrading."],
  Mixing: ["Tidak ada barang untuk dicampur", "Barang yang proses Mixingnya dimulai muncul di sini. Klik barisnya untuk membuat Mixing."],
  JobOrder: ["Tidak ada barang untuk Job Order", "Hasil Mixing muncul di sini. Klik barisnya untuk membuat Job Order."],
  Assign: ["Tidak ada barang untuk dikerjakan", "Barang di proses Assign muncul di sini. Klik barisnya untuk mencatat Assign."],
  Work: ["Tidak ada barang di proses Cabut", "Barang masuk ke sini lewat Mulai Proses. Centang Job, lalu Mulai Cabut; yang sedang dikerjakan dicentang untuk Selesaikan."],
  QC: ["Tidak ada barang menunggu QC", "Hasil pekerjaan unit ini masuk ke sini. Klik barisnya untuk memeriksa."],
  Packing: ["Tidak ada barang untuk di-packing", "Barang yang sudah Mulai Proses masuk ke sini. Klik barisnya untuk membuat Packing."],
};

export function UnitBoard({
  unit,
  rows,
  incoming,
  transfers,
  lineTransfers,
  canReceive,
  can,
  canTakeIn,
  initialTab,
  running: runningRows = [],
}: {
  unit: BoardUnit;
  rows: BoardRow[];
  incoming: BoardIncoming[];
  transfers: IncomingTransfer[];
  lineTransfers: LineTransferRow[];
  canReceive: boolean;
  can: { grading: boolean; assign: boolean; qc: boolean; transfer: boolean; workStart: boolean; workFinish: boolean; jobOrder: boolean; mixing: boolean; packing: boolean; finishGoods: boolean };
  canTakeIn: boolean;
  initialTab: BoardTab;
  /** Rows a Cabut or a Job Order line already works; `teamWorkId` when that Cabut is a Team (P371). */
  running?: { id: number; teamWorkId: number | null }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<BoardTab>(initialTab);
  const [folded, setFolded] = useState(false);
  const [query, setQuery] = useState("");
  const [lineFilter, setLineFilter] = useState("");
  const [partaiFilter, setPartaiFilter] = useState("");
  // A No. Stok scanned that waits in several places: every one of them, to choose from.
  const [found, setFound] = useState<BoardRow[]>([]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [finishing, setFinishing] = useState(false);
  const [busy, setBusy] = useState(false);

  const all = groupsOf(rows);
  const stepOf = (id: number) => unit.steps.find((s) => s.id === id);
  const running = new Map(runningRows.map((r) => [r.id, r.teamWorkId]));
  const isRunning = (g: Group) => g.rows.some((r) => running.has(r.id));
  const tabRows = (t: BoardTab): Group[] => {
    if (t === "persiapan") return all.filter((g) => g.rows[0].stage === "Preparation");
    if (t === "qc") return all.filter((g) => g.rows[0].stage === "QcCheck");
    // BJL last, apart from what still goes on.
    if (t === "standby") return all.filter((g) => g.rows[0].stage === "StandBy").sort((a, b) => Number(a.rows[0].isBjl) - Number(b.rows[0].isBjl));
    const id = Number(t.slice(1));
    return all.filter((g) => g.rows[0].stage === "Working" && g.rows[0].stepId === id);
  };
  const tabOfGroup = (g: Group): BoardTab | null => {
    const r = g.rows[0];
    if (r.stage === "Preparation") return "persiapan";
    if (r.stage === "QcCheck") return "qc";
    if (r.stage === "StandBy") return "standby";
    if (r.stage === "Working") return `p${r.stepId}`;
    return null;
  };
  const here = tab === "masuk" ? [] : tabRows(tab);
  const stepProcess = tab[0] === "p" && tab !== "persiapan" ? stepOf(Number(tab.slice(1)))?.process : null;
  // Rows that are ticked rather than opened: Persiapan, for Mulai Proses; Cabut, for Mulai Cabut or Selesaikan.
  const ticking = tab === "persiapan" || stepProcess === "Work";

  const q = query.trim().toLowerCase();
  const hit = (g: Group) => !q || g.rows.some((r) => `${r.lotNo} ${r.jobNo ?? ""} ${r.itemLabel} ${r.itemName}`.toLowerCase().includes(q));
  const filtered = here.filter((g) => hit(g) && (!lineFilter || g.rows.some((r) => String(r.lineId) === lineFilter)) && (!partaiFilter || g.rows.some((r) => String(r.partaiId) === partaiFilter)));
  const page = usePaging(filtered.flatMap((g) => g.rows.map((row) => ({ g, row }))), `${tab}|${q}|${lineFilter}|${partaiFilter}`);
  const partaiOptions = [...new Map(here.flatMap((g) => g.rows).filter((r) => r.partaiNo).map((r) => [r.partaiId, r.partaiNo!])).entries()];
  const picked = ticking ? filtered.filter((g) => ticked.has(g.key)) : [];
  const pickedIds = picked.flatMap((g) => g.rows.map((r) => r.id)).join(",");
  const at = encodeURIComponent(unit.label);

  function choose(t: BoardTab) {
    setTab(t);
    setTicked(new Set());
  }

  function toggle(g: Group) {
    setTicked((s) => {
      // In the Cabut process one action at a time: rows waiting for a Cabut, or rows being worked.
      const n = new Set([...s].filter((k) => !here.some((x) => x.key === k) || isRunning(here.find((x) => x.key === k)!) === isRunning(g)));
      // A Team finishes together, so its rows are ticked together (P371).
      const teams = new Set(g.rows.flatMap((r) => (running.get(r.id) ? [running.get(r.id)] : [])));
      const keys = teams.size ? here.filter((x) => x.rows.some((r) => teams.has(running.get(r.id)))).map((x) => x.key) : [g.key];
      const on = !n.has(g.key);
      for (const k of keys) {
        if (on) n.add(k);
        else n.delete(k);
      }
      return n;
    });
  }

  /** A row opens the work of the stage it is in, or sends it on from Stand By (D1). */
  function open(g: Group, row: BoardRow = g.rows[0]) {
    const t = tabOfGroup(g);
    const ids = g.rows.map((r) => r.id).join(",");
    if (t === null) return toast("Dalam perjalanan", unit.endsLine ? "Barang ini menunggu diterima gudang Finish Goods." : "Barang ini menunggu diterima unit tujuan.");
    if (t !== tab) choose(t);
    if (t === "persiapan") {
      if (!can.transfer) return toast("Tidak diizinkan", "Anda tidak boleh memulai proses.", "err");
      return toggle(g);
    }
    if (t === "standby" && g.rows[0].isBjl) {
      if (!can.finishGoods) return toast("Tidak diizinkan", "Anda tidak boleh membuat BSTB Pengeluaran.", "err");
      return router.push(`/production/issue/return?unit=${at}&bucket=${ids}`);
    }
    if (t === "standby" && g.rows[0].next?.exit === "TransferLine") {
      if (!can.transfer) return toast("Tidak diizinkan", "Anda tidak boleh membuat Transfer Line.", "err");
      return router.push(`${LINE_TRANSFER_PATH}/new?unit=${at}&bucket=${ids}`);
    }
    if (t === "standby" && unit.endsLine) {
      if (!can.finishGoods) return toast("Tidak diizinkan", "Anda tidak boleh mengirim ke Finish Goods.", "err");
      return router.push(`/production/issue/finish-goods?unit=${at}&bucket=${ids}`);
    }
    if (t === "standby") {
      if (!can.transfer) return toast("Tidak diizinkan", "Anda tidak boleh membuat Push atau BSTB.", "err");
      return router.push(`/production/transfer/new?unit=${at}&bucket=${ids}`);
    }
    if (t === "qc") {
      if (!can.qc) return toast("Tidak diizinkan", "Anda tidak boleh membuat QC Check.", "err");
      return router.push(`/production/qc-check/new?bucket=${ids}`);
    }
    const p = stepOf(g.rows[0].stepId ?? 0)?.process;
    if (p === "Work") {
      if (!(isRunning(g) ? can.workFinish : can.workStart)) return toast("Tidak diizinkan", isRunning(g) ? "Anda tidak boleh menyelesaikan Cabut." : "Anda tidak boleh memulai Cabut.", "err");
      return toggle(g);
    }
    if (p === "Grading") {
      if (!can.grading) return toast("Tidak diizinkan", "Anda tidak boleh membuat No. Grading.", "err");
      return router.push(`/production/grading/new?${g.job ? `job=${g.job.id}` : `bucket=${g.rows[0].id}`}`);
    }
    if (p === "Packing") {
      if (!can.packing) return toast("Tidak diizinkan", "Anda tidak boleh membuat Packing.", "err");
      return router.push(`/production/packing/new?bucket=${row.id}`);
    }
    if (p === "Mixing") {
      if (!can.mixing) return toast("Tidak diizinkan", "Anda tidak boleh membuat Mixing.", "err");
      return router.push(`/production/mixing/new?${g.job ? `job=${g.job.id}` : `bucket=${g.rows[0].id}`}`);
    }
    if (p === "JobOrder") {
      if (!can.jobOrder) return toast("Tidak diizinkan", "Anda tidak boleh membuat Job Order.", "err");
      return router.push(`/production/job-order/new?unit=${at}&bucket=${ids}`);
    }
    if (p === "Assign") {
      if (!can.assign) return toast("Tidak diizinkan", "Anda tidak boleh mencatat Assign.", "err");
      return router.push(`/production/assign/new?bucket=${ids}`);
    }
    toast("Belum tersedia", `Proses ${p ? PROCESS_TEXT[p] : ""} belum dibangun.`);
  }

  /** Enter on an exact No. Job or No. Stok opens its work, wherever it waits (D1). */
  function onEnter() {
    const code = query.trim().toUpperCase();
    if (!code) return;
    const job = all.find((x) => x.job?.no.toUpperCase() === code);
    const hits = rows.filter((r) => r.lotNo.toUpperCase() === code);
    if (!job && hits.length > 1) {
      setQuery("");
      return setFound(hits);
    }
    const g = job ?? all.find((x) => x.rows.includes(hits[0]));
    if (g) {
      setQuery("");
      return open(g, hits[0]);
    }
    if (incoming.some((d) => d.no.toUpperCase() === code || d.lines.some((l) => l.lotNo.toUpperCase() === code))) {
      setQuery("");
      return choose("masuk");
    }
    toast("Tidak ditemukan", `${query.trim()} tidak ada di ${unit.label}.`, "err");
  }

  const sub = [
    unit.workstation,
    unit.lines.length ? `Line ${unit.lines.map((l) => l.name).join(", ")}` : null,
    [...unit.steps.map((s) => PROCESS_TEXT[s.process]), ...(unit.hasQc ? ["QC"] : [])].join(" › "),
    unit.checkpoint ? "Checkpoint: seluruh isi partai" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const standby = tab === "standby";
  // One main action per stage: it opens the document on this Unit, empty or with the ticked rows (the artifact's acts()).
  type Action = { label: string; icon: "layers" | "clip" | "check" | "clock" | "box" | "send" | "gear"; href?: string; run?: () => void; allowed: boolean; needsPick?: boolean };
  const pickedRunning = picked.some(isRunning);
  const action: Action | null =
    tab === "persiapan"
      ? { label: `Mulai Proses${picked.length > 1 ? ` (${picked.length})` : ""}`, icon: "gear", href: `/production/transfer/new?unit=${at}&start=1${pickedIds ? `&bucket=${pickedIds}` : ""}`, allowed: can.transfer }
      : tab === "qc"
        ? { label: "QC Check", icon: "check", href: `/production/qc-check/new?unit=${at}`, allowed: can.qc }
        : standby
          ? unit.endsLine
            ? { label: "Kirim ke Finish Goods", icon: "send", href: `/production/issue/finish-goods?unit=${at}`, allowed: can.finishGoods }
            : unit.endsStart
              ? { label: "Transfer Line", icon: "send", href: `${LINE_TRANSFER_PATH}/new?unit=${at}`, allowed: can.transfer }
              : { label: "Kirim", icon: "send", href: `/production/transfer/new?unit=${at}`, allowed: can.transfer }
          : stepProcess === "Work"
            ? pickedRunning
              ? { label: `Selesaikan${picked.length > 1 ? ` (${picked.length})` : ""}`, icon: "check", run: () => setFinishing(true), allowed: can.workFinish, needsPick: true }
              : { label: `Mulai Cabut${picked.length > 1 ? ` (${picked.length})` : ""}`, icon: "clock", href: `/production/work/new?unit=${at}${pickedIds ? `&bucket=${pickedIds}` : ""}`, allowed: can.workStart }
            : stepProcess
              ? ({
                  Mixing: { label: "Buat Mixing", icon: "layers" as const, href: `/production/mixing/new?unit=${at}`, allowed: can.mixing },
                  Grading: { label: "Buat Grading", icon: "layers" as const, href: `/production/grading/new?unit=${at}`, allowed: can.grading },
                  JobOrder: { label: "Buat Job Order", icon: "clip" as const, href: `/production/job-order/new?unit=${at}`, allowed: can.jobOrder },
                  Assign: { label: "Buat Assign", icon: "check" as const, href: `/production/assign/new?unit=${at}`, allowed: can.assign },
                  Work: null,
                  Packing: { label: "Buat Packing", icon: "box" as const, href: `/production/packing/new?unit=${at}`, allowed: can.packing },
                }[stepProcess] ?? null)
              : null;
  // Out of the line to a warehouse, from Persiapan or Stand By (P304).
  const canReturn = can.finishGoods && (standby || tab === "persiapan");

  async function finish() {
    setBusy(true);
    const ids = picked.flatMap((g) => g.rows.map((r) => r.id));
    const result = await closeWorkAction(ids, "finish", todayIso());
    setBusy(false);
    setFinishing(false);
    if (!result.ok) return toast("Belum bisa", Object.values(result.errors)[0] ?? "Periksa kembali.", "err");
    setTicked(new Set());
    toast("Pekerjaan selesai", result.message, "ok");
  }

  const empty: [string, string] =
    tab === "persiapan"
      ? ["Persiapan kosong", "Barang yang diterima unit ini menunggu di sini sampai prosesnya dimulai."]
      : tab === "standby"
        ? ["Stand By kosong", "Barang selesai dikerjakan muncul di sini. Klik barisnya untuk mengirim."]
        : tab === "qc"
          ? EMPTY.QC
          : EMPTY[stepProcess ?? "Assign"];
  const hint = tab === "persiapan" ? "Centang baris, lalu Mulai Proses." : stepProcess === "Work" ? "Centang Job yang belum dikerjakan untuk Mulai Cabut, atau yang sedang dikerjakan untuk Selesaikan. Cabut Team tercentang bersama." : stepProcess === "JobOrder" ? "Klik hasil Mixing untuk membuat Job Order." : standby ? (unit.endsStart ? "Klik baris untuk Transfer Line. BJL keluar lewat BSTB Pengeluaran." : "Tujuan mengikuti routing partai. BJL keluar lewat BSTB Pengeluaran.") : "Klik baris, atau tombol di atas untuk mengisi lewat baris input.";

  // The stages of the Unit, each a count of its rows, one per No. Stok.
  const count = (t: BoardTab) => (t === "masuk" ? incoming.length + transfers.length + lineTransfers.length : tabRows(t).reduce((a, g) => a + g.rows.length, 0));
  const procCount = unit.steps.reduce((a, s) => a + count(`p${s.id}`), 0);
  const node = (t: BoardTab, name: string, dot: React.ReactNode, sub = false) => {
    const n = count(t);
    return (
      <button key={t} type="button" className={`af-node${sub ? " af-sub" : ""}${n ? " has" : ""}${tab === t ? " on" : ""}`} aria-current={tab === t ? "step" : undefined} title={folded ? `${name} · ${n}` : undefined} onClick={() => choose(t)}>
        <span className="af-dot" data-n={n}>
          {dot}
        </span>
        <span className="af-nm">{name}</span>
        <span className="af-cnt">{n}</span>
      </button>
    );
  };

  return (
    <>
      <div className="ph">
        <div className="crumb">
          <span>Pengerjaan</span>
          <span>/</span>
          <Link href="/production/workspace">Workspace Unit</Link>
          <span>/</span>
          <span className="cur">{unit.label}</span>
        </div>
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="layers" size={16} />
            </span>
            {unit.name}
          </h1>
          {(action?.allowed || canReturn) && (
            <div className="ph-act">
              {canReturn && (
                <button className="btn" disabled={!here.length} onClick={() => router.push(`/production/issue/return?unit=${at}`)}>
                  <Icon name="down" size={15} /> BSTB Pengeluaran
                </button>
              )}
              {action?.allowed && (
                <button className="btn primary" disabled={!here.length || busy || (action.needsPick && !picked.length)} onClick={() => (action.run ? action.run() : router.push(action.href!))}>
                  <Icon name={action.icon} size={15} /> {action.label}
                </button>
              )}
            </div>
          )}
        </div>
        <p className="ph-sub">{sub}</p>
      </div>

      <div className="af-cols">
        <aside className={`card af${folded ? " min" : ""}`} aria-label="Alur Proses">
          <div className="af-h">
            <span>Alur Proses</span>
            <button type="button" className="btn ico" aria-label={folded ? "Buka panel" : "Lipat panel"} title={folded ? "Buka panel" : "Lipat panel"} onClick={() => setFolded((f) => !f)}>
              <Icon name={folded ? "expand" : "collapse"} size={14} />
            </button>
          </div>
          <nav className="af-list">
            {node("masuk", "Penerimaan", <Icon name="down" size={13} />)}
            {node("persiapan", "Persiapan", <Icon name="clock" size={13} />)}
            <div className={`af-node grp${procCount ? " has" : ""}`} title={folded ? `Proses · ${procCount}` : undefined}>
              <span className="af-dot" data-n={procCount}>
                <Icon name="gear" size={13} />
              </span>
              <span className="af-nm">Proses</span>
              <span className="af-cnt">{procCount}</span>
            </div>
            {unit.steps.map((s, i) => node(`p${s.id}`, PROCESS_TEXT[s.process], i + 1, true))}
            {unit.hasQc && node("qc", "QC Check", <Icon name="check" size={13} />)}
            {node("standby", "Stand By", <Icon name="send" size={13} />)}
          </nav>
        </aside>

        <div className="card">
          {tab !== "masuk" && (
            <>
              <div className="toolbar">
                <form
                  style={{ display: "contents" }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    onEnter();
                  }}
                >
                  <SearchField value={query} onChange={setQuery} placeholder="Cari atau scan No. Job, No. Stok, atau Item…" />
                </form>
                {unit.lines.length > 1 && (
                  <div style={{ width: 170 }}>
                    <Select variant="toolbar" value={lineFilter} onChange={setLineFilter} set={Boolean(lineFilter)} options={[{ value: "", label: "Line: semua" }, ...unit.lines.map((l) => ({ value: String(l.id), label: `Line: ${l.name}` }))]} />
                  </div>
                )}
                {partaiOptions.length > 1 && (
                  <div style={{ width: 220 }}>
                    <Select variant="toolbar" value={partaiFilter} onChange={setPartaiFilter} set={Boolean(partaiFilter)} options={[{ value: "", label: "Partai: semua" }, ...partaiOptions.map(([id, no]) => ({ value: String(id), label: no }))]} />
                  </div>
                )}
                <span className="uw-hint">{hint}</span>
                <span className="tspace" />
                <span className="count">
                  <b>{page.total}</b> No. Stok · <b>{filtered.filter((g) => g.job).length}</b> Job · qty <b>{formatQty(filtered.reduce((a, g) => a + g.qty, 0))}</b>
                </span>
              </div>

              {!filtered.length ? (
                <div className="empty">
                  <div className="ic">
                    <Icon name={standby ? "send" : "clip"} size={18} />
                  </div>
                  <h4>{empty[0]}</h4>
                  <p>{empty[1]}</p>
                </div>
              ) : (
                <>
                  <div className="tw">
                    <table className="grid" style={{ minWidth: standby ? 1060 : 940 }}>
                      <thead>
                        <tr>
                          {ticking && <th className="selchk" />}
                          <th style={{ width: 160 }}>No. Partai</th>
                          <th style={{ width: 144 }}>No. Job</th>
                          <th style={{ width: 160 }}>No. Stok</th>
                          <th>Nama Item</th>
                          <th className="num" style={{ width: 96 }}>Qty</th>
                          {standby && <th style={{ width: 130 }}>Tujuan</th>}
                          <th style={{ width: 96 }}>Sejak</th>
                          <th>Keterangan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {page.pageRows.map(({ g, row: r }) => {
                          return (
                            <tr key={r.id} className={ticked.has(g.key) ? "sel" : undefined} onClick={() => open(g, r)}>
                              {ticking && (
                                <td className="selchk">
                                  <input type="checkbox" checked={ticked.has(g.key)} readOnly aria-label={`Pilih ${g.job ? g.job.no : r.lotNo}`} />
                                </td>
                              )}
                              <td>
                                <PartaiCell row={r} />
                              </td>
                              <td>{r.jobNo ? <span className="mono">{r.jobNo}</span> : <span className="dash">—</span>}</td>
                              <td>
                                <span className="mono">{r.lotNo}</span>
                              </td>
                              <td>
                                {idc(r.itemLabel, r.itemName)}
                                {r.isBjl && <span className="bdg s-mute">BJL</span>}
                              </td>
                              <td className="num">
                                {formatQty(r.qty)} {r.uomLabel}
                              </td>
                              {standby && (
                                <td>
                                  <Next row={r} />
                                </td>
                              )}
                              <td>{r.since ? formatDate(r.since) : <span className="dash">—</span>}</td>
                              <td className="uw-note">
                                <Notes rows={[r]} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <Pager page={page.page} pages={page.pages} total={page.total} perPage={page.perPage} onPage={page.setPage} onPerPage={page.setPerPage} />
                </>
              )}
            </>
          )}

          {tab === "masuk" &&
            (count("masuk") ? (
              <div className="tw">
                <table className="grid" style={{ minWidth: 730 }}>
                  <thead>
                    <tr>
                      <th style={{ width: 184 }}>Nomor</th>
                      <th>Jenis</th>
                      <th style={{ width: 96 }}>Dari</th>
                      <th style={{ width: 92 }}>Tanggal</th>
                      <th className="num" style={{ width: 60 }}>Baris</th>
                      <th className="num" style={{ width: 72 }}>Qty</th>
                      <th style={{ width: 104 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {transfers.map((t) => (
                      <tr key={`t${t.id}`} onClick={() => router.push(`/production/transfer/${t.id}`)}>
                        <td>
                          <span className="lab">{t.no}</span>
                        </td>
                        <td>{TRANSFER_KIND_TEXT[t.kind]}</td>
                        <td>{t.fromLabel}</td>
                        <td>{formatDate(t.date)}</td>
                        <td className="num">{t.lines.length}</td>
                        <td className="num">{formatQty(t.lines.reduce((a, l) => a + l.qty, 0))}</td>
                        <td onClick={(e) => e.stopPropagation()}>{canReceive && <TransferReceiveButton id={t.id} subject={t.no} from={t.fromLabel} small />}</td>
                      </tr>
                    ))}
                    {lineTransfers.map((t) => (
                      <tr key={`l${t.id}`} onClick={() => router.push(`${LINE_TRANSFER_PATH}/${t.id}`)}>
                        <td>
                          <span className="lab">{t.no}</span>
                        </td>
                        <td>Transfer Line · {t.partaiNo}</td>
                        <td>{t.fromLabel}</td>
                        <td>{formatDate(t.date)}</td>
                        <td className="num">{t.lines}</td>
                        <td className="num">{formatQty(t.qty)}</td>
                        <td onClick={(e) => e.stopPropagation()}>{canReceive && <TransferReceiveButton id={t.id} subject={t.no} from={t.fromLabel} line small />}</td>
                      </tr>
                    ))}
                    {incoming.map((d) => (
                      <tr key={d.id} onClick={() => router.push(`${PRODUCTION_RECEIPT_PATH}/new?source=${d.id}`)}>
                        <td>
                          <span className="lab">{d.no}</span>
                        </td>
                        <td>{PRODUCTION_RECEIPT_PURPOSES[d.purpose]}</td>
                        <td>{d.warehouseName}</td>
                        <td>{formatDate(d.date)}</td>
                        <td className="num">{d.lines.length}</td>
                        <td className="num">{formatQty(d.lines.reduce((a, l) => a + l.qty, 0))}</td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {canTakeIn && (
                            <Link className="btn sm primary" href={`${PRODUCTION_RECEIPT_PATH}/new?source=${d.id}`}>
                              <Icon name="check" size={13} /> Terima
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                <div className="ic">
                  <Icon name="truck" size={18} />
                </div>
                <h4>Tidak ada kiriman yang menunggu</h4>
                <p>Barang dari Unit lain dalam Workstation yang sama masuk lewat Dokumen Push, langsung ke Persiapan tanpa Terima. Kiriman BSTB muncul di sini sampai diterima.</p>
              </div>
            ))}
        </div>
      </div>

      <Dialog
        open={found.length > 0}
        icon="layers"
        title={found[0]?.lotNo ?? ""}
        subtitle={`Ada di ${found.length} tempat. Klik yang akan dikerjakan.`}
        width={760}
        onClose={() => setFound([])}
      >
        <div className="tw boxed">
          <table className="grid" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th style={{ width: 140 }}>Tahap</th>
                <th>No. Partai</th>
                <th>No. Job</th>
                <th className="num" style={{ width: 110 }}>Qty</th>
              </tr>
            </thead>
            <tbody>
              {found.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => {
                    setFound([]);
                    open(all.find((g) => g.rows.includes(r))!, r);
                  }}
                >
                  <td>{r.stage === "Working" ? PROCESS_TEXT[stepOf(r.stepId ?? 0)?.process ?? "Assign"] : STAGE_TEXT[r.stage]}</td>
                  <td>
                    <PartaiCell row={r} />
                  </td>
                  <td>{r.jobNo ? <span className="mono">{r.jobNo}</span> : <span className="dash">—</span>}</td>
                  <td className="num">
                    {formatQty(r.qty)} {r.uomLabel}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Dialog>

      <ConfirmDialog
        open={finishing}
        icon="check"
        tone="brand"
        title={`Selesaikan ${picked.length} Job?`}
        subject={unit.label}
        body="Biaya Unit dibebankan (Cabut selalu proses pertama), dan Job masuk tahap berikutnya. Cabut Team selesai bersama semua Job-nya."
        confirmLabel="Ya, Selesai"
        busy={busy}
        onConfirm={finish}
        onCancel={() => setFinishing(false)}
      />
    </>
  );
}
