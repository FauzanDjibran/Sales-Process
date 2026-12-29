"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { StockIssuePicker, type StockChoice } from "@/components/inventory/stock-issue-picker";
import { StockIssueActions } from "@/components/inventory/stock-issue-actions";
import { createStockIssueAction, updateStockIssueAction } from "@/app/actions/stock-issue";
import { Select } from "@/components/ui/select";
import { DEFAULT_STOCK_ISSUE_PURPOSE, STOCK_ISSUE_PURPOSES, stockIssuePurpose } from "@/lib/erp/stock-issue-purposes";
import { STOCK_ISSUE_STATUS_BADGE, STOCK_ISSUE_STATUS_TEXT, type StockIssueAbilities } from "@/lib/erp/stock-issue-workflow";
import type { StockIssueHeaderInput, StockIssueOptions, StockIssueView } from "@/lib/erp/stock-issue";
import { formatDate, formatMoney, formatPrice, todayIso, formatQty } from "@/lib/format";
import { DocumentHeader } from "@/components/ui/document-header";
import { JournalReference } from "@/components/ui/journal-reference";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { availableStockIssueActions, stockIssueTransitions } from "@/lib/erp/stock-issue-workflow";

/**
 * A Stock Issue in all three modes: `new`, `edit` (Draft only) and `view`
 * (R4).
 *
 * The user names the warehouse the goods leave, the unit they are placed at
 * and the day, then **picks stock straight from the warehouse**: each stock
 * (an item's lot in a location) is a row of its own with the quantity taken.
 * The tables keep a line per item with its picks, so the rows are grouped
 * per item when saved and spread back into rows when read. Changing the
 * warehouse clears the rows. Once posted, each row shows the moving-average
 * cost it left at and the value moved to WIP.
 */

export type StockIssueMode = "new" | "edit" | "view";

/** One stock taken: `lot_id` null only for a stored Draft line that never had a lot. */
type RowState = { key: string; item_id: number; lot_id: number | null; location_id: number | null; qty: string };

let seq = 0;
const newKey = () => `r${Date.now().toString(36)}${seq++}`;
const qtyText = formatQty;
const money = (n: number) => formatMoney(n, "IDR");
const bucketOf = (r: { item_id: number; lot_id: number | null; location_id: number | null }) => `${r.item_id}|${r.lot_id}:${r.location_id ?? 0}`;

/** Rows grouped back into the item lines the server takes, in the order the items first appear. */
function linesOf(rows: RowState[]) {
  const items = [...new Set(rows.map((r) => r.item_id))];
  return items.map((itemId) => {
    const mine = rows.filter((r) => r.item_id === itemId);
    const qty = mine.reduce((s, r) => s + Math.round((Number(String(r.qty).replace(",", ".")) || 0) * 10_000), 0) / 10_000;
    return {
      item_id: itemId,
      qty: String(qty),
      note: "",
      picks: mine.filter((r) => r.lot_id != null).map((r) => ({ tracking_id: r.lot_id!, location_id: r.location_id, qty: r.qty })),
    };
  });
}

