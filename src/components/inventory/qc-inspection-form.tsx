"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { DocumentHeader } from "@/components/ui/document-header";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { MoneyInput, qtyDecimals } from "@/components/ui/money-input";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { QcInspectionActions } from "@/components/inventory/qc-inspection-actions";
import { StockAdjustmentPicker, placeKey } from "@/components/inventory/stock-adjustment-picker";
import { createQcInspectionAction, loadQcStockChoicesAction, updateQcInspectionAction } from "@/app/actions/qc-inspection";
import type { QcInspectionHeaderInput, QcInspectionOptions, QcInspectionView, QcStockChoices } from "@/lib/erp/qc-inspection";
import { QC_INSPECTION_STATUS_BADGE, QC_INSPECTION_STATUS_TEXT, QC_INSPECTION_TRANSITIONS, availableQcInspectionActions, type QcInspectionAbilities } from "@/lib/erp/qc-inspection-workflow";
import { formatDate, formatQty, todayIso } from "@/lib/format";

/**
 * A QC Inspection in its three modes (P391). The user picks the warehouse, then
 * the stock from what it holds (qty > 0) in *Pilih Stok*; each line takes the
 * quantity to move and its new status. *Bagi* adds another line of the same
 * stock for what is left, so one lot can go partly to each status.
 */

type Line = {
  key: string;
  item_id: number;
  tracking_no: string;
  location_id: number | null;
  from_stock_status_id: number;
  placeLabel: string | null;
  book_qty: number;
  base_qty: string;
  to_stock_status_id: string;
  reason: string;
};
type Choice = QcStockChoices["rows"][number];

let seq = 0;
const newKey = () => `q${Date.now().toString(36)}${seq++}`;
const num = (v: string) => Number(v.replace(",", "."));
const bucketOf = (l: { tracking_no: string; location_id: number | null; from_stock_status_id: number }) => placeKey({ ...l, stock_status_id: l.from_stock_status_id });

