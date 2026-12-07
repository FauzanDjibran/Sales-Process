"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { useToast } from "@/components/ui/toast";
import { ErrorBox, ExecutionHeader, idc, qtyText, refs, ro, PostedDialog, workspaceHref } from "@/components/production/execution-parts";
import { InputBar } from "@/components/production/input-bar";
import { ProdDocActions } from "@/components/production/production-doc-actions";
import { saveQcCheckAction, transitionQcCheckAction } from "@/app/actions/production-execution";
import { QC_CHECK_PATH, QC_CHECK_WORKFLOW, QC_DECISION_TEXT, type QcDecision } from "@/lib/erp/production-execution-workflow";
import type { ProdDocAbilities } from "@/lib/erp/production-doc-workflow";
import type { QcOptions, QcRow, QcView } from "@/lib/erp/production-qc";
import { formatDate, todayIso } from "@/lib/format";

/**
 * QC Check in all three modes (W65, A4): opened from the Workspace's QC tab with
 * the rows ticked there. A row is one Job — its No. Stok under it — or one No.
 * Stok without a Job, decided Lulus or Balik whole, the reason optional. One
 * partai per document; Posting waits for every row.
 *
 * The production form template (P368): header Tanggal · Unit · Partai · Catatan,
 * then tabs — the rows checked, and the Pemeriksa. Made from the register too.
 */

type Decided = { decision: QcDecision | null; reason: string };
type Row = { key: string; jobNo: string | null; partaiId: number | null; partaiNo: string | null; buckets: QcRow[] };

const keyOf = (r: QcRow) => (r.jobId ? `j${r.jobId}` : `b${r.id}`);
const rowsOf = (buckets: QcRow[]): Row[] => {
  const out = new Map<string, Row>();
  for (const b of buckets) {
    const k = keyOf(b);
    const r = out.get(k) ?? { key: k, jobNo: b.jobNo, partaiId: b.partaiId, partaiNo: b.partaiNo, buckets: [] };
    r.buckets.push(b);
    out.set(k, r);
  }
  return [...out.values()];
};
const gramOf = (r: Row) => r.buckets.reduce((a, b) => a + (b.grams ?? 0), 0);

