"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Combobox } from "@/components/ui/combobox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { AuxCard, ErrorBox, ExecutionHeader, PostedDialog, idc, newKey, qtyText, refs, ro, workspaceHref, type AuxRow } from "@/components/production/execution-parts";
import { InputBar } from "@/components/production/input-bar";
import { ProdDocActions } from "@/components/production/production-doc-actions";
import { saveMixingAction, transitionMixingAction } from "@/app/actions/production-execution";
import { MIXING_PATH, MIXING_WORKFLOW } from "@/lib/erp/production-execution-workflow";
import type { ProdDocAbilities } from "@/lib/erp/production-doc-workflow";
import type { MixingOptions, MixingView } from "@/lib/erp/production-mixing";
import { formatDate, todayIso } from "@/lib/format";

/**
 * Mixing (P374), Pola Hasil (P376): a partai's goods in the Mixing process are mixed
 * into new jenis. Tab **Input** takes them through the input bar — a Job whole, a No.
 * Stok without one in part; tab **Output** is filled like a scale — the jenis stays
 * chosen, type the gram, Enter. The two are not paired: the document is one pool. Then
 * Bahan Penolong and Karyawan, Ringkasan Gram under the tabs, *Simpan* or *Posting*,
 * and Buat Lagi or back. No prices on the screen (P275).
 */

type Take = { key: string; jobId: number | null; bucketId: number | null; qty: string };
type Out = { key: string; item_id: number | null; grams: string };

