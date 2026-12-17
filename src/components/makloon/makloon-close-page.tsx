"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { Amount } from "@/components/ui/amount";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DocumentHeader } from "@/components/ui/document-header";
import { Field, FormRow } from "@/components/ui/form";
import { FormTabs } from "@/components/ui/form-tabs";
import { JournalPreview } from "@/components/ui/journal-preview";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { previewMakloonCloseAction, runMakloonCloseAction } from "@/app/actions/makloon-close";
import { formatDate, formatMoney, formatNumber, formatQty } from "@/lib/format";
import type { MakloonClosePage as Page } from "@/lib/erp/makloon-close";
import { closeFigures, wipEndErrors, type CloseFigures } from "@/lib/erp/makloon-close-shape";
import { PERIOD_STATE_TONE } from "./makloon-close-list";

const Dash = () => <span className="mut">—</span>;
/** A cost per unit reads two decimals, as the artifact's rp2. */
const per = (v: number, q: number) => (q ? <span className="mny">Rp {formatNumber(v / q, 2)}</span> : <Dash />);
function QV({ v, q, u }: { v: number; q: number; u: string }) {
  return (
    <>
      <Amount value={v} />
      <div className="rsub">{formatQty(q)} {u}</div>
    </>
  );
}

/**
 * Penutupan as a flow, ordered like a Laba Rugi: material → BOP → production
 * cost → finished goods → HPP. Per Kelompok HPP; the one input is WIP Akhir (M22).
 * Quantities add up only when every group shares a unit.
 */
