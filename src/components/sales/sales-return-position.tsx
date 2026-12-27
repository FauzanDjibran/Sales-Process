import Link from "next/link";
import { Icon } from "@/components/icon";
import { DECISION_SIDE, type DecisionSide } from "@/components/sales/return-decision-side";
import type { ReturnPosition } from "@/lib/erp/return-decision";
import { RETURN_DECISION_STATUS_BADGE, RETURN_DECISION_STATUS_TEXT, RETURN_OUTCOMES, RETURN_OUTCOME_TEXT } from "@/lib/erp/return-decision-workflow";
import { formatDate, formatQty } from "@/lib/format";

/**
 * Posisi Retur (SR48): per item, what came back (or, for a Purchase Return, was sent back) and where it stands — read
 * only, composed by the page from the Keputusan Retur module. An outcome reads
 * what was carried out over what was decided.
 */
export function SalesReturnPositionCard({ position, side = "sales" }: { position: ReturnPosition; side?: DecisionSide }) {
  const qty = (n: number) => (n ? <span className="mny">{formatQty(n)}</span> : <span className="dash">—</span>);
  return (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="clip" size={15} />
        </span>
        <div className="ct">
          <h3>Posisi Retur</h3>
          <p>Ganti Uang, Ganti Barang dan Dikembalikan dibaca dijalankan / diputuskan. Sebelum Invoice tidak perlu keputusan.</p>
        </div>
      </div>
      {position.rows.length ? (
        <div className="tw">
          <table className="grid" style={{ minWidth: 960 }}>
            <thead>
              <tr>
                <th>Barang</th>
                <th className="num" style={{ width: 120 }}>
                  {DECISION_SIDE[side].moved}
                </th>
                <th className="num" style={{ width: 130 }}>
                  Sebelum Invoice
                </th>
                <th className="num" style={{ width: 140 }}>
                  Belum Diputuskan
                </th>
                {RETURN_OUTCOMES.map((o) => (
                  <th key={o} className="num" style={{ width: 130 }}>
                    {RETURN_OUTCOME_TEXT[o]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {position.rows.map((r) => (
                <tr key={r.itemId} style={{ cursor: "default" }}>
                  <td>
                    <span className="idc">
                      <span className="lab">{r.itemLabel}</span>
                      <span className="nm">{r.itemName}</span>
                    </span>
                  </td>
                  <td className="num">
                    <span className="mny">
                      {formatQty(r.received)} {r.uomLabel}
                    </span>
                  </td>
                  <td className="num">{qty(r.unbilled)}</td>
                  <td className="num">{qty(r.waiting)}</td>
                  {RETURN_OUTCOMES.map((o) => (
                    <td key={o} className="num">
                      {r.outcomes[o].decided ? (
                        <span className="mny">
                          {formatQty(r.outcomes[o].done)} / {formatQty(r.outcomes[o].decided)}
                        </span>
                      ) : (
                        <span className="dash">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="fnote">{DECISION_SIDE[side].positionEmpty}</p>
      )}
      {position.decisions.length > 0 && (
        <div className="tw">
          <table className="grid">
            <thead>
              <tr>
                <th style={{ width: 170 }}>{DECISION_SIDE[side].title}</th>
                <th style={{ width: 120 }}>Status</th>
                <th>Tanggal</th>
              </tr>
            </thead>
            <tbody>
              {position.decisions.map((d) => (
                <tr key={d.id} style={{ cursor: "default" }}>
                  <td>
                    <Link className="lab" href={`${DECISION_SIDE[side].path}/${d.id}`}>
                      {d.no}
                    </Link>
                  </td>
                  <td>
                    <span className={`bdg ${RETURN_DECISION_STATUS_BADGE[d.status]}`}>{RETURN_DECISION_STATUS_TEXT[d.status]}</span>
                  </td>
                  <td>{formatDate(d.date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
