import { Icon } from "@/components/icon";
import { ReportSummary } from "@/components/report/report-summary";
import type { ValuationRow } from "@/lib/erp/stock-report";
import { Amount } from "@/components/ui/amount";
import { formatReport, formatPrice, formatQty } from "@/lib/format";

/**
 * Nilai Persediaan (P120): a matrix over its items, a pool being one per item
 * over every warehouse. Kartu Nilai Persediaan is in `valuation-card-report.tsx`,
 * Kartu Stok and Saldo Stok in `stock-card-reports.tsx`. Quantities are in each
 * item's base unit; value is whole rupiah.
 */

const qty = (n: number) => {
  const text = formatQty(Math.abs(n));
  return n === 0 ? "—" : n < 0 ? `(${text})` : text;
};
const money = (n: number) => formatReport(n, "IDR");

export function Mismatch({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="nbox warn slim">
      <span className="ni">
        <Icon name="warn" size={14} />
      </span>
      <div>
        <b>Saldo tersimpan tidak cocok dengan jumlah mutasi.</b>
        <p>Saldo stok yang tersimpan berbeda dari penjumlahan buku-nya. Angka di atas dibaca dari buku; selisih ini perlu diperiksa.</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------ Nilai Persediaan

export type InventoryGl = { ok: true; label: string; balance: number } | { ok: false; missing: string };

export function ValuationBody({ rows, gl, reconciles }: { rows: ValuationRow[]; gl: InventoryGl; reconciles: boolean }) {
  const total = rows.reduce((s, r) => s + r.value, 0);
  return (
    <>
      <div className="cblock">
        <div className="cbh">
          <b>Nilai Persediaan</b>
          <span className="cbn">{rows.length} barang · rata-rata bergerak</span>
          <ReportSummary
            figures={[
              { label: "Total Nilai", value: money(total), key: true },
              ...(gl.ok
                ? [
                    { label: `Buku Besar ${gl.label}`, value: money(gl.balance) },
                    { label: "Selisih", value: money(total - gl.balance), zero: total === gl.balance, negative: total !== gl.balance },
                  ]
                : []),
            ]}
          />
        </div>
        <div className="tw">
          <table className="grid" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Barang</th>
                <th style={{ width: 80 }}>Satuan</th>
                <th className="num" style={{ width: 130 }}>Jumlah</th>
                <th className="num" style={{ width: 130 }}>Rata-rata</th>
                <th className="num" style={{ width: 150 }}>Nilai</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.itemId} style={{ cursor: "default" }}>
                  <td>
                    <span className="idc">
                      <span className="lab">{r.itemLabel}</span>
                      <span className="nm">{r.itemName}</span>
                    </span>
                  </td>
                  <td>
                    <span className="lab">{r.uomLabel}</span>
                  </td>
                  <td className="num">
                    <span className="mny">{qty(r.qty)}</span>
                  </td>
                  <td className="num">
                    <Average value={r.average} />
                  </td>
                  <td className="num">
                    <Amount value={r.value} nil="dash" ledger />
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="mut" style={{ textAlign: "center" }}>
                    Tidak ada persediaan pada tanggal ini.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="totrow">
                <td colSpan={4}>Total</td>
                <td className="num">
                  <b><Amount value={total} nil="dash" ledger /></b>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      {!gl.ok && (
        <div className="nbox warn slim">
          <span className="ni">
            <Icon name="warn" size={14} />
          </span>
          <div>
            <b>Tidak dicocokkan dengan Buku Besar.</b>
            <p>{gl.missing}</p>
          </div>
        </div>
      )}
      <Mismatch show={!reconciles} />
    </>
  );
}

/** A value per unit in two decimals, in full under the pointer. */
export function Average({ value }: { value: number }) {
  return (
    <span className="mny" title={formatPrice(value)}>
      {formatPrice(Math.round(value * 100) / 100)}
    </span>
  );
}