function StoryTable({ f, edit, typed, setTyped, errors }: { f: CloseFigures; edit: boolean; typed: Record<number, string>; setTyped: (g: number, v: string) => void; errors: Record<number, string> }) {
  const rows = f.rows;
  const units = new Set(rows.map((r) => r.group.uom));
  const one = units.size === 1;
  const u = rows[0]?.group.uom ?? "";
  const cols = rows.length + 2;
  const tot = (k: "wipOpen" | "issued" | "avail" | "wipEnd" | "used" | "bop" | "cost" | "q" | "openV" | "openQ" | "avV" | "avQ" | "sold" | "hpp") => rows.reduce((s, r) => s + r[k], 0);
  const money = (k: "wipOpen" | "issued" | "avail" | "used" | "bop" | "cost" | "hpp") => [...rows.map((r) => <Amount key={r.group.id} value={r[k]} />), <Amount key="t" value={tot(k)} />];
  const qv = (v: "openV" | "cost" | "avV", q: "openQ" | "q" | "avQ") => [
    ...rows.map((r) => <QV key={r.group.id} v={r[v]} q={r[q]} u={r.group.uom} />),
    one ? <QV key="t" v={tot(v)} q={tot(q)} u={u} /> : <Amount key="t" value={tot(v)} />,
  ];
  const perRow = (v: "cost" | "hpp", q: "q" | "sold") => [...rows.map((r) => <Fragment key={r.group.id}>{per(r[v], r[q])}</Fragment>), one ? <Fragment key="t">{per(tot(v), tot(q))}</Fragment> : <Dash key="t" />];
  const line = (cls: string, d: string, name: string, cells: React.ReactNode[]) => (
    <tr className={cls}>
      <td className={`stn ${d}`}>
        <span className="stc">
          <span className="nm">{name}</span>
        </span>
      </td>
      {cells.map((x, i) => (
        <td key={i} className="num">
          {x}
        </td>
      ))}
    </tr>
  );
  const step = (title: string) => (
    <tr className="st-step">
      <td className="stn" colSpan={cols}>
        <span className="stc">
          <span className="nm">{title}</span>
        </span>
      </td>
    </tr>
  );
  const wipEndCell = (r: CloseFigures["rows"][number]) => {
    if (!edit || !r.q || !r.avail) return <Amount key={r.group.id} value={r.wipEnd} />;
    return (
      <div key={r.group.id}>
        <MoneyInput size="sm" value={typed[r.group.id] ?? ""} placeholder="Wajib diisi" over={Boolean(errors[r.group.id]) && r.typed} ariaLabel={`WIP Akhir ${r.group.label}`} onChange={(v) => setTyped(r.group.id, v)} />
      </div>
    );
  };
  const blank = rows.map((r) => <Fragment key={r.group.id} />);
  return (
    <div className="tw">
      <table className="grid stm" style={{ minWidth: 260 + 190 * (rows.length + 1), tableLayout: "fixed" }}>
        <colgroup>
          <col />
          {rows.map((r) => (
            <col key={r.group.id} style={{ width: 190 }} />
          ))}
          <col style={{ width: 190 }} />
        </colgroup>
        <thead>
          <tr>
            <th>Alur</th>
            {rows.map((r) => (
              <th key={r.group.id} className="num">
                <span className="idc">
                  <span className="lab">{r.group.label}</span>
                  <span className="nm">{r.group.name}</span>
                </span>
              </th>
            ))}
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {step("1 · Bahan")}
          {line("", "d1", "WIP awal", money("wipOpen"))}
          {line("", "d1", "Pemakaian bahan", money("issued"))}
          {line("st-cat", "d1", "Bahan tersedia", money("avail"))}
          {line("", "d1", "WIP akhir (sisa)", [...rows.map(wipEndCell), <Amount key="t" value={tot("wipEnd")} />])}
          {line("totrow st-res", "", "Bahan terpakai", money("used"))}
          {step("2 · BOP")}
          {f.costs.map((c) => (
            <Fragment key={c.costTypeId}>{line("", "d1", c.name, [...blank, <Amount key="t" value={c.amount} />])}</Fragment>
          ))}
          {line("st-cat", "d1", "Total BOP", [...blank, <Amount key="t" value={f.bop} />])}
          {line("totrow st-res", "", "BOP per kelompok", money("bop"))}
          {line("totrow st-res", "", "Modal produksi", money("cost"))}
          {line("st-par", "d1", "Biaya per satuan hasil", perRow("cost", "q"))}
          {step("3 · Barang jadi")}
          {line("", "d1", "Persediaan awal", qv("openV", "openQ"))}
          {line("", "d1", "Hasil produksi", qv("cost", "q"))}
          {line("totrow st-res", "", "Tersedia dijual", qv("avV", "avQ"))}
          {step("4 · Penjualan")}
          {line("", "d1", "Terjual", [
            ...rows.map((r) => (
              <span key={r.group.id} className="mny">
                {formatQty(r.sold)} {r.group.uom}
              </span>
            )),
            one ? (
              <span key="t" className="mny">
                {formatQty(tot("sold"))} {u}
              </span>
            ) : (
              <Dash key="t" />
            ),
          ])}
          {line("totrow st-res", "", "Nilai HPP", money("hpp"))}
          {line("totrow st-res", "", "HPP per satuan", perRow("hpp", "sold"))}
        </tbody>
      </table>
    </div>
  );
}

