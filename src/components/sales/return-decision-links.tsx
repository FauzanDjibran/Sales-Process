import Link from "next/link";
import { Icon } from "@/components/icon";
import { formatDate } from "@/lib/format";

export type DecisionLink = { kind: "credit" | "delivery"; id: number; no: string; date: string; status: "Draft" | "Posted" | "Cancelled" };

const KIND: Record<DecisionLink["kind"], { label: string; href: string }> = {
  credit: { label: "Credit Note Penjualan", href: "/finance/invoice/credit-note" },
  delivery: { label: "Delivery Note", href: "/inventory/delivery-note" },
};
const STATUS: Record<DecisionLink["status"], [string, string]> = { Draft: ["Draft", "s-warn"], Posted: ["Diposting", "s-ok"], Cancelled: ["Dibatalkan", "s-mute"] };

/** The Credit Notes and Delivery Notes that carry a Keputusan Retur out: other modules' documents, linked and never embedded; the page composes them. */
export function ReturnDecisionLinksCard({ links }: { links: DecisionLink[] }) {
  return (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="link" size={15} />
        </span>
        <div className="ct">
          <h3>Dokumen Terkait</h3>
          <p>Ganti Uang dijalankan Credit Note; Ganti Barang dan Dikembalikan dijalankan Delivery Note.</p>
        </div>
      </div>
      {links.length === 0 ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="link" size={18} />
          </div>
          <h4>Belum dijalankan</h4>
          <p>Credit Note dan Delivery Note yang dibuat dari keputusan ini akan muncul di sini.</p>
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
