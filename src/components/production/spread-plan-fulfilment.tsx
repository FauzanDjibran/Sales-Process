"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { idc, qtyText } from "@/components/production/execution-parts";
import { saveSpreadAnalysisAction } from "@/app/actions/production-spread-plan";
import type { SpreadOrderView, SpreadPlanOptions, SpreadPlanView } from "@/lib/erp/production-spread-plan";
import { achieved, dayName, isLate, perItem, totalQty } from "@/lib/erp/production-spread-plan-shape";
import { LINE_TRANSFER_PATH } from "@/lib/erp/production-transfer-shape";
import { formatDate, formatPct, todayIso } from "@/lib/format";

/**
 * Pemenuhan (P437, step 3): what PPIC asked against what Penyebaran sent, read from the Transfer
 * Lines. An order is met whole or not at all, so the percentage speaks of the period; a closed
 * order still counts as asked. Analisa and Solusi are PPIC's own words.
 */
export function SpreadPlanFulfilment({ plan, options, canEdit }: { plan: SpreadPlanView; options: SpreadPlanOptions; canEdit: boolean }) {
  const toast = useToast();
  const [cur, setCur] = useState<SpreadOrderView | null>(null);
  const [analysis, setAnalysis] = useState("");
  const [solution, setSolution] = useState("");
  const [busy, setBusy] = useState(false);

  const items = new Map(options.items.map((i) => [i.id, i]));
  const lineName = (id: number) => options.lines.find((l) => l.id === id)?.name ?? "";
  const asked = plan.orders.flatMap((o) => o.boxes);
  const sent = plan.orders.flatMap((o) => o.sent?.boxes ?? []);
  const askedPer = perItem(asked);
  const sentPer = perItem(sent);
  // Quantities of two units are never added.
  const uoms = [...new Set([...askedPer.keys()].map((id) => items.get(id)?.uom ?? ""))];
  const ofUom = (boxes: typeof asked, u: string) => totalQty(boxes.filter((b) => (items.get(b.itemId)?.uom ?? "") === u));
  const qty = (n: number) => (n ? qtyText(n) : <span className="dash">—</span>);
  const perUom = (boxes: typeof asked) => uoms.filter((u) => ofUom(boxes, u)).map((u) => `${qtyText(ofUom(boxes, u))} ${u}`).join(" · ") || <span className="dash">—</span>;
  const words = (s: string) => s || <span className="dash">—</span>;

  function edit(o: SpreadOrderView) {
    setAnalysis(o.analysis);
    setSolution(o.solution);
    setCur(o);
  }
  async function save() {
    if (!cur) return;
    setBusy(true);
    const r = await saveSpreadAnalysisAction(cur.id, analysis, solution);
    setBusy(false);
    if (!r.ok) return toast("Tidak dapat disimpan", Object.values(r.errors)[0], "err");
    setCur(null);
    toast("Analisa disimpan", r.no, "ok");
  }

  return (
    <>
      <div className="card">
        <div className="card-h">
          <span className="ci">
            <Icon name="check" size={15} />
          </span>
          <div className="ct">
            <h3>Pemenuhan per Perintah</h3>
            <p>
              {plan.orders.filter((o) => o.sent).length} dari {plan.orders.length} perintah sudah dikirim. Perintah yang ditutup tetap dihitung sebagai rencana.
            </p>
          </div>
        </div>
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 980 }}>
            <thead>
              <tr>
                <th style={{ width: 138 }}>Tanggal</th>
                <th style={{ width: 104 }}>Line Tujuan</th>
                <th className="num" style={{ width: 94 }}>Rencana</th>
                <th className="num" style={{ width: 94 }}>Aktual</th>
                <th className="num" style={{ width: 96 }}>Pencapaian</th>
                <th style={{ width: 166 }}>Dikirim</th>
                <th>Analisa</th>
                <th>Solusi</th>
                {canEdit && <th style={{ width: 44 }} />}
              </tr>
            </thead>
            <tbody>
              {plan.orders.map((o) => (
                <tr key={o.id}>
                  <td>
                    {dayName(o.date)} {formatDate(o.date)}
                  </td>
                  <td>{lineName(o.lineId)}</td>
                  <td className="num">{perUom(o.boxes)}</td>
                  <td className="num">{perUom(o.sent?.boxes ?? [])}</td>
                  <td className="num">{o.sent ? "100%" : "0%"}</td>
                  <td style={{ whiteSpace: "normal" }}>
                    {o.sent ? (
                      <>
                        {formatDate(o.sent.date)}
                        <div className="uw-hint">
                          <Link href={`${LINE_TRANSFER_PATH}/${o.sent.id}`}>{o.sent.no}</Link>
                        </div>
                      </>
                    ) : (
                      <span className="bdg s-mute">{o.closedReason ? "Ditutup" : "Belum dikirim"}</span>
                    )}{" "}
                    {isLate(o, todayIso()) && <span className="bdg t-warn">Terlambat</span>}
                    {o.closedReason && <div className="uw-hint">{o.closedReason}</div>}
                  </td>
                  <td style={{ whiteSpace: "pre-wrap" }}>{words(o.analysis)}</td>
                  <td style={{ whiteSpace: "pre-wrap" }}>{words(o.solution)}</td>
                  {canEdit && (
                    <td>
                      <button type="button" className="iact" title="Isi Analisa dan Solusi" onClick={() => edit(o)}>
                        <Icon name="pen" size={14} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-h">
          <span className="ci">
            <Icon name="layers" size={15} />
          </span>
          <div className="ct">
            <h3>Pemenuhan per Barang</h3>
          </div>
        </div>
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th>Barang</th>
                <th className="num" style={{ width: 140 }}>Rencana</th>
                <th className="num" style={{ width: 140 }}>Aktual</th>
                <th className="num" style={{ width: 110 }}>Pencapaian</th>
                <th style={{ width: 70 }}>Satuan</th>
              </tr>
            </thead>
            <tbody>
              {[...askedPer].map(([id, n]) => (
                <tr key={id}>
                  <td>{idc(items.get(id)?.label ?? "", items.get(id)?.name ?? "")}</td>
                  <td className="num">{qtyText(n)}</td>
                  <td className="num">{qty(sentPer.get(id) ?? 0)}</td>
                  <td className="num">{formatPct(achieved(n, sentPer.get(id) ?? 0))}</td>
                  <td>{items.get(id)?.uom}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {uoms.map((u) => (
                <tr key={u}>
                  <td>Total</td>
                  <td className="num">{qtyText(ofUom(asked, u))}</td>
                  <td className="num">{qty(ofUom(sent, u))}</td>
                  <td className="num">{formatPct(achieved(ofUom(asked, u), ofUom(sent, u)))}</td>
                  <td>{u}</td>
                </tr>
              ))}
            </tfoot>
          </table>
        </div>
      </div>

      <Dialog
        open={cur != null}
        icon="pen"
        title="Analisa dan Solusi"
        subtitle={cur ? `${dayName(cur.date)} ${formatDate(cur.date)} · ${lineName(cur.lineId)}` : undefined}
        width={560}
        onClose={() => setCur(null)}
        foot={
          <>
            <button className="btn" disabled={busy} onClick={() => setCur(null)}>
              Batal
            </button>
            <button className="btn primary" disabled={busy} onClick={save}>
              <Icon name="check" size={14} /> Simpan
            </button>
          </>
        }
      >
        <Field label="Analisa" span={12}>
          <textarea className="ta" rows={3} value={analysis} placeholder="Mengapa tercapai atau tidak…" onChange={(e) => setAnalysis(e.target.value)} />
        </Field>
        <Field label="Solusi" span={12}>
          <textarea className="ta" rows={3} value={solution} placeholder="Apa yang dilakukan…" onChange={(e) => setSolution(e.target.value)} />
        </Field>
      </Dialog>
    </>
  );
}
