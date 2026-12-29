"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Pager, usePaging } from "@/components/ui/pager";
import { SearchField } from "@/components/ui/search-field";
import type { LineTransferRow } from "@/lib/erp/production-line-transfer";
import { LINE_TRANSFER_PATH, TRANSFER_STATUS_TEXT, type TransferStatus } from "@/lib/erp/production-transfer-shape";
import { formatDate, formatQty } from "@/lib/format";

/** The register of Transfer Line (P433): status tabs with their counts, newest first. No prices (P275). */
const TABS: [TransferStatus | "", string][] = [
  ["InTransit", TRANSFER_STATUS_TEXT.InTransit],
  ["Received", TRANSFER_STATUS_TEXT.Received],
  ["", "Semua"],
];

export function LineTransferList({ rows: all, canCreate }: { rows: LineTransferRow[]; canCreate: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  // A queue opens on what still waits for Terima, when there is any.
  const [status, setStatus] = useState<string>(() => (all.some((r) => r.status === "InTransit") ? "InTransit" : ""));
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => all.filter((r) => (!status || r.status === status) && (!q || [r.no, r.partaiNo, r.lineName, r.fromLabel, r.toLabel].some((s) => s.toLowerCase().includes(q)))), [all, q, status]);
  const paging = usePaging(rows, `${q}|${status}`);

  return (
    <>
      <div className="ph">
        <div className="crumb">
          <span>Dokumen</span>
          <span>/</span>
          <span className="cur">Transfer Line</span>
        </div>
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="tree" size={16} />
            </span>
            Transfer Line
          </h1>
          {canCreate && (
            <div className="ph-act">
              <Link className="btn primary" href={`${LINE_TRANSFER_PATH}/new`}>
                <Icon name="plus" size={15} /> Buat Transfer Line
              </Link>
            </div>
          )}
        </div>
        <p className="ph-sub">Barang dari line Persiapan menjadi satu partai baru di line Lanjutan.</p>
      </div>
      <div className="card">
        <div className="qtabs" role="tablist">
          {TABS.map(([s, name]) => (
            <button key={s || "all"} type="button" role="tab" aria-selected={status === s} className={status === s ? "act" : ""} onClick={() => setStatus(s)}>
              {name}
              <span className="n">{all.filter((r) => !s || r.status === s).length}</span>
            </button>
          ))}
        </div>
        <div className="toolbar">
          <SearchField value={query} onChange={setQuery} placeholder="Cari nomor, partai, line, atau unit…" />
          <span className="tspace" />
          <span className="count">
            <b>{rows.length}</b> dokumen
          </span>
        </div>
        {rows.length ? (
          <>
            <div className="tw">
              <table className="grid" style={{ minWidth: 900 }}>
                <thead>
                  <tr>
                    <th style={{ width: 190 }}>Nomor</th>
                    <th style={{ width: 140 }}>Status</th>
                    <th style={{ width: 100 }}>Tanggal</th>
                    <th>Line Tujuan</th>
                    <th style={{ width: 180 }}>Partai</th>
                    <th style={{ width: 130 }}>Dari → Ke</th>
                    <th className="num" style={{ width: 56 }}>Job</th>
                    <th className="num" style={{ width: 84 }}>Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {paging.pageRows.map((r) => (
                    <tr key={r.id} onClick={() => router.push(`${LINE_TRANSFER_PATH}/${r.id}`)}>
                      <td>
                        <Link className="lab" href={`${LINE_TRANSFER_PATH}/${r.id}`} onClick={(e) => e.stopPropagation()}>
                          {r.no}
                        </Link>
                      </td>
                      <td>
                        <span className={`bdg ${r.status === "InTransit" ? "s-warn" : "s-ok"}`}>{TRANSFER_STATUS_TEXT[r.status]}</span>
                      </td>
                      <td>{formatDate(r.date)}</td>
                      <td>{r.lineName}</td>
                      <td className="mono">{r.partaiNo}</td>
                      <td>
                        <span className="lab">{r.fromLabel}</span> → <span className="lab">{r.toLabel}</span>
                      </td>
                      <td className="num">{r.lines}</td>
                      <td className="num">{formatQty(r.qty)}</td>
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
              <Icon name="tree" size={18} />
            </div>
            <h4>Belum ada dokumen</h4>
            <p>Buat dari sini, atau dari Stand By unit terakhir line Persiapan di Workspace.</p>
          </div>
        )}
      </div>
    </>
  );
}