function DocTable<T extends { id: number; no: string; date: string }>({ list, base, cols }: { list: T[]; base: string; cols: [string, (d: T) => React.ReactNode, boolean, number][] }) {
  if (!list.length)
    return (
      <div className="card">
        <div className="empty sm">
          <div className="ic">
            <Icon name="file" size={20} />
          </div>
          <h4>Tidak ada dokumen</h4>
          <p>Belum ada dokumen yang diposting di fiscal period ini.</p>
        </div>
      </div>
    );
  return (
    <div className="card">
      <div className="tw">
        <table className="grid" style={{ minWidth: 640 }}>
          <thead>
            <tr>
              <th style={{ width: 170 }}>Nomor</th>
              <th style={{ width: 96 }}>Tanggal</th>
              {cols.map((c) => (
                <th key={c[0]} className={c[2] ? "num" : ""} style={{ width: c[3] }}>
                  {c[0]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((d) => (
              <tr key={d.id}>
                <td>
                  <Link className="mono" href={`${base}/${d.id}`}>
                    {d.no}
                  </Link>
                </td>
                <td>{formatDate(d.date)}</td>
                {cols.map((c) => (
                  <td key={c[0]} className={c[2] ? "num" : ""}>
                    {c[1](d)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One fiscal period's Penutupan HPP Makloon (the artifact's ClosePage). */
export function MakloonClosePageView({ page, canRun, history }: { page: Page; canRun: boolean; history?: React.ReactNode }) {
  const toast = useToast();
  const c = page.close;
  const [typed, setTypedAll] = useState<Record<number, string>>({});
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [postable, setPostable] = useState(false);
  const setTyped = (g: number, v: string) => setTypedAll((x) => ({ ...x, [g]: v }));
  const nums = useMemo(() => Object.fromEntries(Object.entries(typed).map(([g, v]) => [Number(g), v === "" ? null : Number(v)])), [typed]);
  const f = useMemo(() => closeFigures(page.inputs.groups, page.inputs.items, page.inputs.costs, c ? page.typed : nums), [page, c, nums]);
  const errors = c ? {} : wipEndErrors(f);
  const checks = page.checks;
  const ready = Boolean(checks && checks.every((x) => x.ok));
  const ended = page.period.end < new Date().toISOString().slice(0, 10);

  const run = async () => {
    if (!note.trim()) {
      setNoteError("Catatan Penutupan wajib diisi: dasar angka WIP Akhir.");
      setAsk(false);
      return;
    }
    setBusy(true);
    const r = await runMakloonCloseAction(page.period.id, typed, note);
    setBusy(false);
    setAsk(false);
    if (!r.ok) {
      if (r.errors.note) setNoteError(r.errors.note);
      toast("Tidak dapat ditutup", r.errors._form ?? r.errors.note, "err");
      return;
    }
    toast("HPP Makloon ditutup", page.period.name, "ok");
  };

  const docs = page.docs;
  return (
    <>
      <DocumentHeader
        module="Makloon"
        trail={[{ label: "Penutupan HPP Makloon", href: "/makloon/close" }]}
        icon="lock"
        title={page.period.name}
        current={page.period.name}
        tags={<span className={`bdg ${PERIOD_STATE_TONE[page.state]}`}>{page.state}</span>}
      >
        {!c && ended && canRun ? (
          <button
            className="btn primary"
            disabled={!ready || busy}
            onClick={() => {
              setNoteError("");
              if (Object.keys(errors).length) {
                toast("WIP Akhir belum lengkap", Object.values(errors)[0], "err");
                return;
              }
              if (!note.trim()) {
                setNoteError("Catatan Penutupan wajib diisi: dasar angka WIP Akhir.");
                return;
              }
              setAsk(true);
            }}
          >
            <Icon name="lock" size={15} /> Tutup HPP Makloon
          </button>
        ) : c ? (
          <span className="lockchip">
            <Icon name="lock" size={13} /> Sudah ditutup
          </span>
        ) : null}
      </DocumentHeader>

      {checks && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-h">
            <span className={`ci mi sm ${checks.some((x) => !x.ok) ? "t-warn" : "t-ok"}`}>
              <Icon name={checks.some((x) => !x.ok) ? "warn" : "check"} size={16} />
            </span>
            <span className="ct">Syarat penutupan — {page.period.name}</span>
            <span className="bdg s-mute">
              {checks.filter((x) => x.ok).length}/{checks.length} terpenuhi
            </span>
          </div>
          <div className="tw">
            <table className="grid">
              <thead>
                <tr>
                  <th style={{ width: 40 }} />
                  <th style={{ width: 320 }}>Syarat</th>
                  <th>Hasil pemeriksaan</th>
                </tr>
              </thead>
              <tbody>
                {checks.map((x) => (
                  <tr key={x.t}>
                    <td>
                      <span className={`mi sm ${x.ok ? "t-ok" : "t-bad"}`}>
                        <Icon name={x.ok ? "check" : "block"} size={14} />
                      </span>
                    </td>
                    <td className="pri">{x.t}</td>
                    <td className="mut">{x.d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-h">
          <span className="ci mi sm t-brand">
            <Icon name="calc" size={16} />
          </span>
          <div className="ct">
            <h3>Alur Penutupan</h3>
            <p>{c ? `Ditutup ${formatDate(c.closedAt)} · journal bertanggal ${formatDate(c.date)}` : "Isi WIP Akhir tiap kelompok."}</p>
          </div>
        </div>
        <StoryTable f={f} edit={!c && canRun} typed={typed} setTyped={setTyped} errors={errors} />
        <div className="card-b">
          <FormRow>
            <Field label="Catatan Penutupan" span={12} required={!c} help="dasar angka WIP Akhir, mis. hitung fisik" error={noteError}>
              {c ? (
                <div className="ro multi">{c.note}</div>
              ) : (
                <textarea
                  className={`ta${noteError ? " bad" : ""}`}
                  rows={2}
                  value={note}
                  disabled={!canRun}
                  placeholder="mis. Hitung fisik akhir bulan: sisa bahan di tangki mixing…"
                  onChange={(e) => {
                    setNote(e.target.value);
                    setNoteError("");
                  }}
                />
              )}
            </Field>
          </FormRow>
        </div>
      </div>

      {c?.journal && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-h">
            <span className="ci mi sm t-brand">
              <Icon name="book" size={16} />
            </span>
            <div className="ct">
              <h3>Journal Penutupan</h3>
              <p className="mono">{c.no}</p>
            </div>
            <Link className="hint mono" href={`/accounting/journal/${c.journal.id}`}>
              {c.journal.no}
            </Link>
          </div>
        </div>
      )}

      <FormTabs
        tabs={[
          {
            key: "i",
            label: "Pemakaian Bahan",
            icon: "send",
            count: docs.issues.length,
            content: <DocTable list={docs.issues} base="/makloon/issue" cols={[["Kelompok HPP", (d) => d.group, false, 160], ["Nilai", (d) => <Amount value={d.value} />, true, 150]]} />,
          },
          {
            key: "p",
            label: "Pengeluaran Biaya",
            icon: "coin",
            count: docs.pays.length,
            content: <DocTable list={docs.pays} base="/makloon/cost-payment" cols={[["Dibayar Kepada", (d) => d.payee || <Dash />, false, 220], ["Biaya", (d) => <Amount value={d.amount} />, true, 150]]} />,
          },
          {
            key: "r",
            label: "Penerimaan Barang Jadi",
            icon: "down",
            count: docs.receipts.length,
            content: <DocTable list={docs.receipts} base="/makloon/receipt" cols={[["Barang Jadi", (d) => d.items, false, 320], ["Qty", (d) => <span className="mny">{formatQty(d.qty)}</span>, true, 120]]} />,
          },
          {
            key: "s",
            label: "Delivery Note",
            icon: "send",
            count: docs.deliveries.length,
            content: (
              <DocTable
                list={docs.deliveries}
                base="/inventory/delivery-note"
                cols={[
                  ["Customer", (d) => d.partner, false, 240],
                  ["Barang Jadi", (d) => d.items, false, 280],
                  ["Qty", (d) => <span className="mny">{formatQty(d.qty)}</span>, true, 120],
                ]}
              />
            ),
          },
        ]}
      />
      {history}

      {ask && (
        <ConfirmDialog
          open
          wide
          icon="lock"
          tone="ok"
          title={`Tutup HPP Makloon ${page.period.name}?`}
          subject={page.period.name}
          body={`WIP akhir ${formatMoney(f.wipEnd)} terbawa ke bulan berikutnya; bahan terpakai ${formatMoney(f.used)} ditambah BOP ${formatMoney(f.bop)} menjadi modal produksi ${formatMoney(f.cost)}, yang masuk ke persediaan barang jadi, lalu ${formatQty(f.sold)} yang terjual menjadi HPP ${formatMoney(f.hpp)}. Setelah ini dokumen Makloon dan Delivery Note barang jadi makloon bertanggal ${page.period.name} tidak bisa diposting, dan penutupan tidak bisa dibatalkan.`}
          confirmLabel="Ya, Tutup"
          confirmTone="primary"
          busy={busy}
          confirmDisabled={!postable}
          onConfirm={run}
          onCancel={() => setAsk(false)}
        >
          <JournalPreview load={() => previewMakloonCloseAction(page.period.id, typed)} onReady={setPostable} />
        </ConfirmDialog>
      )}
    </>
  );
}
