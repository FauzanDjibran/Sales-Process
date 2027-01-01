"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Pager, usePaging } from "@/components/ui/pager";
import { SearchField } from "@/components/ui/search-field";
import type { SpreadPlanRow } from "@/lib/erp/production-spread-plan";
import { SPREAD_PLAN_PATH, SPREAD_PLAN_STATUS_BADGE, SPREAD_PLAN_STATUS_TEXT, type SpreadPlanStatus } from "@/lib/erp/production-spread-plan-shape";
import { formatDate } from "@/lib/format";

/** The register of Planning Penyebaran (P437): status tabs with their counts, latest period first. */
const TABS: (SpreadPlanStatus | "")[] = ["Draft", "Released", "Cancelled", ""];

export function SpreadPlanList({ rows: all, canCreate }: { rows: SpreadPlanRow[]; canCreate: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<SpreadPlanStatus | "">("");
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => all.filter((r) => (!status || r.status === status) && (!q || [r.no, r.unitLabel, r.unitName].some((s) => s.toLowerCase().includes(q)))), [all, q, status]);
  const paging = usePaging(rows, `${q}|${status}`);

  return (
    <>
      <div className="ph">
        <div className="crumb">
          <span>Dokumen</span>
          <span>/</span>
          <span className="cur">Planning Penyebaran</span>
        </div>
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="cal" size={16} />
            </span>
            Planning Penyebaran
          </h1>
          {canCreate && (
            <div className="ph-act">
              <Link className="btn primary" href={`${SPREAD_PLAN_PATH}/new`}>
                <Icon name="plus" size={15} /> Buat Planning Penyebaran
              </Link>
            </div>
          )}
        </div>
        <p className="ph-sub">Perintah PPIC ke Penyebaran, per tanggal dan line tujuan.</p>
      </div>
      <div className="card">
        <div className="qtabs" role="tablist">
          {TABS.map((s) => (
            <button key={s || "all"} type="button" role="tab" aria-selected={status === s} className={status === s ? "act" : ""} onClick={() => setStatus(s)}>
              {s ? SPREAD_PLAN_STATUS_TEXT[s] : "Semua"}
              <span className="n">{all.filter((r) => !s || r.status === s).length}</span>
            </button>
          ))}
        </div>
        <div className="toolbar">
          <SearchField value={query} onChange={setQuery} placeholder="Cari nomor atau unit…" />
          <span className="tspace" />
          <span className="count">
            <b>{rows.length}</b> dokumen
          </span>
        </div>
        {rows.length ? (
          <>
            <div className="tw">
              <table className="grid" style={{ minWidth: 820 }}>
                <thead>
                  <tr>
                    <th style={{ width: 200 }}>Nomor</th>
                    <th style={{ width: 120 }}>Status</th>
                    <th style={{ width: 210 }}>Periode</th>
                    <th>Unit Asal</th>
                    <th className="num" style={{ width: 90 }}>Perintah</th>
                    <th className="num" style={{ width: 100 }}>Menunggu</th>
                    <th className="num" style={{ width: 80 }}>Kotak</th>
                  </tr>
                </thead>
                <tbody>
                  {paging.pageRows.map((r) => (
                    <tr key={r.id} onClick={() => router.push(`${SPREAD_PLAN_PATH}/${r.id}`)}>
                      <td>
                        <Link className="lab" href={`${SPREAD_PLAN_PATH}/${r.id}`} onClick={(e) => e.stopPropagation()}>
                          {r.no}
                        </Link>
                      </td>
                      <td>
                        <span className={`bdg ${SPREAD_PLAN_STATUS_BADGE[r.status]}`}>{SPREAD_PLAN_STATUS_TEXT[r.status]}</span>
                      </td>
                      <td>
                        {formatDate(r.dateFrom)} – {formatDate(r.dateTo)}
                      </td>
                      <td>
                        <span className="lab">{r.unitLabel}</span> {r.unitName}
                      </td>
                      <td className="num">{r.orders}</td>
                      <td className="num">{r.open || <span className="dash">—</span>}</td>
                      <td className="num">{r.boxes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={paging.page} pages={paging.pages} total={paging.total} perPage={paging.perPage} onPage={paging.setPage} onPerPage={paging.setPerPage} />
          </>
        ) : (
          <div className="empty">
            <div className="ic">
              <Icon name="cal" size={18} />
            </div>
            <h4>Belum ada planning</h4>
            <p>PPIC membuat satu planning untuk satu periode, lalu merilisnya ke Penyebaran.</p>
          </div>
        )}
      </div>
    </>
  );
}
