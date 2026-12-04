"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { ErrorBox, idc, qtyText, ro, WorkspaceCrumb, workspaceHref } from "@/components/production/execution-parts";
import { InputBar } from "@/components/production/input-bar";
import { startWorkAction } from "@/app/actions/production-work";
import type { WorkOptions } from "@/lib/erp/production-work";
import type { BucketView } from "@/lib/erp/production-ledger";
import { todayIso } from "@/lib/format";

/**
 * Mulai Pengerjaan (P282, T13): the Jobs picked from the Persiapan of the Pengerjaan step,
 * each with one karyawan. Mulai makes the document and moves them into Sedang
 * Dikerjakan; Selesai is on the Workspace. No prices (P275).
 */

type Row = { key: string; jobNo: string | null; partaiId: number | null; partaiNo: string | null; buckets: BucketView[] };
const keyOf = (b: BucketView) => (b.jobId ? `j${b.jobId}` : `b${b.id}`);
function rowsOf(buckets: BucketView[]): Row[] {
  const out = new Map<string, Row>();
  for (const b of buckets) {
    const r = out.get(keyOf(b)) ?? { key: keyOf(b), jobNo: b.jobNo, partaiId: b.partaiId, partaiNo: b.partaiNo, buckets: [] };
    r.buckets.push(b);
    out.set(r.key, r);
  }
  return [...out.values()];
}
const gramOf = (r: Row) => r.buckets.reduce((a, b) => a + (b.grams ?? 0), 0);

export function WorkForm({ options, initialBucketIds }: { options: WorkOptions; initialBucketIds: number[] }) {
  const router = useRouter();
  const toast = useToast();
  const byId = new Map(options.buckets.map((b) => [b.id, b]));
  const [keys, setKeys] = useState<string[]>(() => [...new Set(initialBucketIds.flatMap((id) => byId.get(id) ?? []).map(keyOf))]);
  const [worker, setWorker] = useState<Record<string, string>>({});
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The karyawan the next Job added gets; it stays chosen (the artifact's bar). */
  const [nextWorker, setNextWorker] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const all = rowsOf(options.buckets);
  const rows = keys.flatMap((k) => all.find((w) => w.key === k) ?? []);
  const partai = rows[0]?.partaiId ?? null;
  const addable = all.filter((w) => !keys.includes(w.key) && (!rows.length || w.partaiId === partai));
  const back = workspaceHref(options.unit.label, "Work");
  const employees = options.employees.map((e) => ({ value: String(e.id), label: `${e.label} · ${e.name}` }));
  const missing = rows.some((r) => !worker[r.key]);

  async function submit() {
    setBusy(true);
    const result = await startWorkAction({
      unit_id: options.unit.id,
      work_date: date,
      note,
      lines: rows.flatMap((r) => r.buckets.map((b) => ({ bucket_id: b.id, employee_id: Number(worker[r.key]) || null }))),
    });
    setBusy(false);
    setAsking(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa dimulai", result.errors._form ?? result.errors._lines ?? Object.values(result.errors)[0] ?? "Periksa kembali isian.", "err");
      return;
    }
    toast("Pengerjaan dimulai", `${result.no} · ${rows.length} Job Sedang Dikerjakan`, "ok");
    router.push(back);
  }

  return (
    <>
      <div className="ph">
        <WorkspaceCrumb path="/production/work" noun="Pengerjaan" no={null} unitLabel={options.unit.label} unitTab="Work" />
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="clock" size={16} />
            </span>
            Mulai Pengerjaan di {options.unit.label}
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
          <FormSection>
            <FormRow>
              <Field label="Unit" span={4}>
                {ro(
                  <>
                    <span className="lab">{options.unit.label}</span> {options.unit.name}
                  </>
                )}
              </Field>
              <Field label="Tanggal" span={4} required error={errors.work_date}>
                <DateInput value={date} invalid={Boolean(errors.work_date)} onChange={setDate} />
              </Field>
              <Field label="Partai" span={4}>
                {rows[0]?.partaiNo ? ro(<span className="mono">{rows[0].partaiNo}</span>) : <div className="ro nil">{rows.length ? "sebelum partai" : "pilih Job dulu"}</div>}
              </Field>
              <Field label="Catatan" span={12}>
                <textarea className="ta" rows={2} value={note} placeholder="Keterangan tambahan…" onChange={(e) => setNote(e.target.value)} />
              </Field>
            </FormRow>
          </FormSection>
        </FormBody>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-h">
          <span className="ci">
            <Icon name="users" size={15} />
          </span>
          <div className="ct">
            <h3>Job Dikerjakan</h3>
            <p>Satu Job dikerjakan satu karyawan dan diambil utuh. Biaya Unit dibebankan saat Selesai, karena Pengerjaan selalu proses pertama Unit.</p>
          </div>
        </div>
        <InputBar
          choices={addable.map((w) => ({ key: w.key, jobNo: w.jobNo, lotNo: w.buckets[0].lotNo, itemName: w.buckets[0].itemName, count: w.buckets.length, partaiId: w.partaiId, partaiNo: w.partaiNo, grams: gramOf(w) }))}
          emptyText={`Tidak ada lagi di Persiapan Pengerjaan ${options.unit.label}${rows.length ? " untuk partai ini" : ""}.`}
          extra={
            <div style={{ width: 220 }}>
              <Select value={nextWorker} options={employees} placeholder="Karyawan…" onChange={setNextWorker} />
            </div>
          }
          onAdd={(k) => {
            if (!nextWorker) return toast("Pilih karyawan", "Satu Job dikerjakan satu karyawan.", "err");
            setKeys((x) => [...x, k]);
            setWorker((w) => ({ ...w, [k]: nextWorker }));
          }}
        />
        <ErrorBox text={errors._lines} />
        {rows.length ? (
          <div className="tw">
            <table className="grid ltab" style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th>No. Job / No. Stok</th>
                  <th className="num" style={{ width: 110 }}>Gram</th>
                  <th style={{ width: 260 }}>Karyawan</th>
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
                    <td className="num">{qtyText(gramOf(r))}</td>
                    <td>
                      <Select
                        value={worker[r.key] ?? ""}
                        options={employees}
                        placeholder="Pilih karyawan…"
                        invalid={Object.keys(errors).some((k) => k.endsWith(".employee_id")) && !worker[r.key]}
                        onChange={(v) => setWorker((w) => ({ ...w, [r.key]: v }))}
                      />
                      {i > 0 && worker[rows[0].key] && !worker[r.key] && (
                        <button type="button" className="btn sm ghost" onClick={() => setWorker((w) => ({ ...w, [r.key]: w[rows[0].key] }))}>
                          Samakan dengan baris pertama
                        </button>
                      )}
                    </td>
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
            <h4>Belum ada baris</h4>
            <p>Pilih atau scan No. Job di baris input di atas, lalu Tambah.</p>
          </div>
        )}
      </div>


      <ConfirmDialog
        open={asking}
        icon="clock"
        tone="brand"
        title={`Mulai ${rows.length} Job?`}
        subject={options.unit.label}
        body="Job masuk proses Pengerjaan dan jam mulainya dicatat. Biaya Unit dibebankan saat Selesai. Setelah dimulai, Job hanya kembali ke Persiapan lewat QC Balik."
        confirmLabel="Ya, Mulai"
        busy={busy}
        onConfirm={submit}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
