"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Amount } from "@/components/ui/amount";
import { CancelButton } from "@/components/ui/cancel-button";
import { DateInput } from "@/components/ui/date-input";
import { DocumentHeader } from "@/components/ui/document-header";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { JournalReference } from "@/components/ui/journal-reference";
import { MoneyInput } from "@/components/ui/money-input";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { useToast } from "@/components/ui/toast";
import { StockRevaluationActions } from "@/components/inventory/stock-revaluation-actions";
import { StockRevaluationPicker } from "@/components/inventory/stock-revaluation-picker";
import { createStockRevaluationAction, updateStockRevaluationAction } from "@/app/actions/stock-revaluation";
import type { StockRevaluationHeaderInput, StockRevaluationItem, StockRevaluationView } from "@/lib/erp/stock-revaluation";
import {
  STOCK_REVALUATION_STATUS_BADGE,
  STOCK_REVALUATION_STATUS_TEXT,
  STOCK_REVALUATION_TRANSITIONS,
  availableStockRevaluationActions,
  type StockRevaluationAbilities,
} from "@/lib/erp/stock-revaluation-workflow";
import { formatDate, formatNumber, todayIso } from "@/lib/format";

/**
 * A Stock Revaluation in its three modes (P356, P358). *Pilih Barang* lists the
 * items whose pool holds stock; each line shows the pool's value when picked
 * (Nilai Lama) and takes the new one (Nilai Baru), the difference and the
 * average that follows beside it. No quantity is typed.
 */

type Line = { key: string; item_id: number; book_value: number; new_value: string; note: string };

let seq = 0;
const newKey = () => `r${Date.now().toString(36)}${seq++}`;
const qtyText = (n: number) => formatNumber(n, n % 1 ? 4 : 0);
const avgText = (v: number, q: number) => (q > 0 ? formatNumber(v / q, 2) : "—");

