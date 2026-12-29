import Link from "next/link";
import { Icon, type IconName } from "@/components/icon";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { idc, qtyText, ro } from "@/components/production/execution-text";
import { HANDOVER_STATUS_BADGE } from "@/lib/erp/production-handover-shape";
import { formatDate } from "@/lib/format";

export type HandoverDoc = {
  no: string;
  status: string;
  unitLabel: string;
  warehouseName: string;
  date: string;
  receivedAt: string | null;
  note: string | null;
  items: { lineNo: number; lotNo: string; itemName: string; uomLabel: string; jobNo?: string | null; partaiNo?: string | null; qty: number }[];
};

/** A Production Receipt or Production Issue, read (P317). No prices (P275). */
export function HandoverView({ doc, title, icon, base, purpose, statusText, badge = HANDOVER_STATUS_BADGE, warehouseLabel, reason, value, action }: { doc: HandoverDoc; title: string; icon: IconName; base: string; purpose: string; statusText: Record<string, string>; badge?: Record<string, string>; warehouseLabel: string; reason?: string | null; value?: string | null; action?: React.ReactNode }) {
  // Goods come in with a partai and no No. Job; they leave with both (P433).
  const byPartai = doc.items.some((i) => "partaiNo" in i);
  return (
    <>
      <div className="ph">
        <div className="crumb">
          <span>Dokumen</span>
          <span>/</span>
          <Link href={base}>{title}</Link>
          <span>/</span>
          <span className="cur">{doc.no}</span>
        </div>
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name={icon} size={16} />
            </span>
            <span className="docno">{doc.no}</span>
            <span className={`bdg ${badge[doc.status]}`}>{statusText[doc.status]}</span>
          </h1>
          <div className="ph-act">
            <Link className="btn" href={`/production/workspace/${encodeURIComponent(doc.unitLabel)}`}>
              Workspace {doc.unitLabel}
            </Link>
            {action}
          </div>
        </div>
      </div>
      <div className="card">
        <FormBody>
          <FormSection>
            <FormRow>
              <Field label="Tujuan" span={3}>{ro(purpose)}</Field>
              <Field label="Unit" span={3}>{ro(<span className="lab">{doc.unitLabel}</span>)}</Field>
              <Field label={warehouseLabel} span={3}>{ro(doc.warehouseName)}</Field>
              <Field label="Tanggal Kirim" span={3}>{ro(formatDate(doc.date))}</Field>
              <Field label="Diterima" span={3}>{doc.receivedAt ? ro(formatDate(doc.receivedAt)) : <div className="ro nil">belum</div>}</Field>
              {reason && <Field label="Alasan" span={3}>{ro(reason)}</Field>}
              {value && <Field label="Nilai" span={3}>{ro(value)}</Field>}
              <Field label="Catatan" span={12}>{doc.note ? <div className="ro multi">{doc.note}</div> : <div className="ro multi nil opt">tidak diisi</div>}</Field>
            </FormRow>
          </FormSection>
        </FormBody>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-h">
          <span className="ci">
            <Icon name="layers" size={15} />
          </span>
          <div className="ct">
            <h3>Barang</h3>
          </div>
        </div>
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th style={{ width: 44 }}>No</th>
                <th style={{ width: 200 }}>{byPartai ? "Partai" : "No. Job"}</th>
                <th>No. Stok</th>
                <th className="num" style={{ width: 130 }}>Jumlah</th>
              </tr>
            </thead>
            <tbody>
              {doc.items.map((l) => (
                <tr key={l.lineNo}>
                  <td className="no">{l.lineNo}</td>
                  <td>{(byPartai ? l.partaiNo : l.jobNo) ? <span className="mono">{byPartai ? l.partaiNo : l.jobNo}</span> : <span className="dash">—</span>}</td>
                  <td>{idc(l.lotNo, l.itemName)}</td>
                  <td className="num">
                    {qtyText(l.qty)} {l.uomLabel}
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
