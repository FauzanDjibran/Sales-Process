"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { SearchField } from "@/components/ui/search-field";
import type { CardUnit, WorkspaceCards } from "@/lib/erp/production-workspace";

/**
 * The Workspace's Unit cards: information only — the Unit, its Workstation, its
 * processes in order and where it sits — never what it holds
 * (`Workspace-Alur-Proses-Plan.md` §2.4). Line tabs, a search, the Units before the
 * partai is born first (P379), then each Workstation.
 */
export const PROCESS_TEXT = { Grading: "Grading", Mixing: "Mixing", JobOrder: "Job Order", Assign: "Assign", Work: "Cabut", Packing: "Packing" } as const;

export function UnitCards({ data, own }: { data: WorkspaceCards; own: boolean }) {
  const [line, setLine] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const lineName = new Map(data.lines.map((l) => [l.id, l.name]));
  const onLine = (u: CardUnit, id: number | null) => id === null || u.pre || u.lineIds.includes(id);
  const q = query.trim().toLowerCase();
  const shown = data.units.filter((u) => onLine(u, line) && (!q || `${u.label} ${u.name}`.toLowerCase().includes(q)));
  const pre = shown.filter((u) => u.pre);
  const post = shown.filter((u) => !u.pre);
  const groups = [...new Set(post.map((u) => u.workstation ?? "Tanpa Workstation"))];

  const card = (u: CardUnit) => (
    <Link key={u.id} className="uw-card" href={`/production/workspace/${encodeURIComponent(u.label)}`}>
      <span className="uw-card-h">
        <span className="lab lg">{u.label}</span>
        <b>{u.name}</b>
        {u.workstation && <small>{u.workstation}</small>}
      </span>
      <span className="uw-steps">
        {[...u.steps.map((s) => PROCESS_TEXT[s.process]), ...(u.hasQc ? ["QC"] : [])].map((name, i, all) => (
          <span key={name} style={{ display: "contents" }}>
            <span className={name === "QC" ? "s qc" : "s"}>{name}</span>
            {i < all.length - 1 && <i>›</i>}
          </span>
        ))}
      </span>
      <span className="uw-tags">
        {u.pre ? (
          <span className="bdg t-slate">Sebelum Partai</span>
        ) : (
          u.lineIds.map((id) => (
            <span key={id} className="bdg t-acc">
              {lineName.get(id)}
            </span>
          ))
        )}
        {u.formsPartai && <span className="bdg t-info">Lahir Partai</span>}
        {u.checkpoint && <span className="bdg t-info">Checkpoint</span>}
        {u.allowRework && <span className="bdg t-slate">Reproses</span>}
      </span>
    </Link>
  );

  const tabs: [number | null, string, number][] = [
    [null, "Semua Line", data.units.length],
    ...data.lines.map((l) => [l.id, l.name, data.units.filter((u) => onLine(u, l.id)).length] as [number, string, number]),
  ];

  return (
    <>
      <div className="card" style={{ marginBottom: 14 }}>
        {data.lines.length > 0 && data.units.some((u) => !u.pre) && (
          <div className="qtabs" role="tablist">
            {tabs.map(([id, name, n]) => (
              <button key={id ?? "all"} type="button" role="tab" aria-selected={line === id} className={line === id ? "act" : ""} onClick={() => setLine(id)}>
                {name}
                <span className="n">{n}</span>
              </button>
            ))}
          </div>
        )}
        <div className="toolbar">
          <SearchField value={query} onChange={setQuery} placeholder="Cari kode atau nama Unit…" />
          <span className="uw-hint">{line === null ? "Unit sebelum partai dipakai semua line." : `Unit pada routing ${lineName.get(line)}, ditambah Unit sebelum partai.`}</span>
          <span className="tspace" />
          <span className="count">
            <b>{shown.length}</b> Unit
          </span>
        </div>
      </div>

      {!shown.length && (
        <div className="card">
          <div className="empty">
            <div className="ic">
              <Icon name="layers" size={18} />
            </div>
            <h4>{data.units.length ? "Tidak ada Unit yang cocok" : "Belum ada Unit untuk Anda"}</h4>
            <p>
              {data.units.length
                ? "Ubah pencarian atau tab Line."
                : own
                  ? "Minta administrator menugaskan Unit di form User, tab Unit Produksi."
                  : "Belum ada Unit yang aktif. Unit dibuat di ERP › Master › Produksi."}
            </p>
          </div>
        </div>
      )}

      {pre.length > 0 && (
        <section>
          <div className="uw-ws">Sebelum Partai</div>
          <div className="uw-grid">{pre.map(card)}</div>
        </section>
      )}
      {groups.map((g) => (
        <section key={g}>
          <div className="uw-ws">{g}</div>
          <div className="uw-grid">{post.filter((u) => (u.workstation ?? "Tanpa Workstation") === g).map(card)}</div>
        </section>
      ))}
    </>
  );
}
