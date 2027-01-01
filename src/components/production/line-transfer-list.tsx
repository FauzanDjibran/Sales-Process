"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Pager, usePaging } from "@/components/ui/pager";
import { SearchField } from "@/components/ui/search-field";
import { qtyText } from "@/components/production/execution-parts";
import type { LineTransferRow, SpreadOrderWaiting } from "@/lib/erp/production-line-transfer";
import { dayName } from "@/lib/erp/production-spread-plan-shape";
import { LINE_TRANSFER_PATH, TRANSFER_STATUS_TEXT, type TransferStatus } from "@/lib/erp/production-transfer-shape";
import { formatDate, formatQty, todayIso } from "@/lib/format";

/**
 * The register of Transfer Line (P433): PPIC's orders still waiting (P437), earliest first, then what
 * was sent by status, newest first. An order is opened to be filled; nothing is made without one.
 * No prices (P275).
 */
type Tab = TransferStatus | "" | "waiting";
const TABS: [Tab, string][] = [
  ["waiting", "Perintah Menunggu"],
  ["InTransit", TRANSFER_STATUS_TEXT.InTransit],
  ["Received", TRANSFER_STATUS_TEXT.Received],
  ["", "Semua"],
];

export function LineTransferList({ rows: all, orders, canCreate, initialUnit = "" }: { rows: LineTransferRow[]; orders: SpreadOrderWaiting[]; canCreate: boolean; initialUnit?: string }) {
  const router = useRouter();
  const [query, setQuery] = useState(initialUnit);
  // It opens on what still waits, when there is any.
  const [status, setStatus] = useState<Tab>(() => (initialUnit || orders.length ? "waiting" : all.some((r) => r.status === "InTransit") ? "InTransit" : ""));
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => all.filter((r) => (!status || r.status === status) && (!q || [r.no, r.partaiNo, r.lineName, r.fromLabel, r.toLabel].some((s) => s.toLowerCase().includes(q)))), [all, q, status]);
  const waiting = useMemo(() => orders.filter((o) => !q || [o.planNo, o.unit.label, o.unit.name, o.line.label, o.line.name, ...o.boxes.flatMap((b) => [b.itemLabel, b.itemName])].some((s) => s.toLowerCase().includes(q))), [orders, q]);
  const paging = usePaging(rows, `${q}|${status}`);
  const orderPaging = usePaging(waiting, `${q}|${status}`);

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
        </div>
        <p className="ph-sub">Penyebaran mengisi perintah PPIC; satu perintah menjadi satu partai baru di line Lanjutan.</p>
      </div>
      <div className="card">
        <div className="qtabs" role="tablist">
          {TABS.map(([s, name]) => (
            <button key={s || "all"} type="button" role="tab" aria-selected={status === s} className={status === s ? "act" : ""} onClick={() => setStatus(s)}>
              {name}
              <span className="n">{s === "waiting" ? orders.length : all.filter((r) => !s || r.status === s).length}</span>
            </button>
          ))}
        </div>
        <div className="toolbar">
          <SearchField value={query} onChange={setQuery} placeholder="Cari nomor, partai, line, atau unit…" />
          <span className="tspace" />
          <span className="count">
            <b>{status === "waiting" ? waiting.length : rows.length}</b> {status === "waiting" ? "perintah" : "dokumen"}
          </span>
        </div>
        {status === "waiting" ? (
          waiting.length ? (
            <>
              <div className="tw">
                <table className="grid" style={{ minWidth: 960 }}>
                  <thead>
                    <tr>
                      <th style={{ width: 150 }}>Tanggal</th>
                      <th style={{ width: 190 }}>Planning</th>
                      <th style={{ width: 130 }}>Dari → Ke</th>
                      <th style={{ width: 120 }}>Line Tujuan</th>
                      <th>Barang dan Kotak</th>
                      <th className="num" style={{ width: 60 }}>Kotak</th>
                      <th style={{ width: 190 }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderPaging.pageRows.map((o) => {
                      const items = [...new Map(o.boxes.map((b) => [b.itemId, b])).values()];
                      return (
                        <tr key={o.id} style={canCreate ? undefined : { cursor: "default" }} onClick={() => canCreate && router.push(`${LINE_TRANSFER_PATH}/new?order=${o.id}`)}>
                          <td>
                            {canCreate ? (
                              <Link href={`${LINE_TRANSFER_PATH}/new?order=${o.id}`} onClick={(e) => e.stopPropagation()}>
                                {dayName(o.date)} {formatDate(o.date)}
                              </Link>
                            ) : (
                              `${dayName(o.date)} ${formatDate(o.date)}`
                            )}
                          </td>
                          <td className="mono">{o.planNo}</td>
                          <td>
                            <span className="lab">{o.unit.label}</span> → {o.toUnitLabel ? <span className="lab">{o.toUnitLabel}</span> : <span className="dash">—</span>}
                          </td>
                          <td>{o.line.name}</td>
                          <td style={{ whiteSpace: "normal" }}>
                            {items.map((i) => (
                              <div key={i.itemId}>
                                {i.itemName}{" "}
                                <span className="uw-hint">
                                  {o.boxes.filter((b) => b.itemId === i.itemId).map((b) => qtyText(b.qty)).join(" · ")} {i.uomLabel}
                                </span>
                              </div>
                            ))}
                          </td>
                          <td className="num">{o.boxes.length}</td>
                          <td style={{ whiteSpace: "normal" }}>
                            <span className={`bdg ${o.short.length ? "s-warn" : "s-ok"}`}>{o.short.length ? "Stok belum cukup" : "Siap"}</span> {o.date < todayIso() && <span className="bdg t-warn">Terlambat</span>}
                            {o.short.map((s) => {
                              const i = items.find((x) => x.itemId === s.itemId)!;
                              return (
                                <div key={s.itemId} className="uw-hint">
                                  kurang {qtyText(s.qty)} {i.uomLabel} {i.itemLabel}
                                </div>
                              );
                            })}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pager page={orderPaging.page} pages={orderPaging.pages} total={orderPaging.total} perPage={orderPaging.perPage} onPage={orderPaging.setPage} onPerPage={orderPaging.setPerPage} />
            </>
          ) : (
            <div className="empty">
              <div className="ic">
                <Icon name="cal" size={18} />
              </div>
              <h4>Tidak ada perintah yang menunggu</h4>
              <p>Perintah muncul di sini setelah PPIC merilis Planning Penyebaran.</p>
            </div>
          )
        ) : rows.length ? (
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
            <p>Buka perintah di tab Perintah Menunggu untuk mengisi dan mengirimnya.</p>
          </div>
        )}
      </div>
    </>
  );
}
