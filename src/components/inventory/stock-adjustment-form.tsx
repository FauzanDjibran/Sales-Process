"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Amount } from "@/components/ui/amount";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { DocumentHeader } from "@/components/ui/document-header";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { JournalReference } from "@/components/ui/journal-reference";
import { MoneyInput } from "@/components/ui/money-input";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { useToast } from "@/components/ui/toast";
import { StockAdjustmentActions } from "@/components/inventory/stock-adjustment-actions";
import { StockAdjustmentPicker, placeKey } from "@/components/inventory/stock-adjustment-picker";
import { createStockAdjustmentAction, loadStockChoicesAction, updateStockAdjustmentAction } from "@/app/actions/stock-adjustment";
import type { StockAdjustmentHeaderInput, StockAdjustmentOptions, StockAdjustmentView, StockChoices } from "@/lib/erp/stock-adjustment";
import {
  STOCK_ADJUSTMENT_STATUS_BADGE,
  STOCK_ADJUSTMENT_STATUS_TEXT,
  STOCK_ADJUSTMENT_TRANSITIONS,
  availableStockAdjustmentActions,
  type StockAdjustmentAbilities,
} from "@/lib/erp/stock-adjustment-workflow";
import { formatDate, formatNumber, todayIso } from "@/lib/format";

/**
 * A Stock Adjustment in its three modes (P318, P357). The user picks the
 * warehouse, then the stock to correct from what it holds (qty > 0) in *Pilih
 * Stok*; each line shows its old quantity and takes the new one. No value is
 * typed: the difference is valued at the moving average when it posts.
 */

type Line = { key: string; item_id: number; tracking_no: string; location_id: number | null; stock_status_id: number; placeLabel: string | null; book_qty: number; counted_qty: string; note: string };
type Choice = StockChoices["rows"][number];

let seq = 0;
const newKey = () => `a${Date.now().toString(36)}${seq++}`;
const qtyText = (n: number) => formatNumber(n, n % 1 ? 4 : 0);
const num = (v: string) => Number(v.replace(",", "."));

