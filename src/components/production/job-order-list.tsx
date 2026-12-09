"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Pager, usePaging } from "@/components/ui/pager";
import { SearchField } from "@/components/ui/search-field";
import type { JobOrderRow } from "@/lib/erp/production-job-order";
import { formatDate, formatQty } from "@/lib/format";

/** The register of Job Order: newest first, its status derived from its lines (P374). No prices (P275). */
export function JobOrderList({ rows: all, canCreate = false }: { rows: JobOrderRow[]; canCreate?: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => all.filter((r) => (!q || [r.no, r.unitLabel, r.partaiNo ?? ""].some((s) => s.toLowerCase().includes(q)))), [all, q]);
  const paging = usePaging(rows, q);

  return (
    <>
      <div className="ph">
        <div className="crumb">
          <span>Dokumen</span>
          <span>/</span>
          <span className="cur">Job Order</span>
        </div>
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="clip" size={16} />
            </span>
            Job Order
          </h1>
          {canCreate && (
            <div className="ph-act">
              <Link className="btn primary" href="/production/job-order/new">
                <Icon name="plus" size={15} /> Buat Job Order
              </Link>
            </div>
          )}
        </div>
        <p className="ph-sub">Dibuat di sini atau dari Workspace Unit. Tiap baris menjadi No. Stok baru dengan No. Job sendiri, Sedang Dikerjakan sampai diselesaikan.</p>
      </div>
      <div className="card">
        <div className="toolbar">
          <SearchField value={query} onChange={setQuery} placeholder="Cari nomor, unit, atau partai…" />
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
                    <th style={{ width: 250 }}>Nomor</th>
                    <th style={{ width: 110 }}>Status</th>
                    <th style={{ width: 100 }}>Tanggal</th>
                    <th style={{ width: 160 }}>Unit</th>
                    <th>Partai</th>
                    <th className="num" style={{ width: 110 }}>Job</th>
                    <th className="num" style={{ width: 96 }}>Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {paging.pageRows.map((r) => (
                    <tr key={r.id} onClick={() => router.push(`/production/job-order/${r.id}`)}>
                      <td>
                        <Link className="lab" href={`/production/job-order/${r.id}`} onClick={(e) => e.stopPropagation()}>
                          {r.no}
                        </Link>
                      </td>
                      <td>{r.status === "Running" ? <span className="bdg s-warn">Berjalan · {r.open}</span> : <span className="bdg s-ok">Selesai</span>}</td>
                      <td>{formatDate(r.date)}</td>
                      <td>
                        <span className="lab">{r.unitLabel}</span> {r.unitName}
                      </td>
                      <td>{r.partaiNo ? <span className="mono">{r.partaiNo}</span> : <span className="dash">—</span>}</td>
                      <td className="num">
                        {r.lines}
                      </td>
                      <td className="num">{r.qty ? formatQty(r.qty) : <span className="dash">—</span>}</td>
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
              <Icon name="clip" size={18} />
            </div>
            <h4>Belum ada dokumen</h4>
            <p>Buka proses Job Order sebuah Unit di Workspace dan klik hasil Mixing.</p>
          </div>
        )}
      </div>
    </>
  );
}
