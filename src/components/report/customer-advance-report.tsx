import Link from "next/link";
import { Icon } from "@/components/icon";
import { ReportSummary } from "@/components/report/report-summary";
import { documentHref } from "@/lib/erp/document-links";
import type { ArItemRow } from "@/lib/erp/ar-item";
import { Amount } from "@/components/ui/amount";
import { formatDate, formatReport } from "@/lib/format";

/**
 * Uang Muka Customer (P75) — every advance received and not yet used by an
 * invoice, one block per customer, at the date asked about. Amounts are the
 * DPP part (P73), which is what the Uang Muka Penjualan account holds, so each
 * customer's open total is checked against that account's balance for them.
 */
export type AdvanceReconciliation =
  | { ok: true; accountLabel: string; accountName: string; byPartner: Record<number, number> }
  | { ok: false; missing: string };

const money = (n: number) => formatReport(n, "IDR");

export function CustomerAdvanceReport({
  rows,
  gl,
  orderNos,
}: {
  rows: ArItemRow[];
  gl: AdvanceReconciliation;
  /**
   * The agreement's number by `table:id` — a PO Customer or a Pengajuan
   * Perizinan (P137) — composed by the page (each is another module's).
   */
  orderNos: Record<string, string>;
}) {
  if (!rows.length) {
    return (
      <div className="empty sm">
        <div className="ic">
          <Icon name="wallet" size={20} />
        </div>
        <h4>Tidak ada uang muka terbuka</h4>
        <p>Pada tanggal ini tidak ada uang muka customer yang sudah diterima dan belum dipakai invoice.</p>
      </div>
    );
  }
  // One group per customer, in label order — not in the order their first item happens to be read.
  const partners = [...new Map(rows.map((r) => [r.partnerId, r])).values()].sort((a, b) => a.partnerLabel.localeCompare(b.partnerLabel));
  const grand = rows.reduce((a, r) => a + r.open, 0);
  const glGrand = gl.ok ? partners.reduce((a, p) => a + (gl.byPartner[p.partnerId] ?? 0), 0) : 0;

  return (
    <>
      {partners.map((p) => {
        const mine = rows.filter((r) => r.partnerId === p.partnerId);
        const open = mine.reduce((a, r) => a + r.open, 0);
        const received = mine.reduce((a, r) => a + r.original, 0);
        const used = mine.reduce((a, r) => a + r.settled, 0);
        const glBal = gl.ok ? gl.byPartner[p.partnerId] ?? 0 : null;
        const off = glBal !== null && Math.round(glBal * 100) !== Math.round(open * 100);
        return (
          <div className="cblock" key={p.partnerId}>
            <div className="cbh">
              <b>{p.partnerLabel}</b>
              <span className="cbn">
                {p.partnerName} · {mine.length} uang muka
              </span>
              <ReportSummary
                figures={[
                  { label: "Diterima", value: money(received) },
                  { label: "Dipakai / Dikembalikan", value: money(used), zero: !used },
                  { label: "Sisa", value: money(open), key: true },
                ]}
              />
            </div>
            <div className="tw">
              <table className="grid">
                <thead>
                  <tr>
                    <th style={{ width: 96 }}>Tanggal</th>
                    <th style={{ width: 150 }}>AR Item</th>
                    <th style={{ width: 150 }}>Tagihan</th>
                    <th style={{ width: 150 }}>Penerimaan</th>
                    <th>PO Customer / Pengajuan</th>
                    <th className="num" style={{ width: 130 }}>Diterima (DPP)</th>
                    <th className="num" style={{ width: 170 }}>Dipakai / Dikembalikan</th>
                    <th className="num" style={{ width: 130 }}>Sisa</th>
                  </tr>
                </thead>
                <tbody>
                  {mine.map((r) => (
                    <tr key={r.id} style={{ cursor: "default" }}>
                      <td className="mono mut" style={{ fontSize: "11.5px" }}>{formatDate(r.date)}</td>
                      <td>
                        <span className="lab">{r.arItemNo}</span>
                      </td>
                      <td>
                        <DocLink table={r.sourceTable} id={r.sourceId} no={r.sourceNo} />
                      </td>
                      <td>
                        <DocLink table={r.createdByTable} id={r.createdById} no={r.createdByNo} />
                      </td>
                      <td>
                        <DocLink table={r.scopeTable} id={r.scopeId} no={r.scopeId ? (orderNos[`${r.scopeTable}:${r.scopeId}`] ?? null) : null} />
                      </td>
                      <td className="num"><Amount value={r.original} nil="dash" ledger /></td>
                      <td className="num">{r.settled ? <Amount value={r.settled} nil="dash" ledger /> : <span className="dash">—</span>}</td>
                      <td className="num"><b><Amount value={r.open} nil="dash" ledger /></b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {off && (
              <div className="nbox warn slim">
                <span className="ni"><Icon name="warn" size={14} /></span>
                <div>
                  <b>Tidak cocok dengan account {gl.ok ? gl.accountLabel : ""}: saldo customer ini di General Ledger {money(glBal ?? 0)}.</b>
                  <p>Selisih {money((glBal ?? 0) - open)} — periksa journal manual pada account Uang Muka Penjualan untuk customer ini.</p>
                </div>
              </div>
            )}
          </div>
        );
      })}
      <div className="cblock">
        <div className="cbh">
          <b>Total</b>
          <span className="cbn">{partners.length} customer</span>
          <ReportSummary
            figures={[
              ...(gl.ok ? [{ label: `GL ${gl.accountLabel}`, value: money(glGrand) }] : []),
              { label: "Sisa Uang Muka", value: money(grand), key: true },
            ]}
          />
        </div>
      </div>
      {!gl.ok && (
        <div className="nbox warn slim">
          <span className="ni"><Icon name="warn" size={14} /></span>
          <div>
            <b>Tidak dapat dicocokkan dengan General Ledger.</b>
            <p>{gl.missing}</p>
          </div>
        </div>
      )}
    </>
  );
}

/** A document number, linked to its page where it has one. */
export function DocLink({ table, id, no }: { table: string | null; id: number | null; no: string | null }) {
  if (!no) return <span className="dash">—</span>;
  const href = documentHref(table, id);
  return href ? (
    <Link className="lab" href={href}>
      {no}
    </Link>
  ) : (
    <span className="lab">{no}</span>
  );
}