export function QcInspectionForm({ mode, doc, options, can }: { mode: "new" | "edit" | "view"; doc: QcInspectionView | null; options: QcInspectionOptions; can: QcInspectionAbilities }) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const itemById = useMemo(() => new Map(options.items.map((i) => [i.id, i])), [options.items]);
  const statusName = (id: number) => options.statuses.find((s) => s.id === id)?.name ?? "";
  const [header, setHeader] = useState<QcInspectionHeaderInput>(
    () => doc?.header ?? { inspection_date: todayIso(), warehouse_id: options.warehouses.length === 1 ? options.warehouses[0].id : null, inspector: "", note: "" }
  );
  const [lines, setLines] = useState<Line[]>(() =>
    (doc?.lines ?? []).map((l) => ({
      key: newKey(),
      item_id: Number(l.item_id),
      tracking_no: l.tracking_no,
      location_id: l.location_id,
      from_stock_status_id: Number(l.from_stock_status_id),
      placeLabel: l.locationLabel,
      book_qty: Number(l.book_qty),
      base_qty: String(l.base_qty),
      to_stock_status_id: l.to_stock_status_id ? String(l.to_stock_status_id) : "",
      reason: l.reason,
    }))
  );
  const [picker, setPicker] = useState<{ choices: QcStockChoices } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = doc?.status ?? "Draft";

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
    touch("_lines", `lines.${key}.base_qty`, `lines.${key}.to_stock_status_id`, `lines.${key}.tracking_no`);
  };
  /** What the other lines of the same stock already take. */
  const takenElsewhere = (l: Line) => lines.filter((x) => x.key !== l.key && bucketOf(x) === bucketOf(l)).reduce((s, x) => s + (num(x.base_qty) || 0), 0);

  async function openPicker() {
    if (!header.warehouse_id) return;
    setBusy(true);
    const r = await loadQcStockChoicesAction(header.warehouse_id, mode === "edit");
    setBusy(false);
    if (!r.ok) return toast("Tidak dapat dimuat", r.errors._form, "err");
    setPicker({ choices: r.choices });
  }

  /** The ticked stock becomes the lines: what is already on the page stays, an unticked stock leaves. */
  function applyPicked(picked: Choice[], locations: QcStockChoices["locations"]) {
    setLines((ls) =>
      picked.flatMap((c) => {
        const kept = ls.filter((l) => bucketOf(l) === placeKey(c) && l.book_qty === c.book_qty);
        if (kept.length) return kept;
        return [
          {
            key: newKey(),
            item_id: c.item_id,
            tracking_no: c.tracking_no,
            location_id: c.location_id,
            from_stock_status_id: c.stock_status_id,
            placeLabel: locations.find((x) => x.id === c.location_id)?.label ?? null,
            book_qty: c.book_qty,
            base_qty: String(c.book_qty),
            to_stock_status_id: "",
            reason: "",
          },
        ];
      })
    );
    touch("_lines");
    setErrors({});
    setPicker(null);
  }

  /** Another line of the same stock for what the others leave. */
  function split(l: Line) {
    const rest = Math.round((l.book_qty - takenElsewhere(l) - (num(l.base_qty) || 0)) * 1_000_000) / 1_000_000;
    setLines((ls) => {
      const at = ls.findIndex((x) => x.key === l.key);
      const copy: Line = { ...l, key: newKey(), base_qty: rest > 0 ? String(rest) : "", to_stock_status_id: "", reason: "" };
      return [...ls.slice(0, at + 1), copy, ...ls.slice(at + 1)];
    });
    touch("_lines");
  }

  const next = firstStep(availableQcInspectionActions("Draft", can), QC_INSPECTION_TRANSITIONS);

  async function onSave(step?: string) {
    setBusy(true);
    const payload = lines.map(({ item_id, tracking_no, location_id, from_stock_status_id, to_stock_status_id, book_qty, base_qty, reason }) => ({
      item_id,
      tracking_no,
      location_id,
      from_stock_status_id,
      to_stock_status_id: Number(to_stock_status_id) || null,
      book_qty,
      base_qty,
      reason,
    }));
    const result = mode === "edit" ? await updateQcInspectionAction(doc!.id, header, payload) : await createQcInspectionAction(header, payload);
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
    toast("QC Inspection disimpan", `${result.no} · Draft`, "ok");
    router.push(withStep(`/inventory/qc-inspection/${result.id}`, step));
  }

  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const warehouse = doc?.warehouse ?? options.warehouses.find((w) => w.id === header.warehouse_id);
  const errOf = (l: Line) => ["item_id", "tracking_no", "location_id", "to_stock_status_id", "base_qty"].map((f) => errors[`lines.${l.key}.${f}`]).find(Boolean);
  const statusOptions = options.statuses.map((s) => ({ value: String(s.id), label: s.name }));

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Inspeksi">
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
            <Field label="Tanggal" span={3} required={editing} help={editing ? "hari status berubah" : undefined} error={errors.inspection_date}>
              {editing ? (
                <DateInput
                  value={header.inspection_date}
                  invalid={Boolean(errors.inspection_date)}
                  onChange={(v) => {
                    setHeader((h) => ({ ...h, inspection_date: v }));
                    touch("inspection_date");
                  }}
                />
              ) : (
                ro(formatDate(header.inspection_date))
              )}
            </Field>
            {(editing || header.inspector) && (
              <Field label="Pemeriksa" span={5}>
                {editing ? (
                  <input
                    className="inp"
                    value={header.inspector}
                    placeholder="Nama pemeriksa…"
                    onChange={(e) => {
                      setHeader((h) => ({ ...h, inspector: e.target.value }));
                      touch();
                    }}
                  />
                ) : (
                  ro(header.inspector)
                )}
              </Field>
            )}
            {(editing || header.note) && (
              <Field label="Catatan" span={12}>
                {editing ? (
                  <textarea
                    className="ta"
                    rows={2}
                    value={header.note}
                    placeholder="Hasil pemeriksaan, nomor sertifikat…"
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
        {doc?.reason && (
          <p className="fnote">
            <b>{QC_INSPECTION_STATUS_TEXT[status]}:</b> {doc.reason}
          </p>
        )}
        {editing && <p className="fnote">Hanya status yang berubah: gudang, lokasi, lot, qty dan nilai tetap, tanpa journal. Stok yang berubah sesudah dipilih harus dipilih ulang.</p>}
      </FormBody>
    </div>
  );

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="check" size={15} />
        </span>
        <div className="ct">
          <h3>Stok Diinspeksi</h3>
          <p>{lines.length} baris · status baru diisi per baris</p>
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
          <table className="grid ltab" style={{ minWidth: 1100 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                <th style={{ width: 160 }}>Lot</th>
                <th style={{ width: 130 }}>Lokasi</th>
                <th style={{ width: 110 }}>Status Lama</th>
                <th className="num" style={{ width: 130 }}>
                  Qty
                </th>
                <th style={{ width: 150 }}>Status Baru</th>
                <th style={{ width: 180 }}>Alasan</th>
                {editing && <th style={{ width: 72 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const item = itemById.get(l.item_id);
                const err = errOf(l);
                const to = Number(l.to_stock_status_id);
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
                    <td>{l.placeLabel ?? <span className="dash">—</span>}</td>
                    <td>{statusName(l.from_stock_status_id)}</td>
                    <td className="num">
                      {editing ? (
                        <>
                          <MoneyInput size="sm" decimals={qtyDecimals(l.base_qty)} value={l.base_qty} ariaLabel={`Qty ${l.tracking_no}`} onChange={(v) => setLine(l.key, { base_qty: v })} />
                          <span className="fnote">
                            dari {formatQty(l.book_qty)} {item?.uomLabel}
                          </span>
                        </>
                      ) : (
                        <>
                          {formatQty(num(l.base_qty))} {item?.uomLabel}
                        </>
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <Select
                          size="sm"
                          value={l.to_stock_status_id}
                          options={statusOptions.filter((o) => Number(o.value) !== l.from_stock_status_id)}
                          placeholder="Pilih Status…"
                          invalid={Boolean(errors[`lines.${l.key}.to_stock_status_id`])}
                          ariaLabel={`Status Baru ${l.tracking_no}`}
                          onChange={(v) => setLine(l.key, { to_stock_status_id: v })}
                        />
                      ) : (
                        statusName(to)
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <input className="inp sm" value={l.reason} placeholder="opsional" aria-label={`Alasan ${l.tracking_no}`} onChange={(e) => setLine(l.key, { reason: e.target.value })} />
                      ) : (
                        l.reason || <span className="dash">—</span>
                      )}
                    </td>
                    {editing && (
                      <td>
                        <button className="iact" title="Bagi ke status lain" onClick={() => split(l)}>
                          <Icon name="layers" size={14} />
                        </button>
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
        trail={[{ label: "QC Inspection", href: "/inventory/qc-inspection" }]}
        icon="check"
        number={doc?.no}
        placeholder="QC Inspection Baru"
        status={status}
        statusLabel={{ text: QC_INSPECTION_STATUS_TEXT[status], tone: QC_INSPECTION_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={doc ? `/inventory/qc-inspection/${doc.id}` : "/inventory/qc-inspection"} dirty={dirty} disabled={busy} />
            <SaveButtons saving={busy} onSave={onSave} next={next} />
          </>
        ) : (
          <QcInspectionActions id={doc!.id} subject={doc!.no} status={status} can={can} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs tabs={[{ key: "lines", label: "Stok Diinspeksi", icon: "check", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard }]} />
        </div>
      </div>
      {picker && (
        <StockAdjustmentPicker
          choices={picker.choices}
          current={new Set(lines.map(bucketOf))}
          itemById={itemById}
          statusName={statusName}
          subtitle="Stok yang masih ada di gudang ini; centang yang statusnya akan diubah"
          pickedHint="Qty dan Status Baru diisi di baris"
          emptyHint="QC Inspection hanya mengubah status stok yang ada."
          onApply={(picked) => applyPicked(picked, picker.choices.locations)}
          onClose={() => setPicker(null)}
        />
      )}
    </>
  );
}
