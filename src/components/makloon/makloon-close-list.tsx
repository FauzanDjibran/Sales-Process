"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Amount } from "@/components/ui/amount";
import { DocumentHeader } from "@/components/ui/document-header";
import { Select } from "@/components/ui/select";
import { formatQty } from "@/lib/format";
import type { MakloonCloseRow, MakloonPeriodState } from "@/lib/erp/makloon-close";

export const PERIOD_STATE_TONE: Record<MakloonPeriodState, string> = {
  Ditutup: "s-ok",
  "Siap Ditutup": "s-info",
  "Belum Bisa Ditutup": "s-warn",
  Berjalan: "s-info",
  "Belum Dimulai": "s-mute",
  "Tanpa Aktivitas": "s-mute",
};

const Dash = () => <span className="mut">—</span>;

/** Every fiscal period of a year with its Penutupan HPP Makloon state (the artifact's CloseList). */
export function MakloonCloseList({ years, yearId, rows }: { years: { id: number; name: string }[]; yearId: number | null; rows: MakloonCloseRow[] }) {
  const router = useRouter();
  const cell = (row: MakloonCloseRow, node: (f: NonNullable<MakloonCloseRow["figures"]>) => React.ReactNode) => <td className="num">{row.figures ? node(row.figures) : <Dash />}</td>;
  return (
    <>
      <DocumentHeader module="Makloon" icon="lock" title="Penutupan HPP Makloon" sub="Biaya produksi fiscal period menjadi nilai persediaan barang jadi; yang terjual menjadi HPP." />
      <div className="card">
        <div className="toolbar">
          <Select
            variant="toolbar"
            value={yearId ? String(yearId) : ""}
            options={years.map((y) => ({ value: String(y.id), label: `Tahun Fiskal: ${y.name}` }))}
            placeholder="Pilih Tahun Fiskal…"
            onChange={(v) => router.push(`/makloon/close?year=${v}`)}
          />
          <span className="tspace" />
          <span className="count">
            <b>{rows.filter((r) => r.state === "Ditutup").length}</b> dari {rows.length} fiscal period ditutup
          </span>
        </div>
        <div className="tw">
          <table className="grid reg" style={{ minWidth: 1220 }}>
            <thead>
              <tr>
                <th style={{ width: 150 }}>Fiscal Period</th>
                <th style={{ width: 150 }}>Status</th>
                <th className="num" style={{ width: 150 }}>Biaya Produksi</th>
                <th className="num" style={{ width: 140 }}>WIP Akhir</th>
                <th className="num" style={{ width: 120 }}>Hasil</th>
                <th className="num" style={{ width: 120 }}>Terjual</th>
                <th className="num" style={{ width: 150 }}>HPP</th>
                <th className="num" style={{ width: 150 }}>Persediaan Akhir</th>
                <th style={{ width: 160 }}>Journal</th>
                <th className="ra" style={{ width: 48 }} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.periodId} onClick={() => router.push(`/makloon/close/${r.periodId}`)}>
                  <td>
                    <Link className="lab" href={`/makloon/close/${r.periodId}`} onClick={(e) => e.stopPropagation()}>
                      {r.name}
                    </Link>
                  </td>
                  <td>
                    <span className={`bdg ${PERIOD_STATE_TONE[r.state]}`}>{r.state}</span>
                  </td>
                  {cell(r, (f) => <Amount value={f.cost} />)}
                  {cell(r, (f) => <Amount value={f.wipEnd} />)}
                  {cell(r, (f) => <span className="mny">{formatQty(f.tq)}</span>)}
                  {cell(r, (f) => <span className="mny">{formatQty(f.sold)}</span>)}
                  {cell(r, (f) => <Amount value={f.hpp} />)}
                  {cell(r, (f) => <Amount value={f.endV} />)}
                  <td>
                    {r.journal ? (
                      <Link className="mono" href={`/accounting/journal/${r.journal.id}`} onClick={(e) => e.stopPropagation()}>
                        {r.journal.no}
                      </Link>
                    ) : (
                      <Dash />
                    )}
                  </td>
                  <td className="acts ra">
                    <span className="ract">
                      <Link className="iact" title="Lihat detail" href={`/makloon/close/${r.periodId}`} onClick={(e) => e.stopPropagation()}>
                        <Icon name="eye" size={15} />
                      </Link>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