export function StockRevaluationForm({ mode, doc, items, can }: { mode: "new" | "edit" | "view"; doc: StockRevaluationView | null; items: StockRevaluationItem[]; can: StockRevaluationAbilities }) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const [header, setHeader] = useState<StockRevaluationHeaderInput>(() => doc?.header ?? { revaluation_date: todayIso(), note: "" });
  const [lines, setLines] = useState<Line[]>(() =>
    (doc?.lines ?? []).map((l) => ({ key: newKey(), item_id: Number(l.item_id), book_value: Number(l.book_value), new_value: String(l.new_value), note: l.note }))
  );
  const [picking, setPicking] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = doc?.status ?? "Draft";
  const posted = status === "Posted";

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const setLine = (key: string, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines", `lines.${key}.item_id`, `lines.${key}.new_value`);
  };
  const diffOf = (l: Line) => (l.new_value.trim() === "" ? null : Number(l.new_value) - l.book_value);

  /** The ticked items become the lines: one already on the page keeps its Nilai Baru, an unticked one leaves. */
  function applyPicked(ids: number[]) {
    setLines((ls) => {
      const kept = new Map(ls.map((l) => [l.item_id, l]));
      return ids.map((id) => {
        const old = kept.get(id);
        const value = itemById.get(id)?.value ?? 0;
        return old && old.book_value === value ? old : { key: newKey(), item_id: id, book_value: value, new_value: "", note: "" };
      });
    });
    touch("_lines");
    setErrors({});
    setPicking(false);
  }

  const next = firstStep(availableStockRevaluationActions("Draft", can), STOCK_REVALUATION_TRANSITIONS);

  async function onSave(step?: string) {
    setBusy(true);
    const payload = lines.map((l) => ({ item_id: l.item_id, book_value: l.book_value, new_value: l.new_value, note: l.note }));
    const result = mode === "edit" ? await updateStockRevaluationAction(doc!.id, header, payload) : await createStockRevaluationAction(header, payload);
    setBusy(false);
    if (!result.ok) {
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.errors)) {
        const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        mapped[m ? `lines.${lines[Number(m[1])]?.key}.${m[2]}` : k] = v;
      }
      setErrors(mapped);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Stock Revaluation disimpan", `${result.no} · Draft`, "ok");
    router.push(withStep(`/inventory/stock-revaluation/${result.id}`, step));
  }

  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const net = lines.reduce((s, l) => s + (diffOf(l) ?? 0), 0);
  const errOf = (l: Line) => [errors[`lines.${l.key}.item_id`], errors[`lines.${l.key}.new_value`]].find(Boolean);

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Penyesuaian">
          <FormRow>
            <Field label="Tanggal" span={3} required={editing} help={editing ? "hari nilai berubah" : undefined} error={errors.revaluation_date}>
              {editing ? (
                <DateInput
                  value={header.revaluation_date}
                  invalid={Boolean(errors.revaluation_date)}
                  onChange={(v) => {
                    setHeader((h) => ({ ...h, revaluation_date: v }));
                    touch("revaluation_date");
                  }}
                />
              ) : (
                ro(formatDate(header.revaluation_date))
              )}
            </Field>
            <Field label="Alasan" span={12} required={editing} error={errors.note}>
              {editing ? (
                <textarea
                  className={`ta${errors.note ? " bad" : ""}`}
                  rows={2}
                  value={header.note}
                  placeholder="Mengapa nilai persediaan disesuaikan…"
                  onChange={(e) => {
                    setHeader((h) => ({ ...h, note: e.target.value }));
                    touch("note");
                  }}
                />
              ) : (
                <div className="ro multi">{header.note}</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        <JournalReference id={doc?.journalId} no={doc?.journalNo} />
        {doc?.reason && (
          <p className="fnote">
            <b>{STOCK_REVALUATION_STATUS_TEXT[status]}:</b> {doc.reason}
          </p>
        )}
        {editing && <p className="fnote">Kuantitas tidak berubah; hanya nilai, sehingga rata-rata ikut berubah. Selisih kuantitas dicatat di Stock Adjustment.</p>}
      </FormBody>
    </div>
  );

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="scale" size={15} />
        </span>
        <div className="ct">
          <h3>Barang</h3>
          <p>{posted ? "Nilai sebelum dan sesudah diposting." : "Nilai Lama dibaca saat barang dipilih."}</p>
        </div>
        {editing && (
          <button className="btn sm" disabled={busy} onClick={() => setPicking(true)}>
            <Icon name="layers" size={14} /> Pilih Barang
          </button>
        )}
      </div>
      {errors._lines && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>{errors._lines}</b>
          </div>
        </div>
      )}
      {lines.length ? (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 1040 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                {!posted && (
                  <th className="num" style={{ width: 120 }}>
                    Qty Stok
                  </th>
                )}
                <th className="num" style={{ width: 150 }}>
                  Nilai Lama
                </th>
                <th className="num" style={{ width: 160 }}>
                  Nilai Baru
                </th>
                <th className="num" style={{ width: 140 }}>
                  Selisih
                </th>
                {!posted && (
                  <th className="num" style={{ width: 130 }}>
                    Rata-rata Baru
                  </th>
                )}
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const item = itemById.get(l.item_id);
                const diff = diffOf(l);
                const err = errOf(l);
                return (
                  <tr key={l.key} className={err ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      <span className="idc">
                        <span className="lab">{item?.label}</span>
                        <span className="nm">{item?.name}</span>
                      </span>
                      {err && <span className="overtag">{err}</span>}
                    </td>
                    {!posted && <td className="num">{item ? `${qtyText(item.qty)} ${item.uomLabel}` : <span className="dash">—</span>}</td>}
                    <td className="num">
                      <span className="dstack">
                        <Amount value={l.book_value} />
                        {!posted && item && <span className="d2">rata-rata {avgText(l.book_value, item.qty)}</span>}
                      </span>
                    </td>
                    <td className="num">
                      {editing ? <MoneyInput size="sm" value={l.new_value} ariaLabel={`Nilai Baru ${item?.label ?? i + 1}`} onChange={(v) => setLine(l.key, { new_value: v })} /> : <Amount value={Number(l.new_value)} />}
                    </td>
                    <td className="num">{diff === null ? <span className="dash">—</span> : <Amount value={diff} ledger />}</td>
                    {!posted && <td className="num">{item && diff !== null ? avgText(l.book_value + diff, item.qty) : <span className="dash">—</span>}</td>}
                    {editing && (
                      <td>
                        <button
                          className="iact del"
                          title="Keluarkan baris"
                          onClick={() => {
                            setLines((ls) => ls.filter((x) => x.key !== l.key));
                            touch("_lines");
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
            <tfoot>
              <tr>
                <td colSpan={posted ? 4 : 5} className="num">
                  Total selisih
                </td>
                <td className="num">
                  <Amount value={net} ledger />
                </td>
                {!posted && <td />}
                {editing && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <div className="empty sm">
          <h4>Belum ada barang dipilih</h4>
          <p>Pilih Barang menampilkan barang yang masih ada stoknya.</p>
        </div>
      )}
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Persediaan"
        trail={[{ label: "Stock Revaluation", href: "/inventory/stock-revaluation" }]}
        icon="scale"
        number={doc?.no}
        placeholder="Stock Revaluation Baru"
        status={status}
        statusLabel={{ text: STOCK_REVALUATION_STATUS_TEXT[status], tone: STOCK_REVALUATION_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={doc ? `/inventory/stock-revaluation/${doc.id}` : "/inventory/stock-revaluation"} dirty={dirty} disabled={busy} />
            <SaveButtons saving={busy} onSave={onSave} next={next} />
          </>
        ) : (
          <StockRevaluationActions id={doc!.id} subject={doc!.no} status={status} can={can} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs tabs={[{ key: "lines", label: "Barang", icon: "scale", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard }]} />
        </div>
      </div>
      {picking && <StockRevaluationPicker items={items} current={new Set(lines.map((l) => l.item_id))} onApply={applyPicked} onClose={() => setPicking(false)} />}
    </>
  );
}
