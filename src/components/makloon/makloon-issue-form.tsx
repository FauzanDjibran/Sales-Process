"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Amount } from "@/components/ui/amount";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { DocumentHeader } from "@/components/ui/document-header";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { JournalReference } from "@/components/ui/journal-reference";
import { MoneyInput, qtyDecimals } from "@/components/ui/money-input";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { useToast } from "@/components/ui/toast";
import { StockAdjustmentPicker, placeKey } from "@/components/inventory/stock-adjustment-picker";
import { MakloonDocActions } from "@/components/makloon/makloon-doc-actions";
import { loadMakloonStockChoicesAction, saveMakloonIssueAction } from "@/app/actions/makloon-documents";
import type { MakloonIssueHeaderInput, MakloonIssueOptions, MakloonIssueView, MakloonStockChoices } from "@/lib/erp/makloon-issue";
import { MAKLOON_DOC, MAKLOON_DOC_STATUS_BADGE, MAKLOON_DOC_STATUS_TEXT, availableMakloonDocActions, type MakloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";
import { formatDate, formatPrice, formatQty, todayIso } from "@/lib/format";

/**
 * Pemakaian Bahan in its three modes (Makloon-Plan.md step 3): the Kelompok
 * HPP whose WIP the material becomes, the warehouse, then the stock picked in
 * *Pilih Stok* and how much leaves each. Posted rows show what each released.
 */

type Row = { key: string; item_id: number; tracking_no: string; location_id: number | null; stock_status_id: number; placeLabel: string | null; book_qty: number; base_qty: string; cost: number };
type Choice = MakloonStockChoices["rows"][number];

let seq = 0;
const newKey = () => `i${Date.now().toString(36)}${seq++}`;
const num = (v: string) => Number(v.replace(",", "."));
const BASE = MAKLOON_DOC.issue.base;

export function MakloonIssueForm({ mode, doc, options, can }: { mode: "new" | "edit" | "view"; doc: MakloonIssueView | null; options: MakloonIssueOptions; can: MakloonDocAbilities }) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const itemById = useMemo(() => new Map(options.items.map((i) => [i.id, i])), [options.items]);
  const statusName = (id: number) => options.statuses.find((s) => s.id === id)?.name ?? "";
  const [header, setHeader] = useState<MakloonIssueHeaderInput>(
    () => doc?.header ?? { issue_date: todayIso(), warehouse_id: options.warehouses.length === 1 ? options.warehouses[0].id : null, hpp_group_id: null, note: "" }
  );
  const [rows, setRows] = useState<Row[]>(() =>
    (doc?.rows ?? []).map((r) => ({
      key: newKey(),
      item_id: Number(r.item_id),
      tracking_no: r.tracking_no,
      location_id: r.location_id,
      stock_status_id: Number(r.stock_status_id),
      placeLabel: r.locationLabel,
      book_qty: Number(r.book_qty),
      base_qty: String(r.base_qty),
      cost: r.base_cost_amount,
    }))
  );
  const [picker, setPicker] = useState<MakloonStockChoices | null>(null);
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

  async function openPicker() {
    if (!header.warehouse_id) return;
    setBusy(true);
    const r = await loadMakloonStockChoicesAction(header.warehouse_id, mode === "edit");
    setBusy(false);
    if (!r.ok) return toast("Tidak dapat dimuat", r.errors._form, "err");
    setPicker(r.choices);
  }

  /** The ticked stock becomes the rows: what is on the page stays, an unticked one leaves. */
  function applyPicked(picked: Choice[], locations: MakloonStockChoices["locations"]) {
    setRows((rs) =>
      picked.map(
        (c) =>
          rs.find((r) => placeKey(r) === placeKey(c)) ?? {
            key: newKey(),
            item_id: c.item_id,
            tracking_no: c.tracking_no,
            location_id: c.location_id,
            stock_status_id: c.stock_status_id,
            placeLabel: locations.find((x) => x.id === c.location_id)?.label ?? null,
            book_qty: c.book_qty,
            base_qty: "",
            cost: 0,
          }
      )
    );
    touch("_lines");
    setPicker(null);
  }

  const next = firstStep(availableMakloonDocActions("issue", "Draft", can), MAKLOON_DOC.issue.transitions);

  async function onSave(step?: string) {
    setBusy(true);
    const payload = rows.map(({ item_id, tracking_no, location_id, stock_status_id, book_qty, base_qty }) => ({ item_id, tracking_no, location_id, stock_status_id, book_qty, base_qty }));
    const result = await saveMakloonIssueAction(mode === "edit" ? doc!.id : null, header, payload);
    setBusy(false);
    if (!result.ok) {
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.errors)) {
        const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        mapped[m ? `lines.${rows[Number(m[1])]?.key}.${m[2]}` : k] = v;
      }
      setErrors(mapped);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Pemakaian Bahan disimpan", `${result.no} · Draft`, "ok");
    router.push(withStep(`${BASE}/${result.id}`, step));
  }

  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const warehouse = doc?.warehouse ?? options.warehouses.find((w) => w.id === header.warehouse_id);
  const group = doc?.group ?? options.groups.find((g) => g.id === header.hpp_group_id);
  const errOf = (r: Row) => ["item_id", "tracking_no", "base_qty"].map((f) => errors[`lines.${r.key}.${f}`]).find(Boolean);
  const place = (p?: { label: string; name: string }) =>
    p ? (
      ro(
        <>
          <span className="lab">{p.label}</span>
          <span>{p.name}</span>
        </>
      )
    ) : (
      <div className="ro nil">tidak diisi</div>
    );

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Pemakaian">
          <FormRow>
            <Field label="Kelompok HPP" span={4} required={editing} help={editing ? "bahan menjadi WIP kelompok ini" : undefined} error={errors.hpp_group_id}>
              {editing ? (
                <Combobox
                  value={header.hpp_group_id}
                  options={options.groups.filter((g) => g.active || g.id === header.hpp_group_id)}
                  placeholder="Pilih Kelompok HPP…"
                  emptyText="Belum ada Kelompok HPP Makloon. Buat di Makloon › Master."
                  invalid={Boolean(errors.hpp_group_id)}
                  onChange={(v) => {
                    setHeader((h) => ({ ...h, hpp_group_id: v }));
                    touch("hpp_group_id");
                  }}
                />
              ) : (
                place(group)
              )}
            </Field>
            <Field label="Tanggal" span={3} required={editing} help={editing ? "hari bahan keluar" : undefined} error={errors.issue_date}>
              {editing ? (
                <DateInput
                  value={header.issue_date}
                  invalid={Boolean(errors.issue_date)}
                  onChange={(v) => {
                    setHeader((h) => ({ ...h, issue_date: v }));
                    touch("issue_date");
                  }}
                />
              ) : (
                ro(formatDate(header.issue_date))
              )}
            </Field>
          </FormRow>
          <FormRow>
            <Field label="Gudang" span={6} required={editing} locked={editing && rows.length > 0} help={editing ? "asal bahan" : undefined} error={errors.warehouse_id}>
              {editing && !rows.length ? (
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
              ) : (
                place(warehouse)
              )}
            </Field>
            {(editing || header.note) && (
              <Field label="Catatan" span={6}>
                {editing ? (
                  <textarea
                    className="ta"
                    rows={2}
                    value={header.note}
                    placeholder="Catatan pemakaian…"
                    onChange={(e) => {
                      setHeader((h) => ({ ...h, note: e.target.value }));
                      touch();
                    }}
                  />
                ) : (
                  <div className="ro multi">{header.note}</div>
                )}
              </Field>
            )}
          </FormRow>
        </FormSection>
        <JournalReference id={doc?.journalId} no={doc?.journalNo} />
        {doc?.reason && (
          <p className="fnote">
            <b>{MAKLOON_DOC_STATUS_TEXT[status]}:</b> {doc.reason}
          </p>
        )}
      </FormBody>
    </div>
  );

  const pickButton = (
    <button className="btn sm primary" disabled={busy || !header.warehouse_id} onClick={openPicker}>
      <Icon name="layers" size={14} /> Pilih Stok
    </button>
  );
  const total = rows.reduce((s, r) => s + r.cost, 0);
  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="box" size={15} />
        </span>
        <div className="ct">
          <h3>Bahan Keluar</h3>
          <p>{editing ? "Pilih stok dari gudang, lalu isi jumlah yang keluar dari tiap stok." : posted ? "Stok yang keluar, dengan harga pokok rata-rata saat keluar dan nilai yang dipindahkan ke WIP." : "Stok yang dipilih dan jumlahnya dalam satuan dasar."}</p>
        </div>
        {editing && rows.length > 0 && pickButton}
      </div>
      {errors._lines && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>{errors._lines}</b>
          </div>
        </div>
      )}
      {rows.length ? (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: posted ? 1000 : 880 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                <th style={{ width: 180 }}>Lot</th>
                <th style={{ width: 140 }}>Lokasi</th>
                <th className="num" style={{ width: editing ? 170 : 130 }}>
                  Qty
                </th>
                {posted && (
                  <>
                    <th className="num" style={{ width: 120 }}>
                      Harga Pokok
                    </th>
                    <th className="num" style={{ width: 140 }}>
                      Nilai ke WIP
                    </th>
                  </>
                )}
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const item = itemById.get(r.item_id);
                const err = errOf(r);
                const q = num(r.base_qty) || 0;
                return (
                  <tr key={r.key} className={err ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      <span className="idc">
                        <span className="lab">{item?.label}</span>
                        <span className="nm">{item?.name}</span>
                      </span>
                      {err && <span className="overtag">{err}</span>}
                    </td>
                    <td>
                      <span className="mono">{r.tracking_no}</span>
                      {r.stock_status_id && statusName(r.stock_status_id) !== "Tersedia" && <span className="fnote">{statusName(r.stock_status_id)}</span>}
                    </td>
                    <td>{r.placeLabel ?? <span className="dash">—</span>}</td>
                    <td className="num">
                      {editing ? (
                        <>
                          <div className="qcell">
                            <MoneyInput
                              size="sm"
                              decimals={qtyDecimals(r.base_qty)}
                              value={r.base_qty}
                              invalid={Boolean(errors[`lines.${r.key}.base_qty`])}
                              ariaLabel={`Qty ${r.tracking_no}`}
                              onChange={(v) => {
                                setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, base_qty: v } : x)));
                                touch("_lines", `lines.${r.key}.base_qty`);
                              }}
                            />
                            <span className="qu">{item?.uomLabel}</span>
                          </div>
                          <span className={q > r.book_qty ? "overtag" : "fnote"}>
                            tersedia {formatQty(r.book_qty)} {item?.uomLabel}
                          </span>
                        </>
                      ) : (
                        <>
                          {formatQty(q)} {item?.uomLabel}
                        </>
                      )}
                    </td>
                    {posted && (
                      <>
                        <td className="num">
                          <span className="mny">{formatPrice(q ? r.cost / q : 0)}</span>
                        </td>
                        <td className="num">
                          <Amount value={r.cost} />
                        </td>
                      </>
                    )}
                    {editing && (
                      <td>
                        <button
                          className="iact del"
                          title="Keluarkan baris"
                          onClick={() => {
                            setRows((rs) => rs.filter((x) => x.key !== r.key));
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
                <tr className="totrow">
                  <td colSpan={6} style={{ textAlign: "right" }}>
                    Total ke WIP
                  </td>
                  <td className="num">
                    <Amount value={total} />
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ) : (
        <div className="empty sm">
          <h4>Belum ada stok</h4>
          <p>{header.warehouse_id ? "Pilih stok yang keluar dari gudang ini." : "Pilih Gudang dulu…"}</p>
          {editing && pickButton}
        </div>
      )}
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Makloon"
        trail={[{ label: "Pemakaian Bahan", href: BASE }]}
        icon="send"
        number={doc?.no}
        placeholder="Pemakaian Bahan Baru"
        status={status}
        statusLabel={{ text: MAKLOON_DOC_STATUS_TEXT[status], tone: MAKLOON_DOC_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={doc ? `${BASE}/${doc.id}` : BASE} dirty={dirty} disabled={busy} />
            <SaveButtons saving={busy} onSave={onSave} next={next} />
          </>
        ) : (
          <MakloonDocActions kind="issue" id={doc!.id} subject={doc!.no} status={status} can={can} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs tabs={[{ key: "lines", label: "Stok", icon: "box", count: rows.length, bad: tabHasError(errors, "_lines", "lines."), content: linesCard }]} />
        </div>
      </div>
      {picker && (
        <StockAdjustmentPicker
          choices={picker}
          current={new Set(rows.map(placeKey))}
          itemById={itemById}
          statusName={statusName}
          subtitle="Stok Tersedia di gudang ini; centang bahan yang dipakai"
          pickedHint="Qty yang keluar diisi di baris"
          emptyHint="Gudang ini tidak punya stok bahan Tersedia."
          onApply={(picked) => applyPicked(picked, picker.locations)}
          onClose={() => setPicker(null)}
        />
      )}
    </>
  );
}
