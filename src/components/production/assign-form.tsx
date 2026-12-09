"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { MoneyInput } from "@/components/ui/money-input";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { useToast } from "@/components/ui/toast";
import { PostedDialog, workspaceHref, AuxCard, ErrorBox, ExecutionHeader, idc, newKey, qtyText, refs, ro, type AuxRow } from "@/components/production/execution-parts";
import { InputBar } from "@/components/production/input-bar";
import { ProdDocActions } from "@/components/production/production-doc-actions";
import { saveAssignAction, transitionAssignAction } from "@/app/actions/production-execution";
import { ASSIGN_PATH, ASSIGN_WORKFLOW } from "@/lib/erp/production-execution-workflow";
import type { ProdDocAbilities } from "@/lib/erp/production-doc-workflow";
import type { BucketOption } from "@/lib/erp/production-doc";
import type { AssignOptions, AssignView } from "@/lib/erp/production-assign";
import { formatDate, todayIso } from "@/lib/format";

/**
 * Assign in all three modes (W74, A5): opened from the Workspace with
 * the Jobs ticked there, more added through the input bar. A row is one Job, taken
 * whole (W96), or one No. Stok without a Job, which may be taken in part; each
 * row has exactly one karyawan. One partai per document (W76). The process form of
 * P376: header Tanggal · Unit · Partai · Catatan, then tabs Assign and Bahan
 * Penolong; no value on screen (P275).
 */

type Picked = { bucket_id: number; qty: string; employee_id: number | null };
type Group = { key: string; members: BucketOption[] };

/** A Job's group key: goods without a No. Job stand alone. */
const groupOf = (b: BucketOption) => (b.jobId ? `j${b.jobId}` : `b${b.id}`);
const groupsOf = (rows: BucketOption[]): Group[] => {
  const out = new Map<string, BucketOption[]>();
  for (const b of rows) out.set(groupOf(b), [...(out.get(groupOf(b)) ?? []), b]);
  return [...out].map(([key, members]) => ({ key, members }));
};

