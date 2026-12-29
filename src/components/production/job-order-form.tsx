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
import { postJobOrderAction } from "@/app/actions/production-job-order";
import type { JobOrderOptions } from "@/lib/erp/production-job-order";
import { todayIso } from "@/lib/format";

/**
 * Job Order (P283, T7; P386): like No. Grading, the operator first lists the target
 * lines — one Jenis each — then clicks a line to pick its inputs from the No. Stok waiting
 * at the Job Order process, in part if wanted. Posting makes each line one new No. Stok
 * with its own No. Job, which goes on to the next process; the karyawan is named in Assign.
 * Qty is unchanged; no prices (P275). The process form of P376: header Tanggal · Unit ·
 * Partai · Catatan, one tab *Job Order*. Without a Unit (the register's *Buat*) it asks for one first (P368).
 */

type Part = { bucketId: number; qty: number };
type Line = { key: number; targetId: number | null; parts: Part[] };
const round = (n: number) => Math.round(n * 10_000) / 10_000;

type Ref = { id: number; label: string; name: string };
const NO_OPTIONS = { unit: null, buckets: [], targets: [] };

export function JobOrderForm({
  options: given,
  units,
  fromMenu = false,
  initialBucketIds,
}: {
  options: JobOrderOptions | null;
  /** The Job Order Units the user may pick when it is made from the register. */
  units: Ref[];
  fromMenu?: boolean;
  initialBucketIds: number[];
}) {
  const router = useRouter();
  const toast = useToast();
  // As it was when the form opened: after Posting the page re-renders without what was taken, and the lines still name it.
  const [options] = useState(given ?? NO_OPTIONS);
  const unit = options.unit;
  const byId = new Map(options.buckets.map((b) => [b.id, b]));
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  // Picked in the Workspace: they start as one line whose Jenis is still to be chosen.
  const [lines, setLines] = useState<Line[]>(() => {
    const parts = initialBucketIds.filter((id) => byId.has(id)).map((id) => ({ bucketId: id, qty: byId.get(id)!.qty }));
    return parts.length ? [{ key: 1, targetId: null, parts }] : [];
  });
  const [target, setTarget] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [postedNo, setPostedNo] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const used = (id: number) => lines.flatMap((l) => l.parts).filter((p) => p.bucketId === id).reduce((x, p) => x + p.qty, 0);
  const free = (id: number) => round(byId.get(id)!.qty - used(id));
  const anchor = lines.find((l) => l.parts.length)?.parts[0];
  const partai = anchor ? byId.get(anchor.bucketId)!.partaiId : null;
  // Any No. Stok here may be taken in part, a Job's too: Job Order takes No. Stok, not Jobs (T7).
  const shown = options.buckets.filter((b) => free(b.id) > 0 && (!anchor || b.partaiId === partai));
  const targets = options.targets.map((t) => ({ id: t.id, label: t.label, name: t.name, active: true }));
  const label = (id: number | null) => options.targets.find((t) => t.id === id);
  const cur = lines.find((l) => l.key === open);
  const qtyOf = (l: Line) => l.parts.reduce((a, p) => a + p.qty, 0);
  const back = fromMenu || !unit ? "/production/job-order" : workspaceHref(unit.label, "JobOrder");

  function addLine() {
    if (!target) return;
    const key = Math.max(0, ...lines.map((l) => l.key)) + 1;
    setLines((l) => [...l, { key, targetId: target, parts: [] }]);
    setOpen(key);
  }
  const change = (key: number, fn: (l: Line) => Line) => setLines((all) => all.map((l) => (l.key === key ? fn(l) : l)));

  async function submit() {
    setBusy(true);
    const result = await postJobOrderAction({ unit_id: unit!.id, job_order_date: date, note, lines: lines.map((l) => ({ target_item_id: l.targetId, parts: l.parts.map((p) => ({ bucket_id: p.bucketId, qty: p.qty })) })) });
    setBusy(false);
    setAsking(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa diposting", result.errors._form ?? result.errors._lines ?? Object.values(result.errors)[0] ?? "Periksa kembali isian.", "err");
      return;
    }
    setPostedNo(`${result.no} · ${lines.length} Job baru`);
  }

  return (
    <>
      <div className="ph">
        <WorkspaceCrumb path="/production/job-order" noun="Job Order" no={null} unitLabel={fromMenu ? null : unit?.label} unitTab="JobOrder" />
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="clip" size={16} />
            </span>
            {unit ? `Job Order di ${unit.label}` : "Job Order Baru"}
          </h1>
          <div className="ph-act">
            <CancelButton href={back} dirty={lines.length > 0} />
            <button className="btn primary" disabled={busy || !lines.length} onClick={() => setAsking(true)}>
              <Icon name="check" size={15} /> Posting
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <FormBody>
          <FormSection title="Pengerjaan">
            <FormRow>
              <Field label="Tanggal" span={3} required error={errors.job_order_date}>
                <DateInput value={date} invalid={Boolean(errors.job_order_date)} onChange={setDate} />
              </Field>
              <Field label="Unit" span={5} required locked={Boolean(unit) && (!fromMenu || lines.length > 0)}>
                {fromMenu && !lines.length ? (
                  <Combobox
                    value={unit?.id ?? null}
                    options={refs(units)}
                    placeholder="Pilih Unit…"
                    emptyText="Belum ada Unit dengan proses Job Order yang ditugaskan."
                    onChange={(v) => {
                      const u = units.find((x) => x.id === v);
                      if (u) router.push(`/production/job-order/new?unit=${encodeURIComponent(u.label)}&menu=1`);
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
              <Field label="Partai" span={4}>
                {(() => {
                  const b = anchor ? byId.get(anchor.bucketId) : null;
                  return b?.partaiNo ? ro(<span className="mono">{b.partaiNo}</span>) : <div className="ro nil">{b ? "sebelum partai" : "pilih No. Stok dulu"}</div>;
                })()}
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
            key: "job-order",
            label: "Job Order",
            icon: "clip",
            count: lines.length,
            bad: tabHasError(errors, "_lines", "lines."),
            content: (
      <div className="card">
        <div className="card-h">
          <span className="ci">
            <Icon name="clip" size={15} />
          </span>
          <div className="ct">
            <h3>Job Order</h3>
            <p>
              {lines.length} Job · qty {qtyText(lines.reduce((a, l) => a + qtyOf(l), 0))}. Tambah baris per Jenis, lalu klik barisnya untuk memilih No. Stok yang diambil. Tiap baris menjadi No. Stok baru dengan No. Job sendiri; Assign menentukan karyawannya.
            </p>
          </div>
        </div>
        <div className="toolbar">
          <div style={{ width: 320 }}>
            <Combobox size="sm" value={target} options={targets} placeholder="Pilih Jenis…" emptyText="Belum ada Barang aktif." onChange={setTarget} />
          </div>
          <button className="btn sm primary" disabled={!target} onClick={addLine}>
            <Icon name="plus" size={14} /> Tambah Baris
          </button>
          <span className="uw-hint">Jenis tetap terpilih untuk baris berikutnya.</span>
        </div>
        <ErrorBox text={errors._lines} />
        {lines.length ? (
          <div className="tw">
            <table className="grid ltab" style={{ minWidth: 640 }}>
              <thead>
                <tr>
                  <th style={{ width: 44 }}>No</th>
                  <th style={{ width: 260 }}>Jenis</th>
                  <th>Diambil dari No. Stok</th>
                  <th className="num" style={{ width: 100 }}>Qty</th>
                  <th style={{ width: 40 }} />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, k) => (
                  <tr key={l.key} onClick={() => setOpen(l.key)} style={{ cursor: "pointer" }}>
                    <td className="no">{k + 1}</td>
                    <td onClick={(e) => l.targetId == null && e.stopPropagation()}>
                      {l.targetId != null ? (
                        idc(label(l.targetId)?.label ?? "", label(l.targetId)?.name ?? "")
                      ) : (
                        <Combobox size="sm" value={null} options={targets} placeholder="Pilih Jenis…" onChange={(v) => change(l.key, (x) => ({ ...x, targetId: v }))} />
                      )}
                      <ErrorBox text={errors[`lines.${k}.target_item_id`]} />
                    </td>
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
                    </td>
                    <td className="num">{qtyText(qtyOf(l))}</td>
                    <td>
                      <button
                        className="iact del"
                        title="Hapus baris"
                        onClick={(e) => {
                          e.stopPropagation();
                          setLines((x) => x.filter((_, i) => i !== k));
                        }}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty sm">
            <h4>Belum ada baris</h4>
            <p>Pilih Jenis, lalu Tambah Baris.</p>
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
            <p>No. Stok hasil Mixing yang menunggu di proses Job Order Unit itu akan bisa diambil.</p>
          </div>
        </div>
      )}

      <Dialog
        open={cur != null}
        icon="clip"
        title={cur ? `Job Order · ${label(cur.targetId)?.label ?? "pilih Jenis"}` : ""}
        subtitle={cur ? `${cur.parts.length} No. Stok · qty ${qtyText(qtyOf(cur))}${partai ? ` · ${byId.get(anchor!.bucketId)!.partaiNo}` : ""}` : undefined}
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
              choices={shown.map((b) => ({ key: String(b.id), jobNo: null, lotNo: b.lotNo, itemName: b.itemName, count: 1, partaiId: b.partaiId, partaiNo: b.partaiNo, qty: free(b.id), uomLabel: b.uomLabel }))}
              partial={() => true}
              emptyText="Semua No. Stok di proses Job Order sudah diambil."
              onAdd={(k, taken) => {
                const id = Number(k);
                change(cur.key, (l) => ({ ...l, parts: [...l.parts, { bucketId: id, qty: taken ?? free(id) }] }));
                setErrors({});
              }}
            />
            {cur.parts.length > 0 && (
              <div className="tw">
                <table className="grid ltab" style={{ minWidth: 480 }}>
                  <thead>
                    <tr>
                      <th>No. Stok</th>
                      <th className="num" style={{ width: 110 }}>Qty</th>
                      <th style={{ width: 40 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {cur.parts.map((p, i) => {
                      const b = byId.get(p.bucketId)!;
                      return (
                        <tr key={i}>
                          <td>{idc(b.lotNo, b.itemName)}</td>
                          <td className="num">{qtyText(p.qty)}</td>
                          <td>
                            <button className="iact del" title="Keluarkan" onClick={() => change(cur.key, (l) => ({ ...l, parts: l.parts.filter((_, j) => j !== i) }))}>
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
        onDone={() => router.push(back)}
        onAgain={() => router.push(`/production/job-order/new?unit=${encodeURIComponent(unit?.label ?? "")}${fromMenu ? "&menu=1" : ""}&n=${Date.now()}`)}
      />
      <ConfirmDialog
        open={asking}
        icon="clip"
        tone="brand"
        title={`Posting ${lines.length} Job Order?`}
        subject={unit?.label}
        body="Tiap baris menjadi No. Stok baru dengan No. Job dan Job Order sendiri, lalu menuju proses berikutnya (Assign). Qty tetap."
        confirmLabel="Ya, Posting"
        busy={busy}
        onConfirm={submit}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
