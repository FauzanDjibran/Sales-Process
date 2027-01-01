"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { useToast } from "@/components/ui/toast";
import { ErrorBox, idc, qtyText, ro, WorkspaceCrumb } from "@/components/production/execution-parts";
import { InputBar } from "@/components/production/input-bar";
import { sendLineTransferAction } from "@/app/actions/production-transfer";
import type { LineTransferOptions } from "@/lib/erp/production-line-transfer";
import { dayName } from "@/lib/erp/production-spread-plan-shape";
import { LINE_TRANSFER_PATH } from "@/lib/erp/production-transfer-shape";
import { formatDate, todayIso } from "@/lib/format";

/**
 * Transfer Line (P433, P437): one PPIC order, its boxes locked. The operator puts No. Stok of the
 * box's item into each box until it is exact; every box becomes one No. Stok with one No. Job, and
 * the order one partai. No Draft: every number is born at Kirim, which waits until all are exact.
 */

type Part = { bucketId: number; qty: number };
const round = (n: number) => Math.round(n * 10_000) / 10_000;

export function LineTransferForm({ options }: { options: LineTransferOptions }) {
  const router = useRouter();
  const toast = useToast();
  const { order, buckets } = options;
  const { unit, boxes } = order;
  const byId = new Map(buckets.map((b) => [b.id, b]));
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const [parts, setParts] = useState<Record<number, Part[]>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const of = (boxId: number) => parts[boxId] ?? [];
  const sum = (list: Part[]) => round(list.reduce((a, p) => a + p.qty, 0));
  const all = Object.values(parts).flat();
  const free = (id: number) => round(byId.get(id)!.qty - sum(all.filter((p) => p.bucketId === id)));
  const gap = (b: (typeof boxes)[number]) => round(b.qty - sum(of(b.id)));
  const cur = boxes.find((b) => b.id === open);
  const next = cur && boxes.find((b) => b.id !== cur.id && gap(b) > 0);
  const choices = cur && gap(cur) > 0 ? buckets.filter((b) => b.itemId === cur.itemId && free(b.id) > 0 && !of(cur.id).some((p) => p.bucketId === b.id)) : [];
  const complete = !order.short.length && Boolean(order.toUnitLabel) && boxes.every((b) => gap(b) === 0);
  const boxError = (i: number) => errors[`boxes.${i}`] ?? Object.entries(errors).find(([k]) => k.startsWith(`boxes.${i}.`))?.[1];
  const item = (id: number) => boxes.find((b) => b.itemId === id)!;

  const change = (boxId: number, list: Part[]) => {
    setParts((p) => ({ ...p, [boxId]: list }));
    setErrors({});
  };

  async function submit() {
    setBusy(true);
    const result = await sendLineTransferAction({ spread_order_id: order.id, transfer_date: date, note, boxes: boxes.map((b) => ({ box_id: b.id, parts: of(b.id).map((p) => ({ bucket_id: p.bucketId, qty: p.qty })) })) });
    setBusy(false);
    setAsking(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak dapat dikirim" : "Belum bisa dikirim", result.errors._form ?? Object.values(result.errors)[0] ?? "Periksa kembali isian.", "err");
      return;
    }
    toast("Transfer Line dikirim", `${result.no} · ${boxes.length} Job baru`, "ok");
    router.push(`${LINE_TRANSFER_PATH}/${result.id}`);
  }

  return (
    <>
      <div className="ph">
        <WorkspaceCrumb path={LINE_TRANSFER_PATH} noun="Transfer Line" no={null} />
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="tree" size={16} />
            </span>
            Transfer Line Baru
          </h1>
          <div className="ph-act">
            <CancelButton href={LINE_TRANSFER_PATH} dirty={all.length > 0} />
            <button className="btn primary" disabled={busy || !complete} onClick={() => setAsking(true)}>
              <Icon name="send" size={15} /> Kirim
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <FormBody>
          <FormSection title="Perintah">
            <FormRow>
              <Field label="Planning" span={4}>
                {ro(<span className="mono">{order.planNo}</span>)}
              </Field>
              <Field label="Tanggal Perintah" span={3}>
                {ro(
                  <>
                    {dayName(order.date)} {formatDate(order.date)} {order.date < todayIso() && <span className="bdg t-warn">Terlambat</span>}
                  </>
                )}
              </Field>
              <Field label="Line Tujuan" span={5}>
                {ro(
                  <>
                    <span className="lab">{order.line.label}</span> {order.line.name}
                    {order.toUnitLabel && ` · masuk lewat ${order.toUnitLabel}`}
                  </>
                )}
              </Field>
            </FormRow>
          </FormSection>
          <FormSection title="Pengiriman">
            <FormRow>
              <Field label="Tanggal" span={3} required error={errors.transfer_date}>
                <DateInput value={date} invalid={Boolean(errors.transfer_date)} onChange={setDate} />
              </Field>
              <Field label="Unit Asal" span={4}>
                {ro(
                  <>
                    <span className="lab">{unit.label}</span> {unit.name}
                  </>
                )}
              </Field>
              <Field label="Catatan" span={5}>
                <textarea className="ta" rows={1} value={note} placeholder="Keterangan tambahan…" onChange={(e) => setNote(e.target.value)} />
              </Field>
            </FormRow>
          </FormSection>
        </FormBody>
      </div>

      <FormTabs
        tabs={[
          {
            key: "goods",
            label: "Kotak",
            icon: "box",
            count: boxes.length,
            bad: tabHasError(errors, "boxes."),
            content: (
              <div className="card">
                <div className="card-h">
                  <span className="ci">
                    <Icon name="box" size={15} />
                  </span>
                  <div className="ct">
                    <h3>Kotak</h3>
                    <p>Klik kotak untuk mengisi No. Stok-nya. Kirim aktif setelah semua kotak pas.</p>
                  </div>
                </div>
                <ErrorBox
                  text={
                    order.short.length
                      ? `Stok belum cukup setelah perintah yang lebih awal: ${order.short.map((s) => `${item(s.itemId).itemName} kurang ${qtyText(s.qty)} ${item(s.itemId).uomLabel}`).join(", ")}.`
                      : !order.toUnitLabel
                        ? "Line tujuan perintah ini tidak punya routing aktif."
                        : errors._form
                  }
                />
                <div className="tw">
                  <table className="grid ltab" style={{ minWidth: 800 }}>
                    <thead>
                      <tr>
                        <th style={{ width: 60 }}>Kotak</th>
                        <th style={{ width: 250 }}>Nama Item</th>
                        <th>Diambil dari No. Stok</th>
                        <th className="num" style={{ width: 120 }}>Diminta</th>
                        <th className="num" style={{ width: 120 }}>Terisi</th>
                        <th style={{ width: 120 }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {boxes.map((b, i) => (
                        <tr key={b.id} className={boxError(i) ? "overrow" : undefined} onClick={() => setOpen(b.id)} style={{ cursor: "pointer" }}>
                          <td className="no">{b.no}</td>
                          <td>{idc(b.itemLabel, b.itemName)}</td>
                          <td className="uw-hint">
                            {of(b.id).length ? (
                              of(b.id).map((p) => (
                                <span key={p.bucketId} style={{ marginRight: 8 }}>
                                  <span className="mono">{byId.get(p.bucketId)!.lotNo}</span> · {qtyText(p.qty)}
                                </span>
                              ))
                            ) : (
                              <span className="dash">Klik untuk memilih No. Stok</span>
                            )}
                            <ErrorBox text={boxError(i)} />
                          </td>
                          <td className="num">
                            {qtyText(b.qty)} {b.uomLabel}
                          </td>
                          <td className="num">{of(b.id).length ? qtyText(sum(of(b.id))) : <span className="dash">—</span>}</td>
                          <td>{gap(b) === 0 ? <span className="bdg s-ok">Pas</span> : <span className="bdg s-warn">Kurang {qtyText(gap(b))}</span>}</td>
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

      <Dialog
        open={cur != null}
        icon="box"
        title={cur ? `Kotak ${cur.no} · ${cur.itemName}` : ""}
        subtitle={cur ? `Diminta ${qtyText(cur.qty)} ${cur.uomLabel} · ${gap(cur) ? `kurang ${qtyText(gap(cur))}` : "sudah pas"}` : undefined}
        width={720}
        onClose={() => setOpen(null)}
        foot={
          <>
            <button className={`btn${next ? "" : " primary"}`} onClick={() => setOpen(null)}>
              <Icon name="check" size={14} /> Selesai
            </button>
            {next && (
              <button className="btn primary" onClick={() => setOpen(next.id)}>
                Lanjut Kotak {next.no}
              </button>
            )}
          </>
        }
      >
        {cur && (
          <>
            {gap(cur) > 0 && (
              <InputBar
                key={cur.id}
                label="No. Stok"
                // Never more than the box still asks: an empty qty fills it, or takes all the No. Stok has.
                choices={choices.map((b) => ({ key: String(b.id), jobNo: null, lotNo: b.lotNo, itemName: `saldo ${qtyText(free(b.id))}, dipakai`, count: 1, partaiId: null, partaiNo: null, qty: Math.min(free(b.id), gap(cur)), uomLabel: b.uomLabel }))}
                partial={() => true}
                emptyText={`Tidak ada lagi ${cur.itemName} di Stand By.`}
                onAdd={(k, qty) => change(cur.id, [...of(cur.id), { bucketId: Number(k), qty: qty ?? Math.min(free(Number(k)), gap(cur)) }])}
              />
            )}
            {of(cur.id).length > 0 && (
              <div className="tw">
                <table className="grid ltab" style={{ minWidth: 480 }}>
                  <thead>
                    <tr>
                      <th>No. Stok</th>
                      <th className="num" style={{ width: 130 }}>Qty</th>
                      <th style={{ width: 40 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {of(cur.id).map((p) => (
                      <tr key={p.bucketId}>
                        <td className="mono">{byId.get(p.bucketId)!.lotNo}</td>
                        <td className="num">
                          {qtyText(p.qty)} {cur.uomLabel}
                        </td>
                        <td>
                          <button className="iact del" title="Keluarkan" onClick={() => change(cur.id, of(cur.id).filter((x) => x !== p))}>
                            <Icon name="trash" size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Dialog>
      <ConfirmDialog
        open={asking}
        icon="send"
        tone="brand"
        title={`Kirim ke line ${order.line.name}?`}
        subject={`${unit.label} → ${order.toUnitLabel ?? ""}`}
        body={`${boxes.length} kotak menjadi ${boxes.length} No. Job dan No. Stok baru dalam satu partai baru. ${order.atOnce ? `Barang langsung masuk Persiapan ${order.toUnitLabel}.` : `Barang Dalam Perjalanan sampai ${order.toUnitLabel} menekan Terima.`} Transfer Line yang sudah dikirim tidak dapat diubah atau dibatalkan.`}
        confirmLabel="Ya, Kirim"
        busy={busy}
        onConfirm={submit}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