export function MixingForm({
  mode,
  mixing,
  options,
  can,
  initialJobId,
  initialBucketId,
  initialUnitId,
}: {
  mode: "new" | "edit" | "view";
  mixing: MixingView | null;
  options: MixingOptions;
  can: ProdDocAbilities;
  initialJobId?: number;
  initialBucketId?: number;
  initialUnitId?: number;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const bucketOf = new Map(options.inputs.map((b) => [b.id, b]));
  const itemOf = new Map(options.items.map((i) => [i.id, i]));
  const opened = options.inputs.find((b) => (initialJobId ? b.jobId === initialJobId : b.id === initialBucketId));

  const [unitId, setUnitId] = useState<number | null>(mixing?.unitId ?? opened?.unitId ?? initialUnitId ?? (options.units.length === 1 ? options.units[0].id : null));
  const [date, setDate] = useState(mixing?.date ?? todayIso());
  const [note, setNote] = useState(mixing?.note ?? "");
  const [workers, setWorkers] = useState<number[]>(mixing?.employeeIds ?? []);
  const [takes, setTakes] = useState<Take[]>(() => {
    if (mixing) {
      const jobs = new Set<number>();
      return mixing.inputs.flatMap((i): Take[] => {
        if (!i.jobId) return [{ key: newKey(), jobId: null, bucketId: i.bucketId, qty: String(i.qty) }];
        if (jobs.has(i.jobId)) return [];
        jobs.add(i.jobId);
        return [{ key: newKey(), jobId: i.jobId, bucketId: null, qty: "" }];
      });
    }
    if (initialJobId && opened) return [{ key: newKey(), jobId: initialJobId, bucketId: null, qty: "" }];
    if (opened) return [{ key: newKey(), jobId: null, bucketId: opened.id, qty: String(opened.qty) }];
    return [];
  });
  const [outs, setOuts] = useState<Out[]>(() => mixing?.outputs.map((o) => ({ key: newKey(), item_id: o.itemId, grams: String(o.grams) })) ?? []);
  const [aux, setAux] = useState<AuxRow[]>(() => mixing?.aux.map((a) => ({ key: newKey(), bucket_id: a.bucketId, qty: String(a.qty), job_id: null })) ?? []);
  const [jenis, setJenis] = useState<number | null>(null);
  const [gram, setGram] = useState("");
  const [entryError, setEntryError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [postedNo, setPostedNo] = useState<string | null>(null);
  const [partaiPick, setPartaiPick] = useState<number | null>(null);
  const gramBox = useRef<HTMLDivElement>(null);

  const touched = () => {
    setDirty(true);
    setErrors({});
  };
  const unit = options.units.find((u) => u.id === unitId);
  const unitLabel = mixing?.unitLabel ?? unit?.label ?? null;
  // A new form opened from the register stays in the Dokumen menu (P368).
  const fromMenu = mode === "new" && !initialJobId && !initialBucketId && !initialUnitId;
  const crumbUnit = fromMenu ? null : unitLabel;
  const backToUnit = crumbUnit ? workspaceHref(crumbUnit, "Mixing") : MIXING_PATH;
  const posted = mixing?.status === "Posted" ? mixing : null;
  const jobNoOf = (id: number) => mixing?.jobNos[id] ?? options.inputs.find((b) => b.jobId === id)?.jobNo ?? "";

  /** The buckets a row takes: a Job whole, or the loose No. Stok in part; once posted, what the document stored. */
  const takenOf = (t: Take) =>
    posted
      ? posted.inputs.filter((i) => (t.jobId ? i.jobId === t.jobId : !i.jobId && i.bucketId === t.bucketId)).flatMap((i) => {
          const b = bucketOf.get(i.bucketId);
          return b ? [{ b, grams: i.grams }] : [];
        })
      : t.jobId
        ? options.inputs.filter((b) => b.jobId === t.jobId && b.unitId === unitId && b.qty > 0).map((b) => ({ b, grams: b.grams ?? 0 }))
        : (() => {
            const b = t.bucketId ? bucketOf.get(t.bucketId) : undefined;
            if (!b || !(b.qty > 0)) return [];
            const q = Math.min(Number(t.qty) || 0, b.qty);
            return [{ b, grams: ((b.grams ?? 0) * q) / b.qty }];
          })();
  const gramsIn = takes.reduce((a, t) => a + takenOf(t).reduce((x, y) => x + y.grams, 0), 0);
  const gramsOut = outs.reduce((a, o) => a + (Number(o.grams) || 0), 0);
  const over = gramsOut > gramsIn + 1e-9;
  const complete = takes.length > 0 && outs.length > 0 && !over;

  const first = takes.length ? (takenOf(takes[0])[0]?.b ?? (takes[0].bucketId ? bucketOf.get(takes[0].bucketId) : undefined)) : undefined;
  // The inputs decide the partai; before any the header's pick narrows the input bar.
  const partaiId = takes.length ? (first?.partaiId ?? null) : partaiPick;
  const partaiNo = mixing?.partaiNo ?? (takes.length ? (first?.partaiNo ?? null) : null);

  const payload = () => ({
    unit_id: unitId,
    mixing_date: date,
    note,
    employee_ids: workers,
    inputs: takes.map((t) => ({ job_id: t.jobId, bucket_id: t.jobId ? null : t.bucketId, qty: t.jobId ? "" : t.qty })),
    outputs: outs.map((o) => ({ item_id: o.item_id, grams: o.grams })),
    aux: aux.map((a) => ({ bucket_id: a.bucket_id, qty: a.qty })),
  });

  /** Simpan keeps a Draft and returns; Posting saves and posts in one go (P286). */
  async function save(post: boolean) {
    setSaving(true);
    const result = await saveMixingAction(mixing?.id ?? null, payload());
    if (!result.ok) {
      setSaving(false);
      setAsking(false);
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._inputs ?? result.errors._outputs ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    if (!post) {
      setSaving(false);
      toast("Mixing disimpan", `${result.no} · Draft`, "ok");
      router.push(backToUnit);
      return;
    }
    const done = await transitionMixingAction(result.id, "post", "");
    setSaving(false);
    setAsking(false);
    if (!done.ok) {
      toast("Draft disimpan, belum terposting", Object.values(done.errors)[0] ?? "Periksa kembali isian.", "err");
      router.push(`${MIXING_PATH}/${result.id}/edit`);
      return;
    }
    setPostedNo(result.no);
  }

  // ------------------------------------------------------------ input bar
  const queue = options.inputs.filter((b) => b.unitId === unitId && b.qty > 0);
  const partaiChoices = [...new Map(queue.filter((b) => b.partaiId).map((b) => [b.partaiId!, { id: b.partaiId!, label: b.partaiNo ?? "", name: `${queue.filter((x) => x.partaiId === b.partaiId).length} No. Stok`, active: true }])).values()];
  const usedJobs = new Set(takes.flatMap((t) => (t.jobId ? [t.jobId] : [])));
  const usedBuckets = new Set(takes.flatMap((t) => (t.bucketId ? [t.bucketId] : [])));
  const choices = [
    ...[...new Map(queue.filter((b) => b.jobId && !usedJobs.has(b.jobId)).map((b) => [b.jobId!, b])).values()].map((b) => {
      const rows = queue.filter((x) => x.jobId === b.jobId);
      return { key: `j${b.jobId}`, jobNo: b.jobNo, lotNo: rows[0].lotNo, itemName: rows[0].itemName, count: rows.length, partaiId: b.partaiId, partaiNo: b.partaiNo, grams: rows.reduce((a, x) => a + (x.grams ?? 0), 0) };
    }),
    ...queue
      .filter((b) => !b.jobId && !usedBuckets.has(b.id))
      .map((b) => ({ key: `b${b.id}`, jobNo: null, lotNo: b.lotNo, itemName: b.itemName, count: 1, partaiId: b.partaiId, partaiNo: b.partaiNo, grams: b.grams ?? 0 })),
  ];
  function addTake(k: string, grams: number | null) {
    const b = k[0] === "j" ? undefined : bucketOf.get(Number(k.slice(1)));
    const qty = b ? (grams != null && b.grams ? (grams / b.grams) * b.qty : b.qty) : 0;
    setTakes((ts) => [...ts, { key: newKey(), jobId: k[0] === "j" ? Number(k.slice(1)) : null, bucketId: b?.id ?? null, qty: b ? String(Math.round(qty * 10_000) / 10_000) : "" }]);
    touched();
  }

  // ------------------------------------------------------------ output scale
  const focusGram = () => setTimeout(() => gramBox.current?.querySelector("input")?.focus(), 0);
  function addOutput(e: FormEvent) {
    e.preventDefault();
    if (!jenis) return setEntryError("Pilih Jenis.");
    if (!((Number(gram) || 0) > 0)) return setEntryError("Isi gram lebih dari 0.");
    setOuts((os) => [...os, { key: newKey(), item_id: jenis, grams: gram }]);
    touched();
    setGram("");
    setEntryError("");
    focusGram();
  }

  const takeError = (i: number) => errors[`inputs.${i}.job_id`] ?? errors[`inputs.${i}.bucket_id`] ?? errors[`inputs.${i}.qty`];

  return (
    <>
      <ExecutionHeader
        noun="Mixing"
        path={MIXING_PATH}
        icon="layers"
        no={mixing?.no ?? null}
        status={mixing?.status ?? "Draft"}
        editing={editing}
        isEdit={mode === "edit"}
        dirty={dirty}
        saving={saving}
        onSave={() => save(false)}
        onPost={can.post ? () => setAsking(true) : undefined}
        postDisabled={!complete}
        backHref={backToUnit}
        unitLabel={crumbUnit}
        unitTab="Mixing"
        actions={
          mixing && (
            <ProdDocActions
              workflow={MIXING_WORKFLOW}
              id={mixing.id}
              subject={mixing.no}
              status={mixing.status}
              can={can}
              run={(action, reason) => transitionMixingAction(mixing.id, action, reason)}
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
                  <Field label="Tanggal" span={3} required={editing} error={errors.mixing_date}>
                    {editing ? (
                      <DateInput
                        value={date}
                        invalid={Boolean(errors.mixing_date)}
                        onChange={(v) => {
                          setDate(v);
                          touched();
                        }}
                      />
                    ) : (
                      ro(formatDate(date))
                    )}
                  </Field>
                  <Field label="Unit" span={5} required={editing} locked={mode === "edit" || (takes.length > 0 && editing)} error={errors.unit_id}>
                    {editing && !takes.length ? (
                      <Combobox
                        value={unitId}
                        options={refs(options.units)}
                        placeholder="Pilih Unit…"
                        emptyText="Belum ada unit dengan proses Mixing."
                        onChange={(v) => {
                          setUnitId(v);
                          setPartaiPick(null);
                          touched();
                        }}
                      />
                    ) : (
                      ro(idc(mixing?.unitLabel ?? unit?.label ?? "", mixing?.unitName ?? unit?.name ?? ""))
                    )}
                  </Field>
                  <Field label="Partai" span={4} locked={editing && takes.length > 0} help={editing && !takes.length && partaiChoices.length ? "opsional, menyaring input" : undefined}>
                    {editing && !takes.length && unitId && partaiChoices.length ? (
                      <Combobox value={partaiPick} options={partaiChoices} placeholder="Semua partai…" onChange={(v) => setPartaiPick(v)} />
                    ) : partaiNo ? (
                      ro(<span className="mono">{partaiNo}</span>)
                    ) : (
                      <div className="ro nil">{takes.length ? "sebelum partai" : unitId ? "tidak ada partai di proses Mixing" : "Pilih Unit dulu…"}</div>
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
              {mixing?.reason && (
                <p className="fnote">
                  <b>Dibatalkan:</b> {mixing.reason}
                </p>
              )}
            </FormBody>
          </div>

          <FormTabs
            tabs={[
              {
                key: "input",
                label: "Input",
                icon: "layers",
                count: takes.length,
                bad: tabHasError(errors, "_inputs", "inputs."),
                content: (
                  <div className="card">
                    <div className="card-h">
                      <span className="ci">
                        <Icon name="layers" size={15} />
                      </span>
                      <div className="ct">
                        <h3>Input</h3>
                        <p>Barang yang dicampur, satu partai. No. Job diambil utuh; No. Stok tanpa Job boleh sebagian.</p>
                      </div>
                    </div>
                    {editing && unitId && (
                      <InputBar
                        choices={choices.filter((c) => (!takes.length && !partaiId) || (c.partaiId ?? null) === partaiId)}
                        partial={(c) => !c.jobNo}
                        emptyText={`Tidak ada lagi yang menunggu di proses Mixing ${unit?.label ?? ""}.`}
                        onAdd={addTake}
                      />
                    )}
                    <ErrorBox text={errors._inputs} />
                    {takes.length ? (
                      <div className="tw">
                        <table className="grid" style={{ minWidth: 760 }}>
                          <thead>
                            <tr>
                              <th style={{ width: 44 }}>No</th>
                              <th style={{ width: 190 }}>No. Job</th>
                              <th style={{ width: 170 }}>No. Stok</th>
                              <th>Item</th>
                              <th className="num" style={{ width: 110 }}>
                                Gram
                              </th>
                              {editing && <th style={{ width: 40 }} />}
                            </tr>
                          </thead>
                          <tbody>
                            {takes.map((t, i) => {
                              const taken = takenOf(t);
                              const b = taken[0]?.b ?? (t.bucketId ? bucketOf.get(t.bucketId) : undefined);
                              const err = takeError(i);
                              const items = [...new Set(taken.map((x) => x.b.itemLabel))];
                              return (
                                <tr key={t.key} className={err ? "overrow" : undefined}>
                                  <td className="no">{i + 1}</td>
                                  <td>{t.jobId ? <span className="mono">{jobNoOf(t.jobId)}</span> : <span className="dash">Tanpa No. Job</span>}</td>
                                  <td>{taken.length === 1 || !t.jobId ? <span className="mono">{b?.lotNo}</span> : `${taken.length} No. Stok`}</td>
                                  <td>
                                    {items.length === 1 && b ? idc(b.itemLabel, b.itemName) : items.join(", ")}
                                    {b?.qcCheckId && <span className="bdg s-warn">Balik QC</span>}
                                    {err && <span className="overtag">{err}</span>}
                                  </td>
                                  <td className="num">
                                    {editing && !t.jobId && b ? (
                                      <MoneyInput
                                        size="sm"
                                        decimals={4}
                                        value={t.qty}
                                        over={(Number(t.qty) || 0) > b.qty}
                                        ariaLabel="Jumlah diambil"
                                        onChange={(v) => {
                                          setTakes((ts) => ts.map((x) => (x.key === t.key ? { ...x, qty: v } : x)));
                                          touched();
                                        }}
                                      />
                                    ) : (
                                      qtyText(taken.reduce((a, x) => a + x.grams, 0))
                                    )}
                                  </td>
                                  {editing && (
                                    <td>
                                      <button
                                        className="iact del"
                                        title="Keluarkan baris"
                                        onClick={() => {
                                          setTakes((ts) => ts.filter((x) => x.key !== t.key));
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
                        <h4>{unitId ? "Belum ada input" : "Pilih Unit dulu…"}</h4>
                        {unitId && <p>Pilih atau scan No. Job / No. Stok di baris input di atas, lalu Tambah.</p>}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: "output",
                label: "Output",
                icon: "layers",
                count: outs.length,
                bad: tabHasError(errors, "_outputs", "outputs."),
                content: (
                  <div className="card">
                    <div className="card-h">
                      <span className="ci">
                        <Icon name="layers" size={15} />
                      </span>
                      <div className="ct">
                        <h3>Output</h3>
                        <p>Hasil campuran. Tiap output menjadi No. Stok baru tanpa No. Job, menunggu Job Order.</p>
                      </div>
                    </div>
                    <ErrorBox text={errors._outputs} />
                    {editing && (
                      <form className="toolbar" onSubmit={addOutput}>
                        <div style={{ width: 300 }}>
                          <Combobox
                            value={jenis}
                            options={refs(options.items)}
                            placeholder="Pilih Jenis…"
                            emptyText="Belum ada Barang dengan Kelola Stok."
                            onChange={(v) => {
                              setJenis(v);
                              focusGram();
                            }}
                          />
                        </div>
                        <div style={{ width: 170 }} ref={gramBox}>
                          <MoneyInput decimals={4} value={gram} disabled={!jenis} placeholder={jenis ? "0" : "Pilih Jenis dulu…"} ariaLabel="Gram hasil" onChange={(v) => setGram(v)} />
                        </div>
                        <button type="submit" className="btn primary" disabled={!jenis || !((Number(gram) || 0) > 0)}>
                          <Icon name="plus" size={14} /> Tambah
                        </button>
                        <span className="uw-hint">{entryError || "Jenis tetap terpilih; ketik gram lalu Enter."}</span>
                      </form>
                    )}
                    {outs.length ? (
                      <div className="tw">
                        <table className="grid" style={{ minWidth: 560 }}>
                          <thead>
                            <tr>
                              <th style={{ width: 48 }}>No</th>
                              <th>Jenis</th>
                              <th style={{ width: 200 }}>No. Stok Baru</th>
                              <th className="num" style={{ width: 120 }}>
                                Gram
                              </th>
                              {editing && <th style={{ width: 40 }} />}
                            </tr>
                          </thead>
                          <tbody>
                            {/* Newest on top, as on the scale. */}
                            {outs
                              .map((o, i) => ({ o, i }))
                              .reverse()
                              .map(({ o, i }) => {
                                const item = o.item_id ? itemOf.get(o.item_id) : undefined;
                                const err = errors[`outputs.${i}.item_id`] ?? errors[`outputs.${i}.grams`];
                                return (
                                  <tr key={o.key} className={err ? "overrow" : undefined}>
                                    <td className="no">{i + 1}</td>
                                    <td>
                                      {item ? idc(item.label, item.name) : null}
                                      {item?.isBjl && <span className="bdg s-mute">BJL</span>}
                                      {err && <span className="overtag">{err}</span>}
                                    </td>
                                    <td className="mono">{mixing?.outputs[i]?.trackingNo ?? <span className="dash">saat Posting</span>}</td>
                                    <td className="num">{qtyText(Number(o.grams))}</td>
                                    {editing && (
                                      <td>
                                        <button
                                          className="iact del"
                                          title="Hapus hasil"
                                          onClick={() => {
                                            setOuts((os) => os.filter((x) => x.key !== o.key));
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
                        <h4>Belum ada output</h4>
                        {editing && <p>Pilih Jenis, ketik gram, lalu Enter.</p>}
                      </div>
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
              {
                key: "workers",
                label: "Karyawan",
                icon: "user",
                count: workers.length,
                bad: tabHasError(errors, "employee_ids"),
                content: (
                  <div className="card">
                    <div className="card-h">
                      <span className="ci">
                        <Icon name="user" size={15} />
                      </span>
                      <div className="ct">
                        <h3>Karyawan</h3>
                        <p>Yang mengerjakan Mixing ini. Opsional, boleh lebih dari satu.</p>
                      </div>
                    </div>
                    <ErrorBox text={errors.employee_ids} />
                    <div style={{ padding: 14 }}>
                      {editing ? (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {options.employees.map((e) => {
                            const on = workers.includes(e.id);
                            return (
                              <button
                                key={e.id}
                                type="button"
                                className={`btn sm${on ? " primary" : ""}`}
                                aria-pressed={on}
                                onClick={() => {
                                  setWorkers((w) => (on ? w.filter((x) => x !== e.id) : [...w, e.id]));
                                  touched();
                                }}
                              >
                                {e.name}
                              </button>
                            );
                          })}
                          {!options.employees.length && <span className="uw-hint">Belum ada Karyawan aktif.</span>}
                        </div>
                      ) : workers.length ? (
                        ro(
                          options.employees
                            .filter((e) => workers.includes(e.id))
                            .map((e) => e.name)
                            .join(", ")
                        )
                      ) : (
                        <div className="ro nil">tidak diisi</div>
                      )}
                    </div>
                  </div>
                ),
              },
            ]}
            foot={
              (takes.length > 0 || outs.length > 0) && (
                <div className="card" style={{ marginTop: 14, padding: 14 }}>
                  <div className="impact">
                    <div className="ttl">Ringkasan Gram</div>
                    <div className="ir">
                      <span>Diambil · {takes.length} baris</span>
                      <b>{qtyText(gramsIn)} g</b>
                    </div>
                    <div className="ir">
                      <span>Output · {outs.length} No. Stok baru</span>
                      <b>{qtyText(gramsOut)} g</b>
                    </div>
                    <div className="ir tot">
                      <span>{over ? "Output melebihi input" : "Susut"}</span>
                      <b>{qtyText(gramsIn - gramsOut)} g</b>
                    </div>
                  </div>
                </div>
              )
            }
          />
        </div>
      </div>

      <ConfirmDialog
        open={asking}
        icon="check"
        tone="brand"
        title="Posting Mixing?"
        subject={unitLabel ?? undefined}
        body={`${qtyText(gramsIn)} g dicampur menjadi ${outs.length} No. Stok baru (${qtyText(gramsOut)} g) yang menunggu Job Order. Dokumen yang sudah diposting tidak dapat diubah.`}
        confirmLabel="Ya, Posting"
        busy={saving}
        onConfirm={() => save(true)}
        onCancel={() => setAsking(false)}
      />

      <PostedDialog
        no={postedNo}
        done="Selesai"
        again="Buat Lagi"
        onDone={() => router.push(backToUnit)}
        onAgain={() => router.push(crumbUnit ? `${MIXING_PATH}/new?unit=${encodeURIComponent(crumbUnit)}&n=${Date.now()}` : `${MIXING_PATH}/new?n=${Date.now()}`)}
      />
    </>
  );
}
