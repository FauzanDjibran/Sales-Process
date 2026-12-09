"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Combobox } from "@/components/ui/combobox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { AuxCard, ErrorBox, ExecutionHeader, PostedDialog, idc, newKey, qtyText, refs, ro, workspaceHref, type AuxRow } from "@/components/production/execution-parts";
import { InputBar } from "@/components/production/input-bar";
import { ProdDocActions } from "@/components/production/production-doc-actions";
import { savePackingAction, transitionPackingAction } from "@/app/actions/production-execution";
import { PACKING_PATH, PACKING_WORKFLOW } from "@/lib/erp/production-execution-workflow";
import type { ProdDocAbilities } from "@/lib/erp/production-doc-workflow";
import type { PackingOptions, PackingView } from "@/lib/erp/production-packing";
import { formatDate, todayIso } from "@/lib/format";

/**
 * Packing (P375), Pola Hasil (P376): tab **Packing** lists the finished goods, one per
 * line — the item and its quantity, added from the toolbar; clicking a line opens its
 * inputs, taken through the input bar (a Job whole, a No. Stok without one in part, any
 * partai). No Partai in the header: partai may mix here (PK4). Then Bahan Penolong,
 * Ringkasan Gram under the tabs, *Simpan* or *Posting*, and Buat Lagi or back. No prices
 * on the screen (P275).
 */

type Take = { key: string; jobId: number | null; bucketId: number | null; qty: string };
type Line = { key: string; itemId: number; qty: string; takes: Take[] };

const GRAM_UOM = "GR";