export function StockIssueForm({
  mode,
  issue,
  options,
  can,
}: {
  mode: StockIssueMode;
  issue: StockIssueView | null;
  options: StockIssueOptions;
  can: StockIssueAbilities;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const itemById = useMemo(() => new Map(options.items.map((i) => [i.id, i])), [options.items]);

  // With one Line to issue for, it is already chosen.
  const firstUnitOf = (lineId: number | null) => (lineId ? options.firstUnitByLine[lineId] ?? null : null);
  const onlyLine = options.lines.filter((l) => l.active).length === 1 ? options.lines.find((l) => l.active)!.id : null;
  const [header, setHeader] = useState<StockIssueHeaderInput>(() =>
    issue
      ? { ...issue.header }
      : { purpose: DEFAULT_STOCK_ISSUE_PURPOSE, warehouse_id: null, unit_id: firstUnitOf(onlyLine), line_id: onlyLine, issue_date: todayIso(), note: "" }
  );
  const [rows, setRows] = useState<RowState[]>(() =>
    (issue?.lines ?? []).flatMap((l): RowState[] =>
      l.picks?.length
        ? l.picks.map((p) => ({ key: newKey(), item_id: Number(l.item_id), lot_id: Number(p.tracking_id), location_id: p.location_id ?? null, qty: String(p.qty) }))
        : [{ key: newKey(), item_id: Number(l.item_id), lot_id: null, location_id: null, qty: String(l.qty) }]
    )
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);

  /** The goods left: value and journal are fixed. */
  const posted = issue?.status === "InTransit" || issue?.status === "Received" || issue?.status === "Posted";
  const purpose = stockIssuePurpose(header.purpose ?? DEFAULT_STOCK_ISSUE_PURPOSE);
  const toUnit = purpose?.needsUnit !== false;
  const warehouse = options.warehouses.find((w) => w.id === header.warehouse_id);
  const unit = options.units.find((w) => w.id === header.unit_id);
  /** Every stock of the chosen warehouse, item by item, earliest expiry first. */
  const choices = useMemo<StockChoice[]>(
    () =>
      header.warehouse_id
        ? options.items.filter((i) => !(purpose?.needsLine && i.isBjl)).flatMap((i) => (options.lots[header.warehouse_id!]?.[i.id] ?? []).map((o) => ({ ...o, itemId: i.id })))
        : [],
    [header.warehouse_id, options, purpose?.needsLine]
  );
  const choiceOf = (r: RowState) => choices.find((c) => c.itemId === r.item_id && c.id === r.lot_id && c.locationId === r.location_id);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof StockIssueHeaderInput>(k: K, v: StockIssueHeaderInput[K]) => {
    setHeader((x) => ({ ...x, [k]: v }));
    touch(k);
  };
  /** Stock belongs to a warehouse: another warehouse clears every row. */
  const pickWarehouse = (id: number | null) => {
    setHeader((x) => ({ ...x, warehouse_id: id }));
    if (id !== header.warehouse_id) setRows([]);
    touch("warehouse_id", "_lines");
  };
  /** The ticked stock becomes the rows, in the warehouse's order; a row kept keeps its quantity. */
  const applyPicked = (picked: StockChoice[]) => {
    setRows((rs) =>
      picked.map((c) => {
        const r = { item_id: c.itemId, lot_id: c.id, location_id: c.locationId };
        return rs.find((x) => bucketOf(x) === bucketOf(r)) ?? { key: newKey(), ...r, qty: "" };
      })
    );
    touch("_lines");
    setPicking(false);
  };

  // Every editable document is a Draft, so its next step is the Draft's (P309).
  const next = firstStep(availableStockIssueActions("Draft", can), stockIssueTransitions(header.purpose ?? DEFAULT_STOCK_ISSUE_PURPOSE));

  async function onSave(step?: string) {
    setSaving(true);
    const payload = linesOf(rows);
    const result = mode === "edit" ? await updateStockIssueAction(issue!.id, header, payload) : await createStockIssueAction(header, payload);
    setSaving(false);
    if (!result.ok) {
      // A line's error belongs to its item: it is shown on that item's rows.
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.errors)) {
        const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        if (m) mapped[`item.${payload[Number(m[1])]?.item_id}`] ??= v;
        else mapped[k] = v;
      }
      setErrors(mapped);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? Object.values(mapped)[0] ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Stock Issue disimpan", `${result.issueNo} · Draft`, "ok");
    router.push(withStep(`/inventory/stock-issue/${result.id}`, step));
  }

  const status = issue?.status ?? "Draft";
  const backHref = issue ? `/inventory/stock-issue/${issue.id}` : "/inventory/stock-issue";
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (t?: string) => <div className={`ro nil${t || editing ? "" : " opt"}`}>{t ?? "tidak diisi"}</div>;
  const place = (p: { label: string; name: string } | undefined) =>
    p ? (
      ro(
        <>
          <span className="lab">{p.label}</span>
          <span>{p.name}</span>
        </>
      )
    ) : (
      nil()
    );

  // ======================================================= header card
  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Pengeluaran">
          <FormRow>
            <Field label="Tujuan" span={4} locked={mode === "edit"} help={editing ? "menentukan tujuan barang dan journalnya" : undefined}>
              {mode === "new" ? (
                <Select
                  value={header.purpose ?? DEFAULT_STOCK_ISSUE_PURPOSE}
                  options={STOCK_ISSUE_PURPOSES.map((p) => ({ value: p.key, label: p.name }))}
                  ariaLabel="Tujuan"
                  onChange={(v) => {
                    set("purpose", v);
                    set("unit_id", stockIssuePurpose(v)?.firstUnitOnly ? firstUnitOf(onlyLine) : null);
                    set("line_id", stockIssuePurpose(v)?.needsLine ? onlyLine : null);
                    touch("note");
                  }}
                />
              ) : (
                ro(purpose?.name ?? header.purpose)
              )}
            </Field>
            <Field label="Tanggal" span={3} required={editing} help={editing ? "hari barang keluar" : undefined} error={errors.issue_date}>
              {editing ? (
                <DateInput value={header.issue_date} invalid={Boolean(errors.issue_date)} onChange={(v) => set("issue_date", v)} />
              ) : (
                ro(formatDate(header.issue_date))
              )}
            </Field>
            {purpose?.needsLine && (
              <Field label="Line Produksi" span={5} required={editing} help={editing ? "bahan selalu masuk lewat line Persiapan" : undefined} error={errors.line_id}>
                {editing ? (
                  <Combobox
                    value={header.line_id ?? null}
                    options={options.lines.filter((l) => l.active || l.id === header.line_id)}
                    placeholder="Pilih Line…"
                    emptyText="Belum ada line Persiapan dengan routing aktif."
                    invalid={Boolean(errors.line_id)}
                    onChange={(v) => {
                      set("line_id", v);
                      if (purpose?.firstUnitOnly) set("unit_id", firstUnitOf(v));
                    }}
                  />
                ) : (
                  place(options.lines.find((l) => l.id === header.line_id))
                )}
              </Field>
            )}
          </FormRow>
          <FormRow>
            <Field label="Gudang" span={6} required={editing} help={editing ? "asal barang" : undefined} error={errors.warehouse_id}>
              {editing ? (
                <Combobox
                  value={header.warehouse_id}
                  options={options.warehouses.filter((w) => w.active || w.id === header.warehouse_id)}
                  placeholder="Pilih Gudang…"
                  invalid={Boolean(errors.warehouse_id)}
                  onChange={pickWarehouse}
                />
              ) : (
                place(warehouse)
              )}
            </Field>
            {toUnit && (
            <Field label="Unit" span={6} required={editing} locked={editing && purpose?.firstUnitOnly} help={editing ? (purpose?.firstUnitOnly ? "unit pertama routing aktif line" : "tempat barang masuk produksi") : undefined} error={errors.unit_id}>
              {editing && purpose?.firstUnitOnly ? (
                unit ? place(unit) : <div className="ro nil">pilih Line dulu…</div>
              ) : editing ? (
                <Combobox
                  value={header.unit_id}
                  options={options.units.filter((w) => w.active || w.id === header.unit_id)}
                  placeholder="Pilih Unit…"
                  emptyText="Belum ada Unit yang aktif."
                  invalid={Boolean(errors.unit_id)}
                  onChange={(v) => set("unit_id", v)}
                />
              ) : (
                place(unit)
              )}
            </Field>
            )}
            <Field label={purpose?.noteLabel ?? "Catatan"} span={12} required={editing && Boolean(purpose?.noteLabel)} error={errors.note}>
              {editing ? (
                <textarea className={`ta${errors.note ? " bad" : ""}`} rows={2} value={header.note} placeholder="Catatan pengeluaran…" onChange={(e) => set("note", e.target.value)} />
              ) : header.note ? (
                <div className="ro multi">{header.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        {issue?.receivedAt && (
          <FormSection title="Penerimaan">
            <FormRow>
              <Field label="Diterima Unit" span={3}>
                {ro(formatDate(issue.receivedAt))}
              </Field>
            </FormRow>
          </FormSection>
        )}
        <JournalReference id={issue?.journalId} no={issue?.journalNo} />
        {issue?.cancelReason && status === "Cancelled" && (
          <p className="fnote">
            <b>Dibatalkan:</b> {issue.cancelReason}
          </p>
        )}
      </FormBody>
    </div>
  );


  // ======================================================== lines card
  const dash = <span className="dash">—</span>;
  const pickButton = (cta?: boolean) => (
    <button
      className={`btn sm primary${cta ? " cta" : ""}`}
      disabled={!header.warehouse_id}
      title={header.warehouse_id ? undefined : "Pilih Gudang dulu…"}
      onClick={() => setPicking(true)}
    >
      <Icon name="layers" size={14} /> Pilih Stok
    </button>
  );
  /** What was posted: one row per stock, with the cost it left at. */
  const viewRows = (issue?.lines ?? []).flatMap((l) => {
    const item = itemById.get(Number(l.item_id));
    return l.pickedLots.length
      ? l.pickedLots.map((p) => ({ item, ...p }))
      : [{ item, lotId: 0, locationId: null, locationLabel: null, lotNo: "", expiry: null, qty: Number(l.qty), cost: 0 }];
  });
  const count = editing ? rows.length : viewRows.length;

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="box" size={15} />
        </span>
        <div className="ct">
          <h3>Stok Keluar</h3>
          <p>
            {editing
              ? `Pilih stok dari gudang, lalu isi jumlah yang keluar dari tiap stok.${toUnit ? " No. Stok tetap sama di tujuannya." : ""}`
              : posted
                ? `Stok yang keluar, dengan harga pokok rata-rata saat keluar dan nilai yang ${toUnit ? "dipindahkan ke WIP" : "dibebankan"}.`
                : "Stok yang dipilih dan jumlahnya dalam satuan dasar."}
          </p>
        </div>
        {editing && rows.length > 0 && pickButton()}
      </div>
      {errors._lines && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>{errors._lines}</b>
          </div>
        </div>
      )}
      {count === 0 ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="box" size={18} />
          </div>
          <h4>Belum ada stok</h4>
          <p>{header.warehouse_id ? "Pilih stok yang keluar dari gudang ini." : "Pilih Gudang dulu…"}</p>
          {editing && pickButton(true)}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: posted ? 1000 : 880 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                <th style={{ width: 190 }}>No. Stok</th>
                <th style={{ width: 140 }}>Lokasi</th>
                <th className={editing ? undefined : "num"} style={{ width: editing ? 170 : 130 }}>
                  Qty
                </th>
                {posted && (
                  <>
                    <th className="num" style={{ width: 120 }}>
                      Harga Pokok
                    </th>
                    <th className="num" style={{ width: 140 }}>
                      {toUnit ? "Nilai ke WIP" : "Nilai Beban"}
                    </th>
                  </>
                )}
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {editing
                ? rows.map((r, i) => {
                    const item = itemById.get(r.item_id);
                    const c = choiceOf(r);
                    const typed = Number(String(r.qty).replace(",", ".")) || 0;
                    const over = Boolean(c && typed > c.available + 1e-9);
                    const err = errors[`item.${r.item_id}`];
                    return (
                      <tr key={r.key} className={err || over ? "overrow" : undefined}>
                        <td className="no">{i + 1}</td>
                        <td>
                          <span className="idc">
                            <span className="lab">{item?.label}</span>
                            <span className="nm">{item?.name}</span>
                          </span>
                          {err && <span className="overtag">{err}</span>}
                        </td>
                        <td>{c ? <span className="mono">{c.lotNo}</span> : <span className="overtag">Pilih stok ulang</span>}</td>
                        <td>{c?.locationLabel ?? dash}</td>
                        <td>
                          <div className="qcell">
                            <MoneyInput
                              size="sm"
                              decimals={4}
                              value={r.qty}
                              over={over}
                              ariaLabel={`Qty ${c?.lotNo ?? item?.label ?? ""}`}
                              onChange={(v) => {
                                setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, qty: v } : x)));
                                touch(`item.${r.item_id}`, "_lines");
                              }}
                            />
                            <span className="qu">{item?.uomLabel}</span>
                          </div>
                          {c && (
                            <span className={over ? "overtag" : "fulltag"}>
                              tersedia {qtyText(c.available)} {item?.uomLabel}
                            </span>
                          )}
                        </td>
                        <td>
                          <button
                            className="iact del"
                            title="Hapus baris"
                            onClick={() => {
                              setRows((rs) => rs.filter((x) => x.key !== r.key));
                              touch("_lines");
                            }}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                : viewRows.map((r, i) => (
                    <tr key={i}>
                      <td className="no">{i + 1}</td>
                      <td>
                        <span className="idc">
                          <span className="lab">{r.item?.label}</span>
                          <span className="nm">{r.item?.name}</span>
                        </span>
                      </td>
                      <td>{r.lotNo ? <span className="mono">{r.lotNo}</span> : <span className="overtag">Belum dipilih</span>}</td>
                      <td>{r.locationLabel ?? dash}</td>
                      <td className="num">
                        <span className="mny">{qtyText(r.qty)}</span> {r.item?.uomLabel}
                      </td>
                      {posted && (
                        <>
                          <td className="num">
                            <span className="mny">{formatPrice(r.qty ? r.cost / r.qty : 0)}</span>
                          </td>
                          <td className="num">
                            <span className="mny">{money(r.cost)}</span>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
            </tbody>
            {posted && (
              <tfoot>
                <tr className="totrow">
                  <td colSpan={6} style={{ textAlign: "right" }}>
                    {toUnit ? "Total ke WIP" : "Total Beban"}
                  </td>
                  <td className="num">
                    <span className="mny">{money(issue?.cost ?? 0)}</span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {picking && (
        <StockIssuePicker
          choices={choices.filter((c) => c.active || rows.some((r) => choiceOf(r) === c))}
          current={new Set(rows.map((r) => `${r.item_id}|${r.lot_id}:${r.location_id ?? 0}`))}
          itemById={itemById}
          onApply={applyPicked}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );

  // ============================================================ page
  return (
    <>
      <DocumentHeader
        module="Persediaan"
        trail={[{ label: "Stock Issue", href: "/inventory/stock-issue" }]}
        icon="layers"
        number={issue?.issueNo}
        placeholder="Stock Issue Baru"
        status={status}
        statusLabel={{ text: STOCK_ISSUE_STATUS_TEXT[status], tone: STOCK_ISSUE_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <StockIssueActions id={issue!.id} subject={issue!.issueNo} purpose={issue!.header.purpose ?? DEFAULT_STOCK_ISSUE_PURPOSE} status={status} can={can} />
        )}
      </DocumentHeader>

      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[{ key: "lines", label: "Stok", icon: "box", count, bad: tabHasError(errors, "_lines", "item."), content: linesCard }]}
          />
        </div>
      </div>
    </>
  );
}