export function StockAdjustmentForm({ mode, doc, options, can }: { mode: "new" | "edit" | "view"; doc: StockAdjustmentView | null; options: StockAdjustmentOptions; can: StockAdjustmentAbilities }) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const itemById = useMemo(() => new Map(options.items.map((i) => [i.id, i])), [options.items]);
  const statusName = (id: number) => options.statuses.find((s) => s.id === id)?.name ?? "";
  const [header, setHeader] = useState<StockAdjustmentHeaderInput>(() => doc?.header ?? { adjustment_date: todayIso(), warehouse_id: options.warehouses.length === 1 ? options.warehouses[0].id : null, note: "" });
  const [lines, setLines] = useState<Line[]>(() =>
    (doc?.lines ?? []).map((l) => ({ key: newKey(), item_id: Number(l.item_id), tracking_no: l.tracking_no, location_id: l.location_id, stock_status_id: Number(l.stock_status_id), placeLabel: l.locationLabel, book_qty: Number(l.book_qty), counted_qty: String(l.counted_qty), note: l.note }))
  );
  const [picker, setPicker] = useState<{ choices: StockChoices } | null>(null);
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
    touch("_lines", `lines.${key}.counted_qty`, `lines.${key}.tracking_no`);
  };

  async function openPicker() {
    if (!header.warehouse_id) return;
    setBusy(true);
    const r = await loadStockChoicesAction(header.warehouse_id, mode === "edit");
    setBusy(false);
    if (!r.ok) return toast("Tidak dapat dimuat", r.errors._form, "err");
    setPicker({ choices: r.choices });
  }

  /** The ticked stock becomes the lines: one already on the page keeps what was typed, an unticked one leaves. */
  function applyPicked(picked: Choice[], locations: StockChoices["locations"]) {
    setLines((ls) => {
      const kept = new Map(ls.map((l) => [placeKey(l), l]));
      return picked.map((c) => {
        const old = kept.get(placeKey(c));
        if (old && old.book_qty === c.book_qty) return old;
        return {
          key: newKey(),
          item_id: c.item_id,
          tracking_no: c.tracking_no,
          location_id: c.location_id,
          stock_status_id: c.stock_status_id,
          placeLabel: locations.find((x) => x.id === c.location_id)?.label ?? null,
          book_qty: c.book_qty,
          counted_qty: "",
          note: "",
        };
      });
    });
    touch("_lines");
    setErrors({});
    setPicker(null);
  }

  const next = firstStep(availableStockAdjustmentActions("Draft", can), STOCK_ADJUSTMENT_TRANSITIONS);

  async function onSave(step?: string) {
    setBusy(true);
    const payload = lines.map(({ item_id, tracking_no, location_id, stock_status_id, book_qty, counted_qty, note }) => ({ item_id, tracking_no, location_id, stock_status_id, book_qty, counted_qty, note }));
    const result = mode === "edit" ? await updateStockAdjustmentAction(doc!.id, header, payload) : await createStockAdjustmentAction(header, payload);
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
    toast("Stock Adjustment disimpan", `${result.no} · Draft`, "ok");
    router.push(withStep(`/inventory/stock-adjustment/${result.id}`, step));
  }

  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const warehouse = doc?.warehouse ?? options.warehouses.find((w) => w.id === header.warehouse_id);
  const typed = lines.filter((l) => l.counted_qty.trim() !== "");
  const differing = typed.filter((l) => num(l.counted_qty) !== l.book_qty);
  const errOf = (l: Line) => ["item_id", "tracking_no", "location_id", "stock_status_id", "counted_qty"].map((f) => errors[`lines.${l.key}.${f}`]).find(Boolean);

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Penyesuaian">
          <FormRow>
            <Field label="Gudang" span={4} required={editing} locked={editing && lines.length > 0} help={editing ? "satu gudang per dokumen" : undefined} error={errors.warehouse_id}>
              {editing && !lines.length ? (
                <Combobox
                  value={header.warehouse_id}
                  options={options.warehouses.filter((w) => w.active || w.id === header.warehouse_id)}
                  placeholder="Pilih Gudang…"
                  emptyText="Anda belum ditugaskan ke gudang mana pun."
                  invalid={Boolean(errors.warehouse_id)}
                  onChange={(v) => {
                    setHeader((h) => ({ ...h, warehouse_id: v }));
                    touch("warehouse_id");
                  }}
                />
              ) : warehouse ? (
                ro(
                  <>
                    <span className="lab">{warehouse.label}</span>
                    <span>{warehouse.name}</span>
                  </>
                )
              ) : (
                <div className="ro nil">tidak diisi</div>
              )}
            </Field>
            <Field label="Tanggal" span={3} required={editing} help={editing ? "hari selisih dibukukan" : undefined} error={errors.adjustment_date}>
              {editing ? (
                <DateInput
                  value={header.adjustment_date}
                  invalid={Boolean(errors.adjustment_date)}
                  onChange={(v) => {
                    setHeader((h) => ({ ...h, adjustment_date: v }));
                    touch("adjustment_date");
                  }}
                />
              ) : (
                ro(formatDate(header.adjustment_date))
              )}
            </Field>
            <Field label="Alasan" span={12} required={editing} error={errors.note}>
              {editing ? (
                <textarea
                  className={`ta${errors.note ? " bad" : ""}`}
                  rows={2}
                  value={header.note}
                  placeholder="Mengapa qty stok disesuaikan…"
                  onChange={(e) => {
                    setHeader((h) => ({ ...h, note: e.target.value }));
                    touch("note");
                  }}
                />
              ) : (
                <div className="ro multi">{header.note || "—"}</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        <JournalReference id={doc?.journalId} no={doc?.journalNo} />
        {doc?.reason && (
          <p className="fnote">
            <b>{STOCK_ADJUSTMENT_STATUS_TEXT[status]}:</b> {doc.reason}
          </p>
        )}
        {editing && <p className="fnote">Selisih dinilai pada harga rata-rata barang saat diposting. Stok yang berubah sesudah dipilih harus dipilih ulang. Barang tanpa saldo di gudang ini dicatat lewat Stock Receipt › Penerimaan Lain-lain.</p>}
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
          <h3>Stok Disesuaikan</h3>
          <p>
            {typed.length} dari {lines.length} baris terisi · {differing.length} berselisih
          </p>
        </div>
        {editing && header.warehouse_id && (
          <button className="btn sm" disabled={busy} onClick={openPicker}>
            <Icon name="layers" size={14} /> Pilih Stok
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
          <table className="grid ltab" style={{ minWidth: 980 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                <th style={{ width: 170 }}>Lot</th>
                <th style={{ width: 170 }}>Tempat</th>
                <th className="num" style={{ width: 120 }}>
                  Qty Lama
                </th>
                <th className="num" style={{ width: 140 }}>
                  Qty Baru
                </th>
                <th className="num" style={{ width: 110 }}>
                  Selisih
                </th>
                {posted && (
                  <th className="num" style={{ width: 140 }}>
                    Nilai
                  </th>
                )}
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const item = itemById.get(l.item_id);
                const diff = l.counted_qty.trim() === "" ? null : Math.round((num(l.counted_qty) - l.book_qty) * 1_000_000) / 1_000_000;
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
                    <td>
                      <span className="mono">{l.tracking_no}</span>
                    </td>
                    <td>{[l.placeLabel, statusName(l.stock_status_id)].filter(Boolean).join(" · ")}</td>
                    <td className="num">
                      {qtyText(l.book_qty)} {item?.uomLabel}
                    </td>
                    <td className="num">
                      {editing ? (
                        <MoneyInput size="sm" decimals={4} value={l.counted_qty} ariaLabel={`Qty Baru ${l.tracking_no}`} onChange={(v) => setLine(l.key, { counted_qty: v })} />
                      ) : l.counted_qty.trim() === "" ? (
                        <span className="dash">—</span>
                      ) : (
                        qtyText(num(l.counted_qty))
                      )}
                    </td>
                    <td className="num">{diff === null ? <span className="dash">—</span> : diff === 0 ? "0" : <span className={diff < 0 ? "overtag" : "fulltag"}>{diff > 0 ? "+" : "−"}{qtyText(Math.abs(diff))}</span>}</td>
                    {posted && (
                      <td className="num">
                        <Amount value={doc?.lines[i]?.valueAmount ?? 0} ledger />
                      </td>
                    )}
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
            {posted && (
              <tfoot>
                <tr>
                  <td colSpan={7} className="num">
                    Lebih − kurang
                  </td>
                  <td className="num">
                    <Amount value={doc!.over - doc!.short} ledger />
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ) : (
        <div className="empty sm">
          <h4>Belum ada stok dipilih</h4>
          <p>{header.warehouse_id ? "Pilih Stok menampilkan stok yang ada di gudang ini." : "Pilih Gudang dulu…"}</p>
        </div>
      )}
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Persediaan"
        trail={[{ label: "Stock Adjustment", href: "/inventory/stock-adjustment" }]}
        icon="scale"
        number={doc?.no}
        placeholder="Stock Adjustment Baru"
        status={status}
        statusLabel={{ text: STOCK_ADJUSTMENT_STATUS_TEXT[status], tone: STOCK_ADJUSTMENT_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={doc ? `/inventory/stock-adjustment/${doc.id}` : "/inventory/stock-adjustment"} dirty={dirty} disabled={busy} />
            <SaveButtons saving={busy} onSave={onSave} next={next} />
          </>
        ) : (
          <StockAdjustmentActions id={doc!.id} subject={doc!.no} status={status} can={can} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs tabs={[{ key: "lines", label: "Stok Disesuaikan", icon: "scale", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard }]} />
        </div>
      </div>
      {picker && (
        <StockAdjustmentPicker
          choices={picker.choices}
          current={new Set(lines.map(placeKey))}
          itemById={itemById}
          statusName={statusName}
          onApply={(picked) => applyPicked(picked, picker.choices.locations)}
          onClose={() => setPicker(null)}
        />
      )}
    </>
  );
}