export function PackingForm({
  mode,
  packing,
  options,
  can,
  initialJobId,
  initialBucketId,
  initialUnitId,
}: {
  mode: "new" | "edit" | "view";
  packing: PackingView | null;
  options: PackingOptions;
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

  const [unitId, setUnitId] = useState<number | null>(packing?.unitId ?? opened?.unitId ?? initialUnitId ?? (options.units.length === 1 ? options.units[0].id : null));
  const [date, setDate] = useState(packing?.date ?? todayIso());
  const [note, setNote] = useState(packing?.note ?? "");
  const [lines, setLines] = useState<Line[]>(() =>
    (packing?.lines ?? []).map((l) => {
      const jobs = new Set<number>();
      return {
        key: newKey(),
        itemId: l.itemId,
        qty: String(l.qty),
        takes: l.inputs.flatMap((i): Take[] => {
          if (!i.jobId) return [{ key: newKey(), jobId: null, bucketId: i.bucketId, qty: String(i.qty) }];
          if (jobs.has(i.jobId)) return [];
          jobs.add(i.jobId);
          return [{ key: newKey(), jobId: i.jobId, bucketId: null, qty: "" }];
        }),
      };
    })
  );
  // A row the Workspace opened the form on waits as the first input of the first line.
  const [pending] = useState<Take | null>(() =>
    packing || !opened ? null : initialJobId ? { key: newKey(), jobId: initialJobId, bucketId: null, qty: "" } : { key: newKey(), jobId: null, bucketId: opened.id, qty: String(opened.qty) }
  );
  const [aux, setAux] = useState<AuxRow[]>(() => packing?.aux.map((a) => ({ key: newKey(), bucket_id: a.bucketId, qty: String(a.qty), job_id: null })) ?? []);
  const [itemPick, setItemPick] = useState<number | null>(null);
  const [qtyPick, setQtyPick] = useState("");
  const [popup, setPopup] = useState<string | null>(null);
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
  const unitLabel = packing?.unitLabel ?? unit?.label ?? null;
  // A new form opened from the register stays in the Dokumen menu (P368).
  const fromMenu = mode === "new" && !initialJobId && !initialBucketId && !initialUnitId;
  const crumbUnit = fromMenu ? null : unitLabel;
  const backToUnit = crumbUnit ? workspaceHref(crumbUnit, "Packing") : PACKING_PATH;
  const posted = packing?.status === "Posted" ? packing : null;
  const jobNoOf = (id: number) => packing?.jobNos[id] ?? options.inputs.find((b) => b.jobId === id)?.jobNo ?? "";

  /** The buckets a take covers: a Job whole, or the loose No. Stok in part; once posted, what the line stored. */
  const takenOf = (lineIndex: number, t: Take) =>
    posted
      ? (posted.lines[lineIndex]?.inputs ?? [])
          .filter((i) => (t.jobId ? i.jobId === t.jobId : !i.jobId && i.bucketId === t.bucketId))
          .flatMap((i) => {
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
  const gramsOfLine = (i: number) => lines[i].takes.reduce((a, t) => a + takenOf(i, t).reduce((x, y) => x + y.grams, 0), 0);
  const isGram = (l: Line) => itemOf.get(l.itemId)?.uomLabel === GRAM_UOM;
  // An item held in gram is its gram: its quantity follows its inputs (PK6).
  const qtyOf = (l: Line, i: number) => (isGram(l) ? String(Math.round(gramsOfLine(i) * 10_000) / 10_000) : l.qty);
  const gramsIn = lines.reduce((a, _, i) => a + gramsOfLine(i), 0);
  const complete = lines.length > 0 && lines.every((l, i) => l.takes.length > 0 && (Number(qtyOf(l, i)) || 0) > 0);

  const payload = () => ({
    unit_id: unitId,
    packing_date: date,
    note,
    lines: lines.map((l, i) => ({ item_id: l.itemId, qty: qtyOf(l, i), inputs: l.takes.map((t) => ({ job_id: t.jobId, bucket_id: t.jobId ? null : t.bucketId, qty: t.jobId ? "" : t.qty })) })),
    aux: aux.map((a) => ({ bucket_id: a.bucket_id, qty: a.qty })),
  });

  /** Simpan keeps a Draft and returns; Posting saves and posts in one go (P286). */
  async function save(post: boolean) {
    setSaving(true);
    const result = await savePackingAction(packing?.id ?? null, payload());
    if (!result.ok) {
      setSaving(false);
      setAsking(false);
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? Object.values(result.errors)[0] ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    if (!post) {
      setSaving(false);
      toast("Packing disimpan", `${result.no} · Draft`, "ok");
      router.push(backToUnit);
      return;
    }
    const done = await transitionPackingAction(result.id, "post", "");
    setSaving(false);
    setAsking(false);
    if (!done.ok) {
      toast("Draft disimpan, belum terposting", Object.values(done.errors)[0] ?? "Periksa kembali isian.", "err");
      router.push(`${PACKING_PATH}/${result.id}/edit`);
      return;
    }
    setPostedNo(result.no);
  }

  // ------------------------------------------------------------ lines
  function addLine(e: FormEvent) {
    e.preventDefault();
    if (!itemPick) return;
    const line: Line = { key: newKey(), itemId: itemPick, qty: qtyPick, takes: !lines.length && pending ? [pending] : [] };
    setLines((ls) => [...ls, line]);
    setQtyPick("");
    touched();
    setPopup(line.key);
  }
  const updateLine = (key: string, f: (l: Line) => Line) => {
    setLines((ls) => ls.map((l) => (l.key === key ? f(l) : l)));
    touched();
  };

  // ------------------------------------------------------------ input bar of one line
  const queue = options.inputs.filter((b) => b.unitId === unitId && b.qty > 0);
  const cur = lines.findIndex((l) => l.key === popup);
  const usedJobs = new Set(lines.flatMap((l) => l.takes.flatMap((t) => (t.jobId ? [t.jobId] : []))));
  /** What other lines already take of a loose No. Stok: one may be shared out over lines. */
  const takenElsewhere = (bucketId: number) => lines.reduce((a, l, i) => (i === cur ? a : a + l.takes.reduce((x, t) => x + (t.bucketId === bucketId ? Number(t.qty) || 0 : 0), 0)), 0);
  const choices =
    cur < 0
      ? []
      : [
          ...[...new Map(queue.filter((b) => b.jobId && !usedJobs.has(b.jobId)).map((b) => [b.jobId!, b])).values()].map((b) => {
            const rows = queue.filter((x) => x.jobId === b.jobId);
            return { key: `j${b.jobId}`, jobNo: b.jobNo, lotNo: rows[0].lotNo, itemName: rows[0].itemName, count: rows.length, partaiId: b.partaiId, partaiNo: b.partaiNo, grams: rows.reduce((a, x) => a + (x.grams ?? 0), 0) };
          }),
          ...queue
            .filter((b) => !b.jobId && !lines[cur].takes.some((t) => t.bucketId === b.id) && takenElsewhere(b.id) < b.qty)
            .map((b) => ({ key: `b${b.id}`, jobNo: null, lotNo: b.lotNo, itemName: b.itemName, count: 1, partaiId: b.partaiId, partaiNo: b.partaiNo, grams: ((b.grams ?? 0) * (b.qty - takenElsewhere(b.id))) / b.qty })),
        ];
  function addTake(k: string, grams: number | null) {
    if (cur < 0) return;
    const b = k[0] === "j" ? undefined : bucketOf.get(Number(k.slice(1)));
    const left = b ? b.qty - takenElsewhere(b.id) : 0;
    const qty = b ? (grams != null && b.grams ? Math.min((grams / b.grams) * b.qty, left) : left) : 0;
    updateLine(lines[cur].key, (l) => ({ ...l, takes: [...l.takes, { key: newKey(), jobId: k[0] === "j" ? Number(k.slice(1)) : null, bucketId: b?.id ?? null, qty: b ? String(Math.round(qty * 10_000) / 10_000) : "" }] }));
  }

  const lineError = (i: number) =>
    errors[`lines.${i}.item_id`] ?? errors[`lines.${i}.qty`] ?? errors[`lines.${i}.inputs`] ?? Object.entries(errors).find(([k]) => k.startsWith(`lines.${i}.inputs.`))?.[1];

  const popupBody =
    cur >= 0 ? (
      <>
        {editing && unitId && (
          <InputBar choices={choices} partial={(c) => !c.jobNo} emptyText={`Tidak ada lagi yang menunggu di proses Packing ${unit?.label ?? ""}.`} onAdd={addTake} />
        )}
        {lines[cur].takes.length ? (
          <div className="tw">
            <table className="grid" style={{ minWidth: 700 }}>
              <thead>
                <tr>
                  <th style={{ width: 44 }}>No</th>
                  <th style={{ width: 180 }}>No. Job</th>
                  <th style={{ width: 160 }}>No. Stok</th>
                  <th>Partai</th>
                  <th className="num" style={{ width: 110 }}>
                    Gram
                  </th>
                  {editing && <th style={{ width: 40 }} />}
                </tr>
              </thead>
              <tbody>
                {lines[cur].takes.map((t, k) => {
                  const taken = takenOf(cur, t);
                  const b = taken[0]?.b ?? (t.bucketId ? bucketOf.get(t.bucketId) : undefined);
                  const err = errors[`lines.${cur}.inputs.${k}.job_id`] ?? errors[`lines.${cur}.inputs.${k}.bucket_id`] ?? errors[`lines.${cur}.inputs.${k}.qty`];
                  return (
                    <tr key={t.key} className={err ? "overrow" : undefined}>
                      <td className="no">{k + 1}</td>
                      <td>{t.jobId ? <span className="mono">{jobNoOf(t.jobId)}</span> : <span className="dash">Tanpa No. Job</span>}</td>
                      <td>
                        {taken.length === 1 || !t.jobId ? <span className="mono">{b?.lotNo}</span> : `${taken.length} No. Stok`}
                        {err && <span className="overtag">{err}</span>}
                      </td>
                      <td className="mono">{b?.partaiNo ?? <span className="dash">—</span>}</td>
                      <td className="num">
                        {editing && !t.jobId && b ? (
                          <MoneyInput
                            size="sm"
                            decimals={4}
                            value={t.qty}
                            over={(Number(t.qty) || 0) > b.qty - takenElsewhere(b.id)}
                            ariaLabel="Jumlah diambil"
                            onChange={(v) => updateLine(lines[cur].key, (l) => ({ ...l, takes: l.takes.map((x) => (x.key === t.key ? { ...x, qty: v } : x)) }))}
                          />
                        ) : (
                          qtyText(taken.reduce((a, x) => a + x.grams, 0))
                        )}
                      </td>
                      {editing && (
                        <td>
                          <button className="iact del" title="Keluarkan input" onClick={() => updateLine(lines[cur].key, (l) => ({ ...l, takes: l.takes.filter((x) => x.key !== t.key) }))}>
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
            <h4>Belum ada input</h4>
            {editing && <p>Pilih atau scan No. Job / No. Stok di baris input di atas, lalu Tambah.</p>}
          </div>
        )}
      </>
    ) : null;

  return (
    <>
      <ExecutionHeader
        noun="Packing"
        path={PACKING_PATH}
        icon="box"
        no={packing?.no ?? null}
        status={packing?.status ?? "Draft"}
        editing={editing}
        isEdit={mode === "edit"}
        dirty={dirty}
        saving={saving}
        onSave={() => save(false)}
        onPost={can.post ? () => setAsking(true) : undefined}
        postDisabled={!complete}
        backHref={backToUnit}
        unitLabel={crumbUnit}
        unitTab="Packing"
        actions={
          packing && (
            <ProdDocActions
              workflow={PACKING_WORKFLOW}
              id={packing.id}
              subject={packing.no}
              status={packing.status}
              can={can}
              run={(action, reason) => transitionPackingAction(packing.id, action, reason)}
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
                  <Field label="Tanggal" span={3} required={editing} error={errors.packing_date}>
                    {editing ? (
                      <DateInput
                        value={date}
                        invalid={Boolean(errors.packing_date)}
                        onChange={(v) => {
                          setDate(v);
                          touched();
                        }}
                      />
                    ) : (
                      ro(formatDate(date))
                    )}
                  </Field>
                  <Field label="Unit" span={5} required={editing} locked={mode === "edit" || (lines.some((l) => l.takes.length) && editing)} error={errors.unit_id}>
                    {editing && !lines.some((l) => l.takes.length) ? (
                      <Combobox
                        value={unitId}
                        options={refs(options.units)}
                        placeholder="Pilih Unit…"
                        emptyText="Belum ada unit dengan proses Packing."
                        onChange={(v) => {
                          setUnitId(v);
                          touched();
                        }}
                      />
                    ) : (
                      ro(idc(packing?.unitLabel ?? unit?.label ?? "", packing?.unitName ?? unit?.name ?? ""))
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
              {packing?.reason && (
                <p className="fnote">
                  <b>Dibatalkan:</b> {packing.reason}
                </p>
              )}
            </FormBody>
          </div>

          <FormTabs
            tabs={[
              {
                key: "packing",
                label: "Packing",
                icon: "box",
                count: lines.length,
                bad: tabHasError(errors, "_lines", "lines."),
                content: (
                  <div className="card">
                    <div className="card-h">
                      <span className="ci">
                        <Icon name="box" size={15} />
                      </span>
                      <div className="ct">
                        <h3>Packing</h3>
                        <p>Satu baris satu barang jadi. Klik barisnya untuk memilih input; partai boleh bercampur.</p>
                      </div>
                    </div>
                    <ErrorBox text={errors._lines} />
                    {editing && unitId && (
                      <form className="toolbar" onSubmit={addLine}>
                        <div style={{ width: 300 }}>
                          <Combobox value={itemPick} options={refs(options.items)} placeholder="Pilih barang jadi…" emptyText="Belum ada Barang dengan Kelola Stok." onChange={(v) => setItemPick(v)} />
                        </div>
                        {itemPick && itemOf.get(itemPick)?.uomLabel !== GRAM_UOM && (
                          <div style={{ width: 150 }}>
                            <MoneyInput decimals={4} value={qtyPick} placeholder="Qty" ariaLabel="Qty barang jadi" onChange={(v) => setQtyPick(v)} />
                          </div>
                        )}
                        <button type="submit" className="btn primary" disabled={!itemPick}>
                          <Icon name="plus" size={14} /> Tambah Barang Jadi
                        </button>
                        <span className="uw-hint">{itemPick && itemOf.get(itemPick)?.uomLabel === GRAM_UOM ? "Barang dalam gram: qty-nya mengikuti gram input." : "Qty dalam satuan dasar barang jadi."}</span>
                      </form>
                    )}
                    {lines.length ? (
                      <div className="tw">
                        <table className="grid" style={{ minWidth: 820 }}>
                          <thead>
                            <tr>
                              <th style={{ width: 44 }}>No</th>
                              <th>Barang Jadi</th>
                              <th className="num" style={{ width: 140 }}>
                                Qty
                              </th>
                              <th style={{ width: 150 }}>Input</th>
                              <th className="num" style={{ width: 110 }}>
                                Gram
                              </th>
                              <th style={{ width: 180 }}>No. Stok Baru</th>
                              {editing && <th style={{ width: 40 }} />}
                            </tr>
                          </thead>
                          <tbody>
                            {lines.map((l, i) => {
                              const item = itemOf.get(l.itemId);
                              const err = lineError(i);
                              return (
                                <tr key={l.key} className={err ? "overrow" : undefined} style={{ cursor: "pointer" }} onClick={() => setPopup(l.key)}>
                                  <td className="no">{i + 1}</td>
                                  <td>
                                    {item ? idc(item.label, item.name) : null}
                                    {item?.isBjl && <span className="bdg s-mute">BJL</span>}
                                    {err && <span className="overtag">{err}</span>}
                                  </td>
                                  <td className="num" onClick={(e) => editing && !isGram(l) && e.stopPropagation()}>
                                    {editing && !isGram(l) ? (
                                      <MoneyInput size="sm" decimals={4} value={l.qty} ariaLabel="Qty barang jadi" onChange={(v) => updateLine(l.key, (x) => ({ ...x, qty: v }))} />
                                    ) : (
                                      `${qtyText(Number(qtyOf(l, i)))} ${item?.uomLabel ?? ""}`
                                    )}
                                  </td>
                                  <td>{l.takes.length ? `${l.takes.length} input · ${[...new Set(l.takes.flatMap((t) => takenOf(i, t).map((x) => x.b.partaiNo ?? "—")))].join(", ")}` : <span className="dash">Pilih input…</span>}</td>
                                  <td className="num">{qtyText(gramsOfLine(i))}</td>
                                  <td className="mono">{packing?.lines[i]?.trackingNo ?? <span className="dash">saat Posting</span>}</td>
                                  {editing && (
                                    <td onClick={(e) => e.stopPropagation()}>
                                      <button
                                        className="iact del"
                                        title="Hapus barang jadi"
                                        onClick={() => {
                                          setLines((ls) => ls.filter((x) => x.key !== l.key));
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
                        <h4>{unitId ? "Belum ada barang jadi" : "Pilih Unit dulu…"}</h4>
                        {unitId && editing && <p>Pilih barang jadi dan qty-nya, Tambah, lalu pilih inputnya.</p>}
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
            ]}
            foot={
              lines.length > 0 && (
                <div className="card" style={{ marginTop: 14, padding: 14 }}>
                  <div className="impact">
                    <div className="ttl">Ringkasan Gram</div>
                    <div className="ir">
                      <span>Input · {lines.reduce((a, l) => a + l.takes.length, 0)} baris</span>
                      <b>{qtyText(gramsIn)} g</b>
                    </div>
                    <div className="ir tot">
                      <span>Barang jadi · {lines.length} No. Stok baru</span>
                      <b>{qtyText(gramsIn)} g</b>
                    </div>
                  </div>
                </div>
              )
            }
          />
        </div>
      </div>

      <Dialog
        open={cur >= 0}
        icon="box"
        title={cur >= 0 ? `Input · ${itemOf.get(lines[cur].itemId)?.name ?? ""}` : ""}
        subtitle={cur >= 0 ? `${lines[cur].takes.length} input · ${qtyText(gramsOfLine(cur))} g` : undefined}
        width={780}
        onClose={() => setPopup(null)}
        foot={
          <button className="btn primary" onClick={() => setPopup(null)}>
            <Icon name="check" size={14} /> Selesai
          </button>
        }
      >
        {popupBody ?? <span />}
      </Dialog>

      <ConfirmDialog
        open={asking}
        icon="check"
        tone="brand"
        title="Posting Packing?"
        subject={unitLabel ?? undefined}
        body={`${lines.length} barang jadi dari ${qtyText(gramsIn)} g input, masing-masing menjadi No. Stok baru di Stand By. Dokumen yang sudah diposting tidak dapat diubah.`}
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
        onAgain={() => router.push(crumbUnit ? `${PACKING_PATH}/new?unit=${encodeURIComponent(crumbUnit)}&n=${Date.now()}` : `${PACKING_PATH}/new?n=${Date.now()}`)}
      />
    </>
  );
}
