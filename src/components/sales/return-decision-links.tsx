import Link from "next/link";
import { Icon } from "@/components/icon";
import { DECISION_SIDE, type DecisionSide } from "@/components/sales/return-decision-side";
import { formatDate } from "@/lib/format";

export type DecisionLink = { kind: "credit" | "delivery" | "purchase-credit" | "receipt"; id: number; no: string; date: string; status: "Draft" | "Posted" | "Cancelled" };

const KIND: Record<DecisionLink["kind"], { label: string; href: string }> = {
  credit: { label: "Credit Note Penjualan", href: "/finance/invoice/credit-note" },
  delivery: { label: "Delivery Note", href: "/inventory/delivery-note" },
  "purchase-credit": { label: "Credit Note Pembelian", href: "/finance/invoice/purchase-credit-note" },
  receipt: { label: "Receipt Note", href: "/inventory/receipt-note" },
};
const STATUS: Record<DecisionLink["status"], [string, string]> = { Draft: ["Draft", "s-warn"], Posted: ["Diposting", "s-ok"], Cancelled: ["Dibatalkan", "s-mute"] };

/** What carries a Keputusan Retur out: other modules' documents, linked and never embedded; the page composes them. */
export function ReturnDecisionLinksCard({ links, side = "sales" }: { links: DecisionLink[]; side?: DecisionSide }) {
  return (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="link" size={15} />
        </span>
        <div className="ct">
          <h3>Dokumen Terkait</h3>
          <p>{DECISION_SIDE[side].linksHelp}</p>
        </div>
      </div>
      {links.length === 0 ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="link" size={18} />
          </div>
          <h4>Belum dijalankan</h4>
          <p>{DECISION_SIDE[side].linksEmpty}</p>
        </div>
      ) : (
        <div className="tw">
          <table className="grid" style={{ minWidth: 560 }}>
            <thead>
              <tr>
                <th>Dokumen</th>
                <th style={{ width: 200 }}>Jenis</th>
                <th style={{ width: 120 }}>Tanggal</th>
                <th style={{ width: 120 }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {links.map((l) => (
                <tr key={`${l.kind}${l.id}`} style={{ cursor: "default" }}>
                  <td>
                    <Link className="drl" href={`${KIND[l.kind].href}/${l.id}`}>
                      <span className="mono">{l.no}</span>
                    </Link>
                  </td>
                  <td>{KIND[l.kind].label}</td>
                  <td>{formatDate(l.date)}</td>
                  <td>
                    <span className={`bdg ${STATUS[l.status][1]}`}>{STATUS[l.status][0]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
