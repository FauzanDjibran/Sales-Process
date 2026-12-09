"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { ErrorBox, idc, PostedDialog, qtyText, refs, ro, WorkspaceCrumb, workspaceHref } from "@/components/production/execution-parts";
import { InputBar } from "@/components/production/input-bar";
import { startWorkAction } from "@/app/actions/production-work";
import type { WorkOptions } from "@/lib/erp/production-work";
import type { BucketView } from "@/lib/erp/production-ledger";
import { WORK_TYPE_TEXT, type WorkType } from "@/lib/erp/production-work-shape";
import { todayIso } from "@/lib/format";

/**
 * Mulai Cabut (P282, T13, P371): Jobs already moved into the Cabut process by Mulai Proses,
 * taken whole. **Single**: a karyawan per Job, each finished on its own. **Team**: several
 * karyawan work all the Jobs, finished together. Mulai makes the document; Selesai is on the
 * Workspace. No prices (P275).
 */

type Row = {
  key: string;
  jobNo: string | null;
  partaiId: number | null;
  partaiNo: string | null;
  buckets: BucketView[];
};
const keyOf = (b: BucketView) => (b.jobId ? `j${b.jobId}` : `b${b.id}`);
function rowsOf(buckets: BucketView[]): Row[] {
  const out = new Map<string, Row>();
  for (const b of buckets) {
    const r = out.get(keyOf(b)) ?? {
      key: keyOf(b),
      jobNo: b.jobNo,
      partaiId: b.partaiId,
      partaiNo: b.partaiNo,
      buckets: [],
    };
    r.buckets.push(b);
    out.set(r.key, r);
  }
  return [...out.values()];
}
const qtyOf = (r: Row) => r.buckets.reduce((a, b) => a + b.qty, 0);