export function QcForm({
  mode,
  check,
  options,
  can,
  initialBucketIds = [],
  initialUnitId,
}: {
  mode: "new" | "edit" | "view";
  check: QcView | null;
  options: QcOptions;
  can: ProdDocAbilities;
  /** The rows ticked in the Workspace's QC tab. */
  initialBucketIds?: number[];
  /** The Unit a tab button opened it on, with nothing picked yet. */
  initialUnitId?: number;
  /** The form's *Posting* just saved this Draft: open the confirmation (D2). */
  autoPost?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const byId = new Map(options.rows.map((r) => [r.id, r]));
  // A posted check's buckets have moved on: what it took is read from its own lines, at the bucket's gram per unit.
  const stored = (check?.lines ?? []).flatMap((l) => {
    const b = byId.get(l.bucketId);
    if (!b) return [];
    return check?.status === "Posted" ? [{ ...b, qty: l.qty, grams: l.qty * (b.gramsEach ?? 0) }] : [b];
  });
  const opened = initialBucketIds.flatMap((id) => byId.get(id) ?? []);
  const start = stored.length ? stored : opened;
  const [unitId, setUnitId] = useState<number | null>(check?.unitId ?? start[0]?.unitId ?? initialUnitId ?? (options.units.length === 1 ? options.units[0].id : null));
  const [date, setDate] = useState(check?.date ?? todayIso());
  const [inspector, setInspector] = useState(check?.inspector ?? "");
  const [note, setNote] = useState(check?.note ?? "");
  const [keys, setKeys] = useState<string[]>(() => [...new Set(start.map(keyOf))]);
  const [decided, setDecided] = useState<Record<string, Decided>>(() => {
    const out: Record<string, Decided> = {};
    for (const l of check?.lines ?? []) {
      const b = byId.get(l.bucketId);
      if (b) out[keyOf(b)] = { decision: l.decision, reason: l.reason ?? "" };
    }
    return out;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [postedNo, setPostedNo] = useState<string | null>(null);

  const touched = () => {
    setDirty(true);
    setErrors({});
  };
  const unit = options.units.find((u) => u.id === unitId);
  const unitLabel = check?.unitLabel ?? unit?.label ?? null;
  // A new form opened from the register, not the Workspace, stays in the Dokumen menu.
  const fromMenu = mode === "new" && !initialBucketIds.length && !initialUnitId;
  const crumbUnit = fromMenu ? null : unitLabel;
  const backToUnit = crumbUnit ? workspaceHref(crumbUnit, "qc") : QC_CHECK_PATH;
  const [partaiPick, setPartaiPick] = useState<number | null>(null);
  // While a Draft, a Job is what waits here now; once posted, what the document held.
  const waiting = rowsOf(options.rows.filter((r) => r.unitId === unitId && r.qty > 0));
  const rows: Row[] = check?.status === "Posted" || !editing ? rowsOf(stored) : keys.flatMap((k) => waiting.find((w) => w.key === k) ?? []);
  // The rows decide the partai; before any row the header's pick narrows the input bar.
  const partai = rows.length ? rows[0].partaiId : partaiPick;
  const addable = waiting.filter((w) => !keys.includes(w.key) && ((!rows.length && !partaiPick) || w.partaiId === partai));
  const partaiChoices = [
    ...new Map(
      waiting.filter((w) => w.partaiId).map((w) => [w.partaiId!, { id: w.partaiId!, label: w.partaiNo ?? "", name: `${waiting.filter((x) => x.partaiId === w.partaiId).length} baris menunggu`, active: true }]),
    ).values(),
  ];
  const undecided = rows.filter((r) => !decided[r.key]?.decision).length;

  const decide = (key: string, patch: Partial<Decided>) => {
    setDecided((d) => ({ ...d, [key]: { decision: d[key]?.decision ?? null, reason: d[key]?.reason ?? "", ...patch } }));
    touched();
  };

  async function save(post: boolean) {
    setSaving(true);
    const result = await saveQcCheckAction(check?.id ?? null, {
      unit_id: unitId,
      qc_date: date,
      inspector,
      note,
      lines: rows.flatMap((r) => r.buckets.map((b) => ({ bucket_id: b.id, decision: decided[r.key]?.decision ?? null, reason: decided[r.key]?.reason ?? "" }))),
    });
    if (!result.ok) {
      setSaving(false);
      setAsking(false);
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    if (!post) {
      setSaving(false);
      toast("QC Check disimpan", `${result.no} · Draft`, "ok");
      router.push(backToUnit);
      return;
    }
    const done = await transitionQcCheckAction(result.id, "post", "");
    setSaving(false);
    setAsking(false);
    if (!done.ok) {
      toast("Draft disimpan, belum terposting", Object.values(done.errors)[0] ?? "Periksa kembali isian.", "err");
      router.push(`${QC_CHECK_PATH}/${result.id}/edit`);
      return;
    }
    setPostedNo(result.no);
  }

  return (
    <>
      <ExecutionHeader
        noun="QC Check"
        path={QC_CHECK_PATH}
        icon="check"
        no={check?.no ?? null}
        status={check?.status ?? "Draft"}
        editing={editing}
        isEdit={mode === "edit"}
        dirty={dirty}
        saving={saving}
        onSave={() => save(false)}
        onPost={can.post ? () => setAsking(true) : undefined}
        postDisabled={!rows.length || undecided > 0}
        backHref={backToUnit}
        unitLabel={crumbUnit}
        unitTab="qc"
        actions={
          check && (
            <ProdDocActions
              workflow={QC_CHECK_WORKFLOW}
              id={check.id}
              subject={check.no}
              status={check.status}
              can={can}
              run={(action, reason) => transitionQcCheckAction(check.id, action, reason)}
              doneHref={backToUnit}
            />
          )
        }
      />
      <div className="fgrid solo">
        <div>
          <div className="card">
            <FormBody>
              <FormSection title="Pemeriksaan">
                <FormRow>
                  <Field label="Tanggal" span={3} required={editing} error={errors.qc_date}>
                    {editing ? (
                      <DateInput
                        value={date}
                        invalid={Boolean(errors.qc_date)}
                        onChange={(v) => {
                          setDate(v);
                          touched();
                        }}
                      />
                    ) : (
                      ro(formatDate(date))
                    )}
                  </Field>
                  <Field label="Unit" span={5} required={editing} locked={editing && (mode === "edit" || rows.length > 0)} error={errors.unit_id}>
                    {mode === "new" && !rows.length ? (
                      <Combobox
                        value={unitId}
                        options={refs(options.units.map((u) => ({ id: u.id, label: u.label, name: `${u.name} · ${u.waiting} menunggu` })))}
                        placeholder="Pilih Unit…"
                        emptyText="Belum ada unit ber-QC."
                        onChange={(v) => {
                          setUnitId(v);
                          setKeys([]);
                          setPartaiPick(null);
                          touched();
                        }}
                      />
                    ) : (
                      ro(idc(check?.unitLabel ?? unit?.label ?? "", check?.unitName ?? unit?.name ?? ""))
                    )}
                  </Field>
                  <Field label="Partai" span={4} locked={editing && rows.length > 0} help={editing && !rows.length && partaiChoices.length ? "opsional, menyaring Job" : undefined}>
                    {editing && !rows.length && unitId && partaiChoices.length ? (
                      <Combobox value={partaiPick} options={partaiChoices} placeholder="Semua partai…" onChange={(v) => setPartaiPick(v)} />
                    ) : rows[0]?.partaiNo ? (
                      ro(<span className="mono">{rows[0].partaiNo}</span>)
                    ) : (
                      <div className="ro nil">{rows.length ? "sebelum partai" : unitId ? "tidak ada partai yang menunggu" : "Pilih Unit dulu…"}</div>
                    )}
                  </Field>
                  <Field label="Catatan" span={12}>
                    {editing ? (
                      <textarea
                        className="ta"
                        rows={2}
                        value={note}
                        placeholder="Keterangan tambahan…"
                        onChange={(e) => {
                          setNote(e.target.value);
                          touched();
                        }}
                      />
                    ) : note ? (
                      <div className="ro multi">{note}</div>
                    ) : (
                      <div className="ro multi nil">tidak diisi</div>
                    )}
                  </Field>
                </FormRow>
              </FormSection>
              {check?.reason && (
                <p className="fnote">
                  <b>Dibatalkan:</b> {check.reason}
                </p>
              )}
            </FormBody>
          </div>

          <FormTabs
            tabs={[
              {
                key: "qc",
                label: "QC",
                icon: "check",
                count: rows.length,
                bad: tabHasError(errors, "_lines", "lines."),
                content: (
                  <div className="card">
                    <div className="card-h">
                      <span className="ci">
                        <Icon name="check" size={15} />
                      </span>
                      <div className="ct">
                        <h3>Hasil yang Diperiksa</h3>
                        <p>
                          {editing
                            ? `Satu baris satu No. Job, diputuskan utuh. ${rows.length ? (undecided ? `${undecided} baris belum diputuskan.` : "Semua baris sudah diputuskan.") : ""}`
                            : "Lulus masuk Stand By; Balik kembali ke Persiapan unit ini."}
                        </p>
                      </div>
                      {editing && rows.length > 0 && undecided > 0 && (
                        <button
                          className="btn sm"
                          onClick={() => {
                            setDecided((d) => ({ ...d, ...Object.fromEntries(rows.filter((r) => !d[r.key]?.decision).map((r) => [r.key, { decision: "Pass" as const, reason: "" }])) }));
                            touched();
                          }}
                        >
                          Lulus Semua
                        </button>
                      )}
                    </div>
                    {editing && unitId && (
                      <InputBar
                        choices={addable.map((w) => ({
                          key: w.key,
                          jobNo: w.jobNo,
                          lotNo: w.buckets[0].lotNo,
                          itemName: w.buckets[0].itemName,
                          count: w.buckets.length,
                          partaiId: w.partaiId,
                          partaiNo: w.partaiNo,
                          grams: gramOf(w),
                        }))}
                        emptyText={`Tidak ada lagi yang menunggu QC di ${unit?.label ?? ""}.`}
                        onAdd={(k) => {
                          setKeys((x) => [...x, k]);
                          touched();
                        }}
                      />
                    )}
                    <ErrorBox text={errors._lines} />
                    {rows.length ? (
                      <div className="tw">
                        <table className="grid ltab" style={{ minWidth: 780 }}>
                          <thead>
                            <tr>
                              <th>No. Job / No. Stok</th>
                              <th className="num" style={{ width: 120 }}>
                                Gram
                              </th>
                              <th style={{ width: 170 }}>Keputusan</th>
                              <th style={{ width: 220 }}>Alasan Balik</th>
                              {editing && <th style={{ width: 40 }} />}
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((r) => {
                              const d = decided[r.key];
                              return (
                                <tr key={r.key} className={d?.decision === "Return" ? "overrow" : undefined}>
                                  <td>
                                    {r.jobNo ? <div className="mono">{r.jobNo}</div> : null}
                                    {r.buckets.map((b) => (
                                      <div key={b.id}>
                                        {idc(b.lotNo, b.itemName)}
                                        {b.isBjl && <span className="bdg s-mute">BJL</span>}
                                        <span className="mut"> · {`${qtyText(check?.lines.find((l) => l.bucketId === b.id)?.qty ?? b.qty)} ${b.uomLabel}`}</span>
                                      </div>
                                    ))}
                                  </td>
                                  <td className="num">{qtyText(gramOf(r))}</td>
                                  <td>
                                    {editing ? (
                                      <span className="dtog" role="group" aria-label={`Keputusan ${r.jobNo ?? r.buckets[0].lotNo}`}>
                                        {(["Pass", "Return"] as QcDecision[]).map((v) => (
                                          <button key={v} type="button" className={d?.decision === v ? "on" : undefined} onClick={() => decide(r.key, { decision: v })}>
                                            {QC_DECISION_TEXT[v]}
                                          </button>
                                        ))}
                                      </span>
                                    ) : d?.decision ? (
                                      <span className={`bdg ${d.decision === "Pass" ? "s-ok" : "s-warn"}`}>{QC_DECISION_TEXT[d.decision]}</span>
                                    ) : (
                                      <span className="dash">—</span>
                                    )}
                                  </td>
                                  <td>
                                    {editing && d?.decision === "Return" ? (
                                      <input className="inp sm" value={d.reason} placeholder="opsional" onChange={(e) => decide(r.key, { reason: e.target.value })} />
                                    ) : (
                                      <span className="mut">{d?.reason || <span className="dash">—</span>}</span>
                                    )}
                                  </td>
                                  {editing && (
                                    <td>
                                      <button
                                        className="iact del"
                                        title="Keluarkan baris"
                                        onClick={() => {
                                          setKeys((k) => k.filter((x) => x !== r.key));
                                          touched();
                                        }}
                                      >
                                        <Icon name="trash" size={14} />
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="empty">
                        <h4>{unitId ? "Belum ada baris" : "Pilih Unit dulu…"}</h4>
                        {unitId && <p>Pilih atau scan No. Job / No. Stok di baris input di atas, lalu Tambah.</p>}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: "inspector",
                label: "Pemeriksa",
                icon: "user",
                count: inspector ? 1 : 0,
                content: (
                  <div className="card">
                    <FormBody>
                      <FormSection title="Pemeriksa">
                        <FormRow>
                          <Field label="Pemeriksa" span={6} help="nama yang memeriksa, opsional">
                            {editing ? (
                              <input
                                className="inp"
                                value={inspector}
                                onChange={(e) => {
                                  setInspector(e.target.value);
                                  touched();
                                }}
                              />
                            ) : (
                              ro(inspector || "—")
                            )}
                          </Field>
                        </FormRow>
                      </FormSection>
                    </FormBody>
                  </div>
                ),
              },
            ]}
          />
        </div>
      </div>

      <ConfirmDialog
        open={asking}
        icon="check"
        tone="brand"
        title="Posting QC Check?"
        subject={unitLabel ?? undefined}
        body={`${rows.length} baris: Lulus ke Stand By, Balik ke Persiapan unit ini. Dokumen yang sudah diposting tidak dapat diubah.`}
        confirmLabel="Ya, Posting"
        busy={saving}
        onConfirm={() => save(true)}
        onCancel={() => setAsking(false)}
      />
      <PostedDialog
        no={postedNo}
        done="Selesai"
        onDone={() => router.push(backToUnit)}
        onAgain={() => router.push(crumbUnit ? `${QC_CHECK_PATH}/new?unit=${encodeURIComponent(crumbUnit)}&n=${Date.now()}` : `${QC_CHECK_PATH}/new?n=${Date.now()}`)}
      />
    </>
  );
}
