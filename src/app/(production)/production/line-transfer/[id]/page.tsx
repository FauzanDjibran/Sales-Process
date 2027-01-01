import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icon";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs } from "@/components/ui/form-tabs";
import { idc, qtyText, ro } from "@/components/production/execution-text";
import { TransferReceiveButton } from "@/components/production/transfer-receive-button";
import { requirePermission } from "@/lib/erp/auth";
import { unitIdsOf } from "@/lib/erp/production-access";
import { getLineTransfer } from "@/lib/erp/production-line-transfer";
import { SPREAD_PLAN_PATH, dayName } from "@/lib/erp/production-spread-plan-shape";
import { LINE_TRANSFER_PATH, TRANSFER_STATUS_TEXT } from "@/lib/erp/production-transfer-shape";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PRODUCTION_TRANSFER_VIEW", LINE_TRANSFER_PATH);
  const doc = await getLineTransfer(Number(id));
  if (!doc) notFound();
  const own = await unitIdsOf(actor);
  if (own && !own.includes(doc.fromUnitId) && !own.includes(doc.toUnitId)) notFound();
  const waiting = doc.status === "InTransit";
  const mine = !own || own.includes(doc.toUnitId);
  const at = waiting ? doc.toLabel : doc.fromLabel;
  return (
    <>
      <div className="ph">
        <div className="crumb">
          <span>Dokumen</span>
          <span>/</span>
          <Link href={LINE_TRANSFER_PATH}>Transfer Line</Link>
          <span>/</span>
          <span className="cur">{doc.no}</span>
        </div>
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="tree" size={16} />
            </span>
            <span className="docno">{doc.no}</span>
            <span className={`bdg ${waiting ? "s-warn" : "s-ok"}`}>{TRANSFER_STATUS_TEXT[doc.status]}</span>
          </h1>
          <div className="ph-act">
            <Link className="btn" href={`/production/workspace/${encodeURIComponent(at)}`}>
              Workspace {at}
            </Link>
            {waiting && mine && actor.permissions.has("PRODUCTION_TRANSFER_RECEIVE") && <TransferReceiveButton id={doc.id} subject={doc.no} from={doc.fromLabel} line />}
          </div>
        </div>
      </div>
      <div className="card">
        <FormBody>
          <FormSection title="Pengiriman">
            <FormRow>
              <Field label="Tanggal" span={3}>
                {ro(formatDate(doc.date))}
              </Field>
              <Field label="Unit Asal" span={3}>
                {ro(<span className="lab">{doc.fromLabel}</span>)}
              </Field>
              <Field label="Line Tujuan" span={3}>
                {ro(doc.lineName)}
              </Field>
              <Field label="Unit Tujuan" span={3}>
                {ro(<span className="lab">{doc.toLabel}</span>)}
              </Field>
              <Field label="Partai" span={4}>
                {ro(<span className="mono">{doc.partaiNo}</span>)}
              </Field>
              <Field label="Perintah" span={5}>
                {doc.order ? (
                  ro(
                    <>
                      {actor.permissions.has("SPREAD_PLAN_VIEW") ? (
                        <Link className="lab" href={`${SPREAD_PLAN_PATH}/${doc.order.planId}`}>
                          {doc.order.planNo}
                        </Link>
                      ) : (
                        <span className="mono">{doc.order.planNo}</span>
                      )}{" "}
                      {dayName(doc.order.date)} {formatDate(doc.order.date)}
                    </>
                  )
                ) : (
                  <div className="ro nil">dibuat sebelum ada perintah</div>
                )}
              </Field>
              <Field label="Diterima" span={3}>
                {doc.receivedAt ? ro(formatDate(doc.receivedAt)) : <div className="ro nil">belum</div>}
              </Field>
              <Field label="Catatan" span={12}>
                {doc.note ? <div className="ro multi">{doc.note}</div> : <div className="ro multi nil opt">tidak diisi</div>}
              </Field>
            </FormRow>
          </FormSection>
        </FormBody>
      </div>
      <FormTabs
        tabs={[
          {
            key: "goods",
            label: "Barang",
            icon: "layers",
            count: doc.items.length,
            content: (
              <div className="card">
                <div className="card-h">
                  <span className="ci">
                    <Icon name="layers" size={15} />
                  </span>
                  <div className="ct">
                    <h3>Barang</h3>
                  </div>
                </div>
                <div className="tw">
                  <table className="grid ltab" style={{ minWidth: 900 }}>
                    <thead>
                      <tr>
                        <th style={{ width: 44 }}>No</th>
                        <th style={{ width: 170 }}>No. Job</th>
                        <th style={{ width: 200 }}>No. Stok</th>
                        <th style={{ width: 220 }}>Nama Item</th>
                        <th>Diambil dari No. Stok</th>
                        <th className="num" style={{ width: 120 }}>Qty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {doc.items.map((l) => (
                        <tr key={l.lineNo}>
                          <td className="no">{l.lineNo}</td>
                          <td className="mono">{l.jobNo}</td>
                          <td className="mono">{l.lotNo}</td>
                          <td>{idc(l.itemLabel, l.itemName)}</td>
                          <td className="uw-hint">
                            {l.from.map((f) => (
                              <span key={f.lotNo} style={{ marginRight: 8 }}>
                                <span className="mono">{f.lotNo}</span> · {qtyText(f.qty)}
                              </span>
                            ))}
                          </td>
                          <td className="num">
                            {qtyText(l.qty)} {l.uomLabel}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ),
          },
        ]}
      />
      <RecordHistoryCard entityKey="prd_line_transfer" rowId={doc.id} />
    </>
  );
}
