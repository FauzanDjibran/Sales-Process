import Link from "next/link";
import { Icon } from "@/components/icon";
import { Amount } from "@/components/ui/amount";
import type { OpenBillRow } from "@/lib/erp/cash-bank-overview";
import { formatDate, formatNumber, todayIso } from "@/lib/format";

/**
 * One card above the Penerimaan / Pengeluaran register (P389): every document
 * still waiting, as Jenis Tagihan · Dokumen · Sisa, the due date under the
 * amount when it has one. The kind is written once, on its group's first row.
 */
export function OpenBillsCard({ rows, verb }: { rows: OpenBillRow[]; verb: "diterima" | "dibayar" }) {
  const today = todayIso();
  const late = rows.filter((r) => r.dueDate && r.dueDate < today).length;
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-h">
        <span className={`ci ${late ? "t-bad" : "t-info"}`}>
          <Icon name="file" size={15} />
        </span>
        <div className="ct">
          <h3>Tagihan Menunggu {verb === "diterima" ? "Diterima" : "Dibayar"}</h3>
          <p>
            {rows.length ? `${formatNumber(rows.length)} dokumen${late ? ` · ${formatNumber(late)} lewat jatuh tempo` : ""}` : `Tidak ada tagihan yang menunggu ${verb}.`}
          </p>
        </div>
      </div>
      {rows.length > 0 && (
        // shortcut: lists every open document; page it if the list grows to hundreds.
        <div className="tw" style={{ maxHeight: 280, overflowY: "auto" }}>
          <table className="grid">
            <thead>
              <tr>
                <th style={{ width: 200 }}>Jenis Tagihan</th>
                <th>Dokumen</th>
                <th className="num" style={{ width: 220 }}>
                  Sisa
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key} style={{ cursor: "default" }}>
                  <td>{i === 0 || rows[i - 1].kind !== r.kind ? <span className="bdg t-vio">{r.kind}</span> : null}</td>
                  <td>
                    <span className="idc">
                      <Link className="lab" href={r.href}>
                        {r.no}
                      </Link>
                      <span className="nm">{r.partner}</span>
                    </span>
                  </td>
                  <td className="num">
                    <Amount value={r.open} currency={r.currency} />
                    {r.dueDate && (
                      <span className="rsub">
                        Jatuh tempo {formatDate(r.dueDate)}
                        {r.dueDate < today && (
                          <>
                            {" "}
                            <span className="bdg t-bad">Lewat</span>
                          </>
                        )}
                      </span>
                    )}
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
