"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { useToast } from "@/components/ui/toast";
import { ErrorBox, idc, qtyText, refs, ro, PostedDialog, WorkspaceCrumb, workspaceHref } from "@/components/production/execution-parts";
import { InputBar } from "@/components/production/input-bar";
import { sendLineTransferAction } from "@/app/actions/production-transfer";
import type { LineTransferOptions } from "@/lib/erp/production-line-transfer";
import { LINE_TRANSFER_PATH } from "@/lib/erp/production-transfer-shape";
import { todayIso } from "@/lib/format";

/**
 * Transfer Line (P433): goods of a Persiapan Line, waiting in Stand By without Partai and Job,
 * shared into new wadah for another Line. The operator adds a line, then puts No. Stok of one
 * jenis into it, in part if wanted; each line becomes one No. Stok with one No. Job, and the
 * document one partai. No Draft: every number is born at Kirim.
 */

type Part = { bucketId: number; qty: number };
type Line = { key: number; parts: Part[] };
type Ref = { id: number; label: string; name: string };
const round = (n: number) => Math.round(n * 10_000) / 10_000;

export function LineTransferForm({ options: given, units, fromMenu = false, initialBucketIds }: { options: LineTransferOptions | null; units: Ref[]; fromMenu?: boolean; initialBucketIds: number[] }) {
  const router = useRouter();
  const toast = useToast();
  // As it was when the form opened: after Kirim the page re-renders without what was taken, and the lines still name it.
  const [options] = useState(given);
  const unit = options?.unit ?? null;
  const buckets = options?.buckets ?? [];
  const byId = new Map(buckets.map((b) => [b.id, b]));
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const [lineId, setLineId] = useState<number | null>(options?.lines.length === 1 ? options.lines[0].id : null);
  // Rows opened from the Workspace start one line each.
  const [lines, setLines] = useState<Line[]>(() => initialBucketIds.filter((id) => byId.has(id)).map((id, i) => ({ key: i + 1, parts: [{ bucketId: id, qty: byId.get(id)!.qty }] })));
  const [open, setOpen] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [postedNo, setPostedNo] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const free = (id: number) => round(byId.get(id)!.qty - lines.flatMap((l) => l.parts).reduce((a, p) => (p.bucketId === id ? a + p.qty : a), 0));
  const itemOf = (l: Line) => (l.parts.length ? byId.get(l.parts[0].bucketId)! : null);
  const qtyOf = (l: Line) => round(l.parts.reduce((a, p) => a + p.qty, 0));
  const cur = lines.find((l) => l.key === open);
  const curItem = cur ? itemOf(cur) : null;
  const choices = cur ? buckets.filter((b) => free(b.id) > 0 && !cur.parts.some((p) => p.bucketId === b.id) && (!curItem || b.itemId === curItem.itemId)) : [];
  const to = options?.lines.find((l) => l.id === lineId);
  const back = fromMenu || !unit ? LINE_TRANSFER_PATH : workspaceHref(unit.label, "standby");
  const complete = lineId != null && lines.length > 0 && lines.every((l) => l.parts.length);

  function addLine() {
    const key = Math.max(0, ...lines.map((l) => l.key)) + 1;
    setLines((l) => [...l, { key, parts: [] }]);
    setOpen(key);
    setErrors({});
  }
  const change = (key: number, fn: (l: Line) => Line) => {
    setLines((all) => all.map((l) => (l.key === key ? fn(l) : l)));
    setErrors({});
  };
  const lineError = (k: number) => errors[`lines.${k}.parts`] ?? Object.entries(errors).find(([e]) => e.startsWith(`lines.${k}.parts.`))?.[1];

  async function submit() {
    setBusy(true);
    const result = await sendLineTransferAction({ from_unit_id: unit!.id, to_line_id: lineId, transfer_date: date, note, lines: lines.map((l) => ({ parts: l.parts.map((p) => ({ bucket_id: p.bucketId, qty: p.qty })) })) });
    setBusy(false);
    setAsking(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak dapat dikirim" : "Belum bisa dikirim", result.errors._form ?? result.errors._lines ?? Object.values(result.errors)[0] ?? "Periksa kembali isian.", "err");
      return;
    }
    setPostedNo(`${result.no} · ${lines.length} Job baru`);
  }

  return (
    <>
      <div className="ph">
        <WorkspaceCrumb path={LINE_TRANSFER_PATH} noun="Transfer Line" no={null} unitLabel={fromMenu ? null : unit?.label} unitTab="standby" />
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="tree" size={16} />
            </span>
            Transfer Line Baru
          </h1>
          <div className="ph-act">
            <CancelButton href={back} dirty={lines.length > 0} />
            <button className="btn primary" disabled={busy || !complete} onClick={() => setAsking(true)}>
              <Icon name="send" size={15} /> Kirim
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <FormBody>
          <FormSection title="Pengiriman">
            <FormRow>
              <Field label="Tanggal" span={3} required error={errors.transfer_date}>
                <DateInput value={date} invalid={Boolean(errors.transfer_date)} onChange={setDate} />
              </Field>
              <Field label="Unit Asal" span={4} required locked={Boolean(unit) && (!fromMenu || lines.length > 0)} error={errors.from_unit_id}>
                {fromMenu && !lines.length ? (
                  <Combobox
                    value={unit?.id ?? null}
                    options={refs(units)}
                    placeholder="Pilih Unit…"
                    emptyText="Belum ada unit terakhir line Persiapan yang ditugaskan."
                    onChange={(v) => {
                      const u = units.find((x) => x.id === v);
                      if (u) router.push(`${LINE_TRANSFER_PATH}/new?unit=${encodeURIComponent(u.label)}&menu=1`);
                    }}
                  />
                ) : (
                  ro(
                    <>
                      <span className="lab">{unit?.label}</span> {unit?.name}
                    </>
                  )
                )}
              </Field>
              <Field label="Line Tujuan" span={5} required help={to ? `masuk lewat ${to.toUnitLabel}` : undefined} error={errors.to_line_id}>
                {unit ? (
                  <Combobox
                    value={lineId}
                    options={refs(options!.lines)}
                    placeholder="Pilih Line…"
                    emptyText="Belum ada line Lanjutan dengan routing aktif."
                    invalid={Boolean(errors.to_line_id)}
                    onChange={(v) => {
                      setLineId(v);
                      setErrors({});
                    }}
                  />
                ) : (
                  <div className="ro nil">Pilih Unit dulu…</div>
                )}
              </Field>
              <Field label="Catatan" span={12}>
                <textarea className="ta" rows={2} value={note} placeholder="Keterangan tambahan…" onChange={(e) => setNote(e.target.value)} />
              </Field>
            </FormRow>
          </FormSection>
        </FormBody>
      </div>

      {unit ? (
        <FormTabs
          tabs={[
            {
              key: "goods",
              label: "Barang",
              icon: "layers",
              count: lines.length,
              bad: tabHasError(errors, "_lines", "lines."),
              content: (
                <div className="card">
                  <div className="card-h">
                    <span className="ci">
                      <Icon name="layers" size={15} />
                    </span>
                    <div className="ct">
                      <h3>Barang</h3>
                      <p>Satu baris satu jenis dan menjadi satu No. Job dengan No. Stok baru. Klik baris untuk mengisi No. Stok-nya.</p>
                    </div>
                    <button type="button" className="btn sm" onClick={addLine}>
                      <Icon name="plus" size={14} /> Tambah Baris
                    </button>
                  </div>
                  <ErrorBox text={errors._lines} />
                  {lines.length ? (
                    <div className="tw">
                      <table className="grid ltab" style={{ minWidth: 720 }}>
                        <thead>
                          <tr>
                            <th style={{ width: 44 }}>No</th>
                            <th style={{ width: 260 }}>Nama Item</th>
                            <th>Diambil dari No. Stok</th>
                            <th className="num" style={{ width: 130 }}>Qty</th>
                            <th style={{ width: 40 }} />
                          </tr>
                        </thead>
                        <tbody>
                          {lines.map((l, k) => {
                            const item = itemOf(l);
                            return (
                              <tr key={l.key} className={lineError(k) ? "overrow" : undefined} onClick={() => setOpen(l.key)} style={{ cursor: "pointer" }}>
                                <td className="no">{k + 1}</td>
                                <td>{item ? idc(item.itemLabel, item.itemName) : <span className="dash">mengikuti No. Stok</span>}</td>
                                <td className="uw-hint">
                                  {l.parts.length ? (
                                    l.parts.map((p) => (
                                      <span key={p.bucketId} style={{ marginRight: 8 }}>
                                        <span className="mono">{byId.get(p.bucketId)!.lotNo}</span> {qtyText(p.qty)}
                                      </span>
                                    ))
                                  ) : (
                                    <span className="dash">Klik untuk memilih No. Stok</span>
                                  )}
                                  <ErrorBox text={lineError(k)} />
                                </td>
                                <td className="num">
                                  {qtyText(qtyOf(l))} {item?.uomLabel}
                                </td>
                                <td>
                                  <button
                                    className="iact del"
                                    title="Hapus baris"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setLines((x) => x.filter((_, i) => i !== k));
                                      setErrors({});
                                    }}
                                  >
                                    <Icon name="trash" size={14} />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="empty sm">
                      <h4>Belum ada baris</h4>
                      <p>{buckets.length ? "Tambah Baris untuk setiap No. Job yang akan dibuat." : `Tidak ada barang di Stand By ${unit.label}.`}</p>
                    </div>
                  )}
                </div>
              ),
            },
          ]}
        />
      ) : (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="empty">
            <h4>Pilih Unit dulu…</h4>
            <p>Barang yang menunggu di Stand By unit itu akan bisa dikirim.</p>
          </div>
        </div>
      )}

      <Dialog
        open={cur != null}
        icon="layers"
        title={cur ? `Baris ${lines.indexOf(cur) + 1}${curItem ? ` · ${curItem.itemName}` : ""}` : ""}
        subtitle={cur ? `${cur.parts.length} No. Stok · qty ${qtyText(qtyOf(cur))}` : undefined}
        width={720}
        onClose={() => setOpen(null)}
        foot={
          <button className="btn primary" onClick={() => setOpen(null)}>
            <Icon name="check" size={14} /> Selesai
          </button>
        }
      >
        {cur && (
          <>
            <InputBar
              label="No. Stok"
              choices={choices.map((b) => ({ key: String(b.id), jobNo: null, lotNo: b.lotNo, itemName: b.itemName, count: 1, partaiId: null, partaiNo: null, qty: free(b.id), uomLabel: b.uomLabel }))}
              partial={() => true}
              emptyText={curItem ? `Tidak ada lagi ${curItem.itemName} di Stand By.` : "Semua barang di Stand By sudah diambil."}
              onAdd={(k, qty) => change(cur.key, (l) => ({ ...l, parts: [...l.parts, { bucketId: Number(k), qty: qty ?? free(Number(k)) }] }))}
            />
            {cur.parts.length > 0 && (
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
                    {cur.parts.map((p) => {
                      const b = byId.get(p.bucketId)!;
                      return (
                        <tr key={p.bucketId}>
                          <td>{idc(b.lotNo, b.itemName)}</td>
                          <td className="num">
                            {qtyText(p.qty)} {b.uomLabel}
                          </td>
                          <td>
                            <button className="iact del" title="Keluarkan" onClick={() => change(cur.key, (l) => ({ ...l, parts: l.parts.filter((x) => x !== p) }))}>
                              <Icon name="trash" size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Dialog>
      <PostedDialog
        no={postedNo}
        done="Selesai"
        again="Kirim Lagi"
        onDone={() => router.push(back)}
        onAgain={() => router.push(`${LINE_TRANSFER_PATH}/new?unit=${encodeURIComponent(unit?.label ?? "")}${fromMenu ? "&menu=1" : ""}&n=${Date.now()}`)}
      />
      <ConfirmDialog
        open={asking}
        icon="send"
        tone="brand"
        title={`Kirim ke line ${to?.name ?? ""}?`}
        subject={`${unit?.label ?? ""} → ${to?.toUnitLabel ?? ""}`}
        body={`${lines.length} baris menjadi ${lines.length} No. Job dan No. Stok baru dalam satu partai baru. ${to?.atOnce ? `Barang langsung masuk Persiapan ${to.toUnitLabel}.` : `Barang Dalam Perjalanan sampai ${to?.toUnitLabel} menekan Terima.`} Transfer Line yang sudah dikirim tidak dapat diubah atau dibatalkan.`}
        confirmLabel="Ya, Kirim"
        busy={busy}
        onConfirm={submit}
        onCancel={() => setAsking(false)}
      >
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {lines.map((l, i) => (
            <li key={l.key}>
              Baris {i + 1}: {itemOf(l)?.itemName} {qtyText(qtyOf(l))} {itemOf(l)?.uomLabel} dari {l.parts.length} No. Stok
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </>
  );
}