export function AssignForm({
  mode,
  assign,
  options,
  can,
  initialBucketIds = [],
  initialUnitId,
}: {
  mode: "new" | "edit" | "view";
  assign: AssignView | null;
  options: AssignOptions;
  can: ProdDocAbilities;
  /** The rows ticked in the Workspace Unit. */
  initialBucketIds?: number[];
  /** The Unit a tab button opened it on, with nothing picked yet. */
  initialUnitId?: number;
  /** The form's *Posting* just saved this Draft: open the confirmation (D2). */
  autoPost?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const scanned = options.inputs.filter((b) => initialBucketIds.includes(b.id));
  const [unitId, setUnitId] = useState<number | null>(assign?.unitId ?? scanned[0]?.unitId ?? initialUnitId ?? (options.units.length === 1 ? options.units[0].id : null));
  const [date, setDate] = useState(assign?.date ?? todayIso());
  const [resultNote, setResultNote] = useState(assign?.resultNote ?? "");
  const [note, setNote] = useState(assign?.note ?? "");
  const [picked, setPicked] = useState<Picked[]>(() => assign?.lines.map((l) => ({ bucket_id: l.bucketId, qty: String(l.qty), employee_id: l.employeeId })) ?? scanned.map((b) => ({ bucket_id: b.id, qty: String(b.qty), employee_id: null })));
  const [aux, setAux] = useState<AuxRow[]>(() => assign?.aux.map((a) => ({ key: newKey(), bucket_id: a.bucketId, qty: String(a.qty), job_id: a.jobId })) ?? []);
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
  const unitLabel = assign?.unitLabel ?? unit?.label ?? null;
  // A new form opened from the register stays in the Dokumen menu (P368).
  const fromMenu = mode === "new" && !initialBucketIds.length && !initialUnitId;
  const crumbUnit = fromMenu ? null : unitLabel;
  const backToUnit = crumbUnit ? workspaceHref(crumbUnit, "Assign") : ASSIGN_PATH;
  const byId = new Map(options.inputs.map((b) => [b.id, b]));
  const pickOf = new Map(picked.map((p) => [p.bucket_id, p]));
  const chosen = picked.flatMap((p) => byId.get(p.bucket_id) ?? []);
  const lines = groupsOf(chosen);
  const partai = chosen.find((b) => b.partaiId)?.partaiId ?? null;
  // What else waits here, of the same partai once one is chosen (W76).
  const waiting = groupsOf(options.inputs.filter((b) => b.unitId === unitId && b.qty > 0 && !pickOf.has(b.id)));
  const addable = waiting.filter((g) => !partai || !g.members[0].partaiId || g.members[0].partaiId === partai);

  const setWorker = (members: BucketOption[], employee_id: number | null) => {
    const ids = new Set(members.map((b) => b.id));
    setPicked((p) => p.map((x) => (ids.has(x.bucket_id) ? { ...x, employee_id } : x)));
    touched();
  };
  const remove = (members: BucketOption[]) => {
    const ids = new Set(members.map((b) => b.id));
    setPicked((p) => p.filter((x) => !ids.has(x.bucket_id)));
    touched();
  };
  const firstWorker = lines.length ? (pickOf.get(lines[0].members[0].id)?.employee_id ?? null) : null;

  async function save(post: boolean) {
    setSaving(true);
    const result = await saveAssignAction(assign?.id ?? null, {
      unit_id: unitId,
      assign_date: date,
      result_note: resultNote,
      note,
      lines: picked.map((p) => ({ bucket_id: p.bucket_id, qty: p.qty, employee_id: p.employee_id })),
      aux: aux.map((a) => ({ bucket_id: a.bucket_id, qty: a.qty, job_id: a.job_id })),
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
      toast("Assign disimpan", `${result.no} · Draft`, "ok");
      router.push(backToUnit);
      return;
    }
    const done = await transitionAssignAction(result.id, "post", "");
    setSaving(false);
    setAsking(false);
    if (!done.ok) {
      toast("Draft disimpan, belum terposting", Object.values(done.errors)[0] ?? "Periksa kembali isian.", "err");
      router.push(`${ASSIGN_PATH}/${result.id}/edit`);
      return;
    }
    setPostedNo(result.no);
  }

  const jobChoices = [...new Map(chosen.filter((b) => b.jobId).map((b) => [b.jobId!, { id: b.jobId!, label: b.jobNo!, name: b.lotNo }])).values()];
  const errorOf = (id: number) => {
    const i = picked.findIndex((p) => p.bucket_id === id);
    return errors[`lines.${i}.bucket_id`] ?? errors[`lines.${i}.qty`] ?? errors[`lines.${i}.employee_id`];
  };
  const worker = (id: number | null) => options.employees.find((e) => e.id === id);

  return (
    <>
      <ExecutionHeader
        noun="Assign"
        path={ASSIGN_PATH}
        icon="check"
        no={assign?.no ?? null}
        status={assign?.status ?? "Draft"}
        editing={editing}
        isEdit={mode === "edit"}
        dirty={dirty}
        saving={saving}
        onSave={() => save(false)}
        onPost={can.post ? () => setAsking(true) : undefined}
        backHref={backToUnit}
        unitLabel={crumbUnit}
        unitTab="Assign"
        actions={
          assign && (
            <ProdDocActions
              workflow={ASSIGN_WORKFLOW}
              id={assign.id}
              subject={assign.no}
              status={assign.status}
              can={can}
              run={(action, reason) => transitionAssignAction(assign.id, action, reason)}
              doneHref={backToUnit}
            />
          )
        }
      />
      <div className="fgrid solo">
        <div>
          <div className="card">
            <FormBody>
              <FormSection title="Pengerjaan">
                <FormRow>
                  <Field label="Tanggal" span={3} required={editing} help={editing ? "biaya masuk periode ini" : undefined} error={errors.assign_date}>
                    {editing ? (
                      <DateInput
                        value={date}
                        invalid={Boolean(errors.assign_date)}
                        onChange={(v) => {
                          setDate(v);
                          touched();
                        }}
                      />
                    ) : (
                      ro(formatDate(date))
                    )}
                  </Field>
                  <Field label="Unit" span={5} required={editing} locked={editing && (mode === "edit" || picked.length > 0)} error={errors.unit_id}>
                    {mode === "new" && !picked.length ? (
                      <Combobox
                        value={unitId}
                        options={refs(options.units)}
                        placeholder="Pilih Unit…"
                        emptyText="Belum ada unit Assign."
                        onChange={(v) => {
                          setUnitId(v);
                          setPicked([]);
                          setAux([]);
                          touched();
                        }}
                      />
                    ) : (
                      ro(idc(assign?.unitLabel ?? unit?.label ?? "", assign?.unitName ?? unit?.name ?? ""))
                    )}
                  </Field>
                  <Field label="Partai" span={4}>
                    {chosen[0]?.partaiNo ? ro(<span className="mono">{chosen.find((b) => b.partaiNo)!.partaiNo}</span>) : <div className="ro nil">{chosen.length ? "sebelum partai" : "mengikuti baris"}</div>}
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
              {assign?.reason && (
                <p className="fnote">
                  <b>Dibatalkan:</b> {assign.reason}
                </p>
              )}
            </FormBody>
          </div>

          <FormTabs
            tabs={[
              {
                key: "assign",
                label: "Assign",
                icon: "users",
                count: lines.length,
                bad: tabHasError(errors, "_lines", "lines.", "result_note"),
                content: (
          <div className="card">
            <div className="card-h">
              <span className="ci">
                <Icon name="users" size={15} />
              </span>
              <div className="ct">
                <h3>Daftar Job</h3>
                <p>Satu No. Job dikerjakan utuh, tepat satu karyawan. Satu dokumen satu partai.</p>
              </div>
              {editing && lines.length > 1 && (
                <button className="btn sm" disabled={!firstWorker} onClick={() => setWorker(chosen, firstWorker)}>
                  Samakan dengan Baris Pertama
                </button>
              )}
            </div>
            {editing && unitId && (
              <InputBar
                choices={addable.map((g) => ({
                  key: g.key,
                  jobNo: g.members[0].jobNo,
                  lotNo: g.members[0].lotNo,
                  itemName: g.members[0].itemName,
                  count: g.members.length,
                  partaiId: g.members[0].partaiId,
                  partaiNo: g.members[0].partaiNo,
                  qty: g.members.reduce((a, b) => a + b.qty, 0),
                  uomLabel: g.members[0].uomLabel,
                }))}
                partial={(c) => !c.jobNo}
                emptyText={`Tidak ada lagi di Persiapan ${unit?.label ?? ""}${partai ? " untuk partai ini" : ""}.`}
                onAdd={(k, taken) => {
                  const g = addable.find((x) => x.key === k)!;
                  setPicked((p) => [...p, ...g.members.map((b) => ({ bucket_id: b.id, qty: g.members[0].jobNo ? String(b.qty) : String(taken ?? b.qty), employee_id: null }))]);
                  touched();
                }}
              />
            )}
            <ErrorBox text={errors._lines} />
            {lines.length ? (
              <div className="tw">
                <table className="grid ltab" style={{ minWidth: 820 }}>
                  <thead>
                    <tr>
                      <th>No. Job / No. Stok</th>
                      <th className="num" style={{ width: 190 }}>
                        Jumlah
                      </th>
                      <th style={{ width: 230 }}>Karyawan</th>
                      {editing && <th style={{ width: 40 }} />}
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map(({ key, members }) => {
                      const head = members[0];
                      const pick = pickOf.get(head.id);
                      const err = members.map((b) => errorOf(b.id)).find(Boolean);
                      return (
                        <tr key={key} className={err ? "overrow" : undefined}>
                          <td>
                            {head.jobNo && <div className="mono">{head.jobNo}</div>}
                            {members.map((b) => (
                              <div key={b.id}>
                                {idc(b.lotNo, b.itemName)}
                                {b.isBjl && <span className="bdg s-mute">BJL</span>}
                                {b.qcCheckId && <span className="bdg s-warn">Balik QC · biaya unit masuk lagi</span>}
                              </div>
                            ))}
                            {err && <span className="overtag">{err}</span>}
                          </td>
                          <td className="num">
                            {editing && !head.jobId && pick ? (
                              <div className="qcell">
                                <MoneyInput
                                  size="sm"
                                  decimals={4}
                                  value={pick.qty}
                                  over={Number(pick.qty) > head.qty}
                                  ariaLabel={`Jumlah ${head.lotNo}`}
                                  onChange={(v) => {
                                    setPicked((p) => p.map((x) => (x.bucket_id === head.id ? { ...x, qty: v } : x)));
                                    touched();
                                  }}
                                />
                                <span className="qu">{head.uomLabel}</span>
                              </div>
                            ) : (
                              members.map((b) => <div key={b.id}>{`${qtyText(Number(pickOf.get(b.id)?.qty ?? b.qty))} ${b.uomLabel}`}</div>)
                            )}
                          </td>
                          <td>
                            {editing ? (
                              <Combobox size="sm" value={pick?.employee_id ?? null} options={refs(options.employees)} placeholder="Pilih karyawan…" emptyText="Belum ada Karyawan." onChange={(v) => setWorker(members, v)} />
                            ) : (
                              worker(pick?.employee_id ?? null) && idc(worker(pick!.employee_id)!.label, worker(pick!.employee_id)!.name)
                            )}
                          </td>
                          {editing && (
                            <td>
                              <button className="iact del" title="Keluarkan baris" onClick={() => remove(members)}>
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
                <h4>{unitId ? "Belum ada No. Job" : "Pilih Unit dulu…"}</h4>
                {unitId && <p>Pilih atau scan No. Job / No. Stok di baris input di atas, lalu Tambah.</p>}
              </div>
            )}
            {(unit?.resultNote || resultNote) && (
              <FormBody>
                <FormRow>
                  <Field label="Catatan Hasil" span={12} help={editing ? "jenis dan berat, dibawa ke Penyebaran" : undefined}>
                    {editing ? (
                      <textarea
                        className="ta"
                        rows={2}
                        value={resultNote}
                        placeholder="mis. Jenis A, 500 g"
                        onChange={(e) => {
                          setResultNote(e.target.value);
                          touched();
                        }}
                      />
                    ) : (
                      <div className="ro multi">{resultNote}</div>
                    )}
                  </Field>
                </FormRow>
              </FormBody>
            )}
          </div>
                ),
              },
              (editing || aux.length > 0) && {
                key: "aux",
                label: "Bahan Penolong",
                icon: "box",
                count: aux.length,
                bad: tabHasError(errors, "aux."),
                content: (
                  <AuxCard
                    rows={aux}
                    options={options.aux.filter((b) => b.unitId === unitId || aux.some((a) => a.bucket_id === b.id))}
                    jobs={jobChoices}
                    editing={editing}
                    errors={errors}
                    noValue
                    onChange={(r) => {
                      setAux(r);
                      touched();
                    }}
                  />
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
        title="Posting Assign?"
        subject={unitLabel ?? undefined}
        body={`${lines.length} No. Job dikerjakan. Qty dan No. Stok tetap; dokumen yang sudah diposting tidak dapat diubah.`}
        confirmLabel="Ya, Posting"
        busy={saving}
        onConfirm={() => save(true)}
        onCancel={() => setAsking(false)}
      />
      <PostedDialog
        no={postedNo}
        done="Selesai"
        onDone={() => router.push(backToUnit)}
        onAgain={() => router.push(crumbUnit ? `${ASSIGN_PATH}/new?unit=${encodeURIComponent(crumbUnit)}&n=${Date.now()}` : `${ASSIGN_PATH}/new?n=${Date.now()}`)}
      />
    </>
  );
}
