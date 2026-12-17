"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { DocumentHeader } from "@/components/ui/document-header";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { MoneyInput } from "@/components/ui/money-input";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { MakloonDocActions } from "@/components/makloon/makloon-doc-actions";
import { saveMakloonReceiptAction } from "@/app/actions/makloon-documents";
import type { MakloonReceiptHeaderInput, MakloonReceiptOptions, MakloonReceiptView } from "@/lib/erp/makloon-receipt";
import { MAKLOON_DOC, MAKLOON_DOC_STATUS_BADGE, MAKLOON_DOC_STATUS_TEXT, availableMakloonDocActions, type MakloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";
import { formatDate, formatQty, todayIso } from "@/lib/format";

/**
 * Penerimaan Barang Jadi in its three modes (Makloon-Plan.md step 2): the
 * finished goods that came off the line, each a new No. Stok (empty = given at
 * Terima) with its quantity. No value is chosen: it is 0 until Penutupan HPP Makloon.
 */

type Line = { key: string; item_id: number | null; base_qty: string; tracking_no: string; expiry_date: string; location_id: string; stock_status_id: string; received_no: string | null };

let seq = 0;
const newKey = () => `r${Date.now().toString(36)}${seq++}`;
const BASE = MAKLOON_DOC.receipt.base;

export function MakloonReceiptForm({ mode, doc, options, can }: { mode: "new" | "edit" | "view"; doc: MakloonReceiptView | null; options: MakloonReceiptOptions; can: MakloonDocAbilities }) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const blank = (): Line => ({ key: newKey(), item_id: null, base_qty: "", tracking_no: "", expiry_date: "", location_id: "", stock_status_id: options.available ? String(options.available) : "", received_no: null });
  const [header, setHeader] = useState<MakloonReceiptHeaderInput>(
    () => doc?.header ?? { receipt_date: todayIso(), warehouse_id: options.warehouses.length === 1 ? options.warehouses[0].id : null, note: "" }
  );
  const [lines, setLines] = useState<Line[]>(() =>
    doc
      ? doc.lines.map((l) => ({
          key: newKey(),
          item_id: l.item_id,
          base_qty: String(l.base_qty),
          tracking_no: l.tracking_no,
          expiry_date: l.expiry_date,
          location_id: l.location_id ? String(l.location_id) : "",
          stock_status_id: l.stock_status_id ? String(l.stock_status_id) : "",
          received_no: l.received_no,
        }))
      : [blank()]
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = doc?.status ?? "Draft";
  const itemById = new Map(options.items.map((i) => [i.id, i]));
  const locations = header.warehouse_id ? (options.locations[header.warehouse_id] ?? []) : [];
  const statusName = (id: string) => options.statuses.find((s) => String(s.id) === id)?.name ?? "";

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
    touch("_lines", ...Object.keys(patch).map((f) => `lines.${key}.${f}`));
  };

  const next = firstStep(availableMakloonDocActions("receipt", "Draft", can), MAKLOON_DOC.receipt.transitions);

  async function onSave(step?: string) {
    setBusy(true);
    const payload = lines.map((l) => ({
      item_id: l.item_id,
      base_qty: l.base_qty,
      tracking_no: l.tracking_no,
      expiry_date: l.expiry_date,
      location_id: Number(l.location_id) || null,
      stock_status_id: Number(l.stock_status_id) || null,
    }));
    const result = await saveMakloonReceiptAction(mode === "edit" ? doc!.id : null, header, payload);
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
    toast("Penerimaan Barang Jadi disimpan", `${result.no} · Draft`, "ok");
    router.push(withStep(`${BASE}/${result.id}`, step));
  }

  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const warehouse = doc?.warehouse ?? options.warehouses.find((w) => w.id === header.warehouse_id);
  const errOf = (l: Line) => ["item_id", "base_qty", "tracking_no", "expiry_date", "location_id", "stock_status_id"].map((f) => errors[`lines.${l.key}.${f}`]).find(Boolean);
  const bad = (l: Line, f: string) => Boolean(errors[`lines.${l.key}.${f}`]);

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Penerimaan">
          <FormRow>
            <Field label="Gudang" span={4} required={editing} error={errors.warehouse_id}>
              {editing ? (
                <Combobox
                  value={header.warehouse_id}
                  options={options.warehouses.filter((w) => w.active || w.id === header.warehouse_id)}
                  placeholder="Pilih Gudang…"
                  emptyText="Anda belum ditugaskan ke gudang mana pun."
                  invalid={Boolean(errors.warehouse_id)}
                  onChange={(v) => {
                    setHeader((h) => ({ ...h, warehouse_id: v }));
                    // A location belongs to its warehouse.
                    setLines((ls) => ls.map((l) => ({ ...l, location_id: "" })));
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
            <Field label="Tanggal Terima" span={4} required={editing} error={errors.receipt_date}>
              {editing ? (
                <DateInput
                  value={header.receipt_date}
                  invalid={Boolean(errors.receipt_date)}
                  onChange={(v) => {
                    setHeader((h) => ({ ...h, receipt_date: v }));
                    touch("receipt_date");
                  }}
                />
              ) : (
                ro(formatDate(header.receipt_date))
              )}
            </Field>
            <Field label="Nilai" span={4} locked={editing}>
              {ro("Nol sampai penutupan")}
            </Field>
            {(editing || header.note) && (
              <Field label="Catatan" span={12}>
                {editing ? (
                  <textarea
                    className="ta"
                    rows={2}
                    value={header.note}
                    placeholder="Catatan penerimaan…"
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
        <p className="fnote">Barang jadi makloon masuk gudang dengan qty saja; nilainya dibentuk oleh Penutupan HPP Makloon fiscal period-nya.</p>
        {doc?.reason && (
          <p className="fnote">
            <b>{MAKLOON_DOC_STATUS_TEXT[status]}:</b> {doc.reason}
          </p>
        )}
      </FormBody>
    </div>
  );

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="layers" size={15} />
        </span>
        <div className="ct">
          <h3>Barang</h3>
          <p>{editing ? "Barang jadi, No. Stok baru (kosong = otomatis saat Terima) dan jumlahnya." : "No. Stok yang masuk gudang dan statusnya."}</p>
        </div>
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
          <table className="grid ltab" style={{ minWidth: 1080 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                <th style={{ width: 190 }}>No. Stok</th>
                <th style={{ width: 150 }}>Kadaluarsa</th>
                {(locations.length > 0 || lines.some((l) => l.location_id)) && <th style={{ width: 150 }}>Lokasi</th>}
                <th className="num" style={{ width: 150 }}>
                  Qty
                </th>
                <th style={{ width: 140 }}>Status Stok</th>
                <th className="num" style={{ width: 90 }}>
                  Nilai
                </th>
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const item = l.item_id ? itemById.get(l.item_id) : undefined;
                const err = errOf(l);
                const showLocation = locations.length > 0 || lines.some((x) => x.location_id);
                return (
                  <tr key={l.key} className={err ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      {editing ? (
                        <Combobox
                          size="sm"
                          value={l.item_id}
                          options={options.items.filter((x) => x.active || x.id === l.item_id).map((x) => ({ id: x.id, label: x.label, name: x.name, active: x.active }))}
                          placeholder="Pilih barang…"
                          emptyText="Belum ada Item bertanda Barang Jadi Makloon."
                          invalid={bad(l, "item_id")}
                          onChange={(v) => setLine(l.key, { item_id: v })}
                        />
                      ) : (
                        <span className="idc">
                          <span className="lab">{item?.label}</span>
                          <span className="nm">{item?.name}</span>
                        </span>
                      )}
                      {item && <span className="fnote">{item.groupName}</span>}
                      {err && <span className="overtag">{err}</span>}
                    </td>
                    <td>
                      {editing ? (
                        <input
                          className={`inp sm${bad(l, "tracking_no") ? " bad" : ""}`}
                          value={l.tracking_no}
                          placeholder="No. Stok baru"
                          aria-label={`No. Stok baris ${i + 1}`}
                          onChange={(e) => setLine(l.key, { tracking_no: e.target.value.toUpperCase() })}
                        />
                      ) : (
                        <span className="mono">{l.received_no ?? (l.tracking_no || "otomatis saat Terima")}</span>
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <DateInput value={l.expiry_date} invalid={bad(l, "expiry_date")} ariaLabel={`Kadaluarsa baris ${i + 1}`} onChange={(v) => setLine(l.key, { expiry_date: v })} />
                      ) : l.expiry_date ? (
                        formatDate(l.expiry_date)
                      ) : (
                        <span className="dash">—</span>
                      )}
                    </td>
                    {showLocation && (
                      <td>
                        {editing ? (
                          <Select
                            size="sm"
                            value={l.location_id}
                            options={locations.filter((x) => x.active).map((x) => ({ value: String(x.id), label: x.label, hint: x.name }))}
                            placeholder="Pilih Lokasi…"
                            invalid={bad(l, "location_id")}
                            ariaLabel={`Lokasi baris ${i + 1}`}
                            onChange={(v) => setLine(l.key, { location_id: v })}
                          />
                        ) : (
                          (locations.find((x) => String(x.id) === l.location_id)?.label ?? <span className="dash">—</span>)
                        )}
                      </td>
                    )}
                    <td className="num">
                      {editing ? (
                        <div className="qcell">
                          <MoneyInput size="sm" decimals={4} value={l.base_qty} invalid={bad(l, "base_qty")} ariaLabel={`Qty baris ${i + 1}`} onChange={(v) => setLine(l.key, { base_qty: v })} />
                          <span className="qu">{item?.uomLabel ?? ""}</span>
                        </div>
                      ) : (
                        <>
                          {formatQty(Number(l.base_qty))} {item?.uomLabel}
                        </>
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <Select
                          size="sm"
                          value={l.stock_status_id}
                          options={options.statuses.map((s) => ({ value: String(s.id), label: s.name }))}
                          placeholder="Pilih Status…"
                          invalid={bad(l, "stock_status_id")}
                          ariaLabel={`Status Stok baris ${i + 1}`}
                          onChange={(v) => setLine(l.key, { stock_status_id: v })}
                        />
                      ) : (
                        statusName(l.stock_status_id)
                      )}
                    </td>
                    <td className="num">
                      <span className="mny">Rp 0</span>
                    </td>
                    {editing && (
                      <td>
                        <button
                          className="iact del"
                          title="Hapus baris"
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
          <h4>Belum ada barang</h4>
          <p>Tambah barang jadi yang selesai dibuat.</p>
        </div>
      )}
      {editing && (
        <div className="cardfoot">
          <button
            className="btn sm"
            onClick={() => {
              setLines((ls) => [...ls, blank()]);
              touch("_lines");
            }}
          >
            <Icon name="plus" size={14} /> Tambah Barang
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Makloon"
        trail={[{ label: "Penerimaan Barang Jadi", href: BASE }]}
        icon="down"
        number={doc?.no}
        placeholder="Penerimaan Barang Jadi Baru"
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
          <MakloonDocActions kind="receipt" id={doc!.id} subject={doc!.no} status={status} can={can} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs tabs={[{ key: "lines", label: "Barang", icon: "layers", count: lines.length, bad: tabHasError(errors, "_lines", "lines."), content: linesCard }]} />
        </div>
      </div>
    </>
  );
}