export function WorkForm({
  options,
  units,
  fromMenu = false,
  initialBucketIds,
  initialType = "Single",
}: {
  /** Null until the Unit is chosen (opened from the register). */
  options: WorkOptions | null;
  units: { id: number; label: string; name: string }[];
  fromMenu?: boolean;
  initialBucketIds: number[];
  initialType?: WorkType;
}) {
  const router = useRouter();
  const toast = useToast();
  const unit = options?.unit ?? null;
  const buckets = options?.buckets ?? [];
  const byId = new Map(buckets.map((b) => [b.id, b]));
  const [type, setType] = useState<WorkType>(initialType);
  const [keys, setKeys] = useState<string[]>(() => [...new Set(initialBucketIds.flatMap((id) => byId.get(id) ?? []).map(keyOf))]);
  const [worker, setWorker] = useState<Record<string, string>>({});
  const [team, setTeam] = useState<number[]>([]);
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The karyawan the next Job added gets on a Single; it stays chosen (the artifact's bar). */
  const [nextWorker, setNextWorker] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [partaiPick, setPartaiPick] = useState<number | null>(null);
  const [startedNo, setStartedNo] = useState<string | null>(null);

  const single = type === "Single";
  const all = rowsOf(buckets);
  const rows = keys.flatMap((k) => all.find((w) => w.key === k) ?? []);
  // The rows decide the partai; before any row the header's pick narrows the input bar.
  const partai = rows.length ? (rows[0].partaiId ?? null) : partaiPick;
  const addable = all.filter((w) => !keys.includes(w.key) && ((!rows.length && !partaiPick) || w.partaiId === partai));
  const partaiChoices = [
    ...new Map(
      all
        .filter((w) => w.partaiId)
        .map((w) => [
          w.partaiId!,
          {
            id: w.partaiId!,
            label: w.partaiNo ?? "",
            name: `${all.filter((x) => x.partaiId === w.partaiId).length} Job`,
            active: true,
          },
        ]),
    ).values(),
  ];
  const back = fromMenu || !unit ? "/production/work" : workspaceHref(unit.label, "Work");
  const employees = (options?.employees ?? []).map((e) => ({
    value: String(e.id),
    label: `${e.label} · ${e.name}`,
  }));
  const missing = single ? rows.some((r) => !worker[r.key]) : !team.length;

  async function submit() {
    setBusy(true);
    const result = await startWorkAction({
      unit_id: unit!.id,
      cleaning_date: date,
      note,
      cleaning_type: type,
      employee_ids: single ? [] : team,
      lines: rows.flatMap((r) =>
        r.buckets.map((b) => ({
          bucket_id: b.id,
          employee_id: single ? Number(worker[r.key]) || null : null,
        })),
      ),
    });
    setBusy(false);
    setAsking(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa dimulai", result.errors._form ?? result.errors._lines ?? Object.values(result.errors)[0] ?? "Periksa kembali isian.", "err");
      return;
    }
    setStartedNo(result.no);
  }

  return (
    <>
      <div className="ph">
        <WorkspaceCrumb path="/production/work" noun="Cabut" no={null} unitLabel={fromMenu ? null : unit?.label} unitTab="Work" />
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="clock" size={16} />
            </span>
            {unit ? `Mulai Cabut di ${unit.label}` : "Cabut Baru"}
          </h1>
          <div className="ph-act">
            <CancelButton href={back} dirty={rows.length > 0} />
            <button className="btn primary" disabled={busy || !rows.length || missing} onClick={() => setAsking(true)}>
              <Icon name="check" size={15} /> Mulai
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <FormBody>
          <FormSection title="Pengerjaan">
            <FormRow>
              <Field label="Tanggal" span={3} required error={errors.cleaning_date}>
                <DateInput value={date} invalid={Boolean(errors.cleaning_date)} onChange={setDate} />
              </Field>
              <Field label="Unit" span={3} required locked={!fromMenu || rows.length > 0}>
                {fromMenu && !rows.length ? (
                  <Combobox
                    value={unit?.id ?? null}
                    options={refs(units)}
                    placeholder="Pilih Unit…"
                    emptyText="Belum ada Unit dengan proses Cabut yang ditugaskan."
                    onChange={(v) => {
                      const u = units.find((x) => x.id === v);
                      if (u) router.push(`/production/work/new?unit=${encodeURIComponent(u.label)}&menu=1`);
                    }}
                  />
                ) : (
                  ro(
                    <>
                      <span className="lab">{unit?.label}</span> {unit?.name}
                    </>,
                  )
                )}
              </Field>
              <Field label="Partai" span={3} locked={rows.length > 0} help={!rows.length && partaiChoices.length ? "opsional, menyaring Job" : undefined}>
                {!rows.length && partaiChoices.length ? (
                  <Combobox value={partaiPick} options={partaiChoices} placeholder="Semua partai…" onChange={(v) => setPartaiPick(v)} />
                ) : rows[0]?.partaiNo ? (
                  ro(<span className="mono">{rows[0].partaiNo}</span>)
                ) : (
                  <div className="ro nil">{rows.length ? "sebelum partai" : unit ? "tidak ada partai" : "Pilih Unit dulu…"}</div>
                )}
              </Field>
              <Field label="Tipe" span={3} help={single ? "satu karyawan per Job, selesai sendiri-sendiri" : "satu tim mengerjakan semua Job, selesai bersama"}>
                <span className="dtog" role="group" aria-label="Tipe Cabut">
                  {(["Single", "Team"] as WorkType[]).map((t) => (
                    <button key={t} type="button" className={type === t ? "on" : undefined} onClick={() => setType(t)}>
                      {WORK_TYPE_TEXT[t]}
                    </button>
                  ))}
                </span>
              </Field>
              <Field label="Catatan" span={12}>
                <textarea className="ta" rows={2} value={note} placeholder="Keterangan tambahan…" onChange={(e) => setNote(e.target.value)} />
              </Field>
            </FormRow>
          </FormSection>
        </FormBody>
      </div>

      <FormTabs
        tabs={[
          {
            key: "jobs",
            label: "Job",
            icon: "layers",
            count: rows.length,
            bad: tabHasError(errors, "_lines", "lines."),
            content: (
              <div className="card">
                <div className="card-h">
                  <span className="ci">
                    <Icon name="layers" size={15} />
                  </span>
                  <div className="ct">
                    <h3>Job Dikerjakan</h3>
                    <p>
                      Job yang sudah masuk proses Cabut lewat Mulai Proses, diambil utuh.
                      {single ? " Satu Job dikerjakan satu karyawan." : " Dikerjakan tim di tab Karyawan."} Biaya Unit dibebankan saat Selesai.
                    </p>
                  </div>
                </div>
                {unit && (
                  <InputBar
                    choices={addable.map((w) => ({
                      key: w.key,
                      jobNo: w.jobNo,
                      lotNo: w.buckets[0].lotNo,
                      itemName: w.buckets[0].itemName,
                      count: w.buckets.length,
                      partaiId: w.partaiId,
                      partaiNo: w.partaiNo,
                      qty: qtyOf(w),
                      uomLabel: w.buckets[0].uomLabel,
                    }))}
                    emptyText={`Tidak ada Job menunggu di proses Cabut ${unit?.label ?? ""}${rows.length ? " untuk partai ini" : ""}. Mulai Proses dulu dari Persiapan.`}
                    extra={
                      single && (
                        <div style={{ width: 220 }}>
                          <Select value={nextWorker} options={employees} placeholder="Karyawan…" onChange={setNextWorker} />
                        </div>
                      )
                    }
                    onAdd={(k) => {
                      if (single && !nextWorker) return toast("Pilih karyawan", "Satu Job dikerjakan satu karyawan.", "err");
                      setKeys((x) => [...x, k]);
                      if (single) setWorker((w) => ({ ...w, [k]: nextWorker }));
                    }}
                  />
                )}
                <ErrorBox text={errors._lines} />
                {rows.length ? (
                  <div className="tw">
                    <table className="grid ltab" style={{ minWidth: single ? 720 : 480 }}>
                      <thead>
                        <tr>
                          <th>No. Job / No. Stok</th>
                          <th className="num" style={{ width: 110 }}>
                            Qty
                          </th>
                          {single && <th style={{ width: 260 }}>Karyawan</th>}
                          <th style={{ width: 40 }} />
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, i) => (
                          <tr key={r.key}>
                            <td>
                              {r.jobNo ? <div className="mono">{r.jobNo}</div> : null}
                              {r.buckets.map((b) => (
                                <div key={b.id}>
                                  {idc(b.lotNo, b.itemName)}
                                  {b.isBjl && <span className="bdg s-mute">BJL</span>}
                                </div>
                              ))}
                            </td>
                            <td className="num">{qtyText(qtyOf(r))}</td>
                            {single && (
                              <td>
                                <Select
                                  value={worker[r.key] ?? ""}
                                  options={employees}
                                  placeholder="Pilih karyawan…"
                                  invalid={Object.keys(errors).some((k) => k.endsWith(".employee_id")) && !worker[r.key]}
                                  onChange={(v) => setWorker((w) => ({ ...w, [r.key]: v }))}
                                />
                                {i > 0 && worker[rows[0].key] && !worker[r.key] && (
                                  <button
                                    type="button"
                                    className="btn sm ghost"
                                    onClick={() =>
                                      setWorker((w) => ({
                                        ...w,
                                        [r.key]: w[rows[0].key],
                                      }))
                                    }
                                  >
                                    Samakan dengan baris pertama
                                  </button>
                                )}
                              </td>
                            )}
                            <td>
                              <button className="iact del" title="Keluarkan baris" onClick={() => setKeys((k) => k.filter((x) => x !== r.key))}>
                                <Icon name="trash" size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty">
                    <h4>{unit ? "Belum ada baris" : "Pilih Unit dulu…"}</h4>
                    {unit && <p>Pilih atau scan No. Job di baris input di atas, lalu Tambah.</p>}
                  </div>
                )}
              </div>
            ),
          },
          !single && {
            key: "team",
            label: "Karyawan",
            icon: "users",
            count: team.length,
            bad: tabHasError(errors, "employee_ids"),
            content: (
              <div className="card">
                <div className="card-h">
                  <span className="ci">
                    <Icon name="users" size={15} />
                  </span>
                  <div className="ct">
                    <h3>Karyawan Tim</h3>
                    <p>Semua karyawan ini mengerjakan semua Job dokumen ini. Job tim selesai bersama, terpisah dari Cabut lain.</p>
                  </div>
                </div>
                <ErrorBox text={errors.employee_ids} />
                <div
                  style={{
                    padding: 14,
                    display: "flex",
                    gap: 6,
                    flexWrap: "wrap",
                  }}
                >
                  {(options?.employees ?? []).map((e) => {
                    const on = team.includes(e.id);
                    return (
                      <button key={e.id} type="button" className={`btn sm${on ? " primary" : ""}`} aria-pressed={on} onClick={() => setTeam((t) => (on ? t.filter((x) => x !== e.id) : [...t, e.id]))}>
                        {e.name}
                      </button>
                    );
                  })}
                  {!options?.employees.length && <span className="uw-hint">Belum ada Karyawan aktif.</span>}
                </div>
              </div>
            ),
          },
        ]}
      />

      <ConfirmDialog
        open={asking}
        icon="clock"
        tone="brand"
        title={`Mulai ${rows.length} Job?`}
        subject={unit?.label}
        body={
          single
            ? "Jam mulai tiap Job dicatat dengan karyawannya. Tiap Job diselesaikan sendiri; biaya Unit dibebankan saat Selesai."
            : `Jam mulai dicatat untuk tim ${team.length} karyawan. Semua Job ini diselesaikan bersama; biaya Unit dibebankan saat Selesai.`
        }
        confirmLabel="Ya, Mulai"
        busy={busy}
        onConfirm={submit}
        onCancel={() => setAsking(false)}
      />
      <PostedDialog
        no={startedNo}
        title="Cabut dimulai"
        text={`${startedNo} · ${rows.length} Job Sedang Dikerjakan. Mulai Cabut berikutnya?`}
        done="Selesai"
        again="Buat Lagi"
        onDone={() => router.push(back)}
        onAgain={() => router.push(`/production/work/new?unit=${encodeURIComponent(unit?.label ?? "")}${fromMenu ? "&menu=1" : ""}&n=${Date.now()}`)}
      />
    </>
  );
}
