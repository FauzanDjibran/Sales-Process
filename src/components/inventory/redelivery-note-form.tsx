"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Amount } from "@/components/ui/amount";
import { CancelButton } from "@/components/ui/cancel-button";
import { DocumentHeader } from "@/components/ui/document-header";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { formatQty, todayIso } from "@/lib/format";
import { MoneyInput } from "@/components/ui/money-input";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { useToast } from "@/components/ui/toast";
import { createDeliveryNoteAction, updateDeliveryNoteAction } from "@/app/actions/delivery-note";
import { DeliveryNoteActions } from "./delivery-note-actions";
import { DeliveryNoteHeaderCard } from "./delivery-note-header";
import { deliveryNotePurpose } from "@/lib/erp/delivery-note-purposes";
import { RETURN_OUTCOME_TEXT } from "@/lib/erp/return-decision-workflow";
import { DeliveryNoteLotPicker, type LotPick } from "@/components/inventory/delivery-note-lot-picker";
import {
  DELIVERY_NOTE_STATUS_BADGE,
  DELIVERY_NOTE_STATUS_TEXT,
  DELIVERY_NOTE_TRANSITIONS,
  availableDeliveryNoteActions,
  type DeliveryNoteAbilities,
} from "@/lib/erp/delivery-note-workflow";
import { Combobox } from "@/components/ui/combobox";
import type { DeliveryNoteHeaderInput, DeliveryNoteView, RedeliveryNoteOptions, RedeliveryNoteSource } from "@/lib/erp/delivery-note";

/**
 * A Delivery Note for the purpose `return_redelivery` (SR42, SR47): goods sent
 * on an Open Keputusan Retur, in the item's base unit, from a warehouse chosen
 * here. *Ganti Barang* picks any Tersedia lot; *Dikembalikan* only the lots that
 * came back. No Invoice follows.
 */

type LineState = { key: string; source_doc_line_id: number; qty: string; picks: LotPick[] };
let seq = 0;
const newKey = () => `r${Date.now().toString(36)}${seq++}`;
const SCALE = 10_000;
const units = (v: string | number) => Math.round((Number(String(v).replace(",", ".")) || 0) * SCALE);

export function RedeliveryNoteForm({
  mode,
  note,
  options,
  can,
  presetSourceId = null,
}: {
  mode: "new" | "edit" | "view";
  note: DeliveryNoteView | null;
  options: RedeliveryNoteOptions;
  can: DeliveryNoteAbilities;
  presetSourceId?: number | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const byId = new Map(options.decisions.map((r) => [r.id, r]));
  const startLines = (r: RedeliveryNoteSource | undefined): LineState[] =>
    (r?.lines ?? [])
      .filter((l) => units(l.qty) > units(l.held))
      .map((l) => ({ key: newKey(), source_doc_line_id: l.id, qty: String((units(l.qty) - units(l.held)) / SCALE), picks: [] }));
  // The goods start where they came back to (SR47).
  const startWarehouse = (r: RedeliveryNoteSource | undefined) => options.warehouses.find((w) => w.id === r?.lines[0]?.warehouseId)?.id ?? null;

  const [header, setHeader] = useState<DeliveryNoteHeaderInput>(() =>
    note
      ? { ...note.header }
      : { purpose: "return_redelivery", source_doc_id: presetSourceId, warehouse_id: startWarehouse(presetSourceId ? byId.get(presetSourceId) : undefined), dn_date: todayIso(), vehicle_no: "", driver_name: "", note: "" }
  );
  const [lines, setLines] = useState<LineState[]>(() =>
    note
      ? note.lines.map((l) => ({
          key: newKey(),
          source_doc_line_id: Number(l.source_doc_line_id),
          qty: String(l.qty),
          picks: (l.picks ?? []).map((p) => ({ tracking_id: Number(p.tracking_id), location_id: p.location_id ?? null, stock_status_id: p.stock_status_id ?? null, qty: String(p.base_qty) })),
        }))
      : startLines(presetSourceId ? byId.get(presetSourceId) : undefined)
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lotsFor, setLotsFor] = useState<string | null>(null);

  const source = header.source_doc_id ? byId.get(header.source_doc_id) : undefined;
  const lineOf = new Map((source?.lines ?? []).map((l) => [l.id, l]));
  const warehouse = options.warehouses.find((w) => w.id === header.warehouse_id);
  const lotsOf = (lineId: number) => (header.warehouse_id ? (options.lots[header.warehouse_id]?.[lineId] ?? []) : []);
  const purpose = deliveryNotePurpose("return_redelivery")!;
  const status = note?.status ?? "Draft";
  const posted = status === "Posted";
  const next = firstStep(availableDeliveryNoteActions("Draft", can), DELIVERY_NOTE_TRANSITIONS);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const n = { ...e };
      for (const k of names) delete n[k];
      return n;
    });
  };
  const set = <K extends keyof DeliveryNoteHeaderInput>(k: K, v: DeliveryNoteHeaderInput[K]) => {
    setHeader((x) => ({ ...x, [k]: v }));
    touch(k);
  };
  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines");
  };
  const pickSource = (id: number | null) => {
    const r = id ? byId.get(id) : undefined;
    setHeader((x) => ({ ...x, source_doc_id: id, warehouse_id: startWarehouse(r) }));
    setLines(startLines(r));
    touch("source_doc_id", "warehouse_id", "_lines");
  };

  async function onSave(step?: string) {
    setSaving(true);
    const payload = lines.map((l) => ({
      source_doc_line_id: l.source_doc_line_id,
      qty: l.qty,
      note: "",
      picks: l.picks.map((p) => ({ tracking_id: p.tracking_id, location_id: p.location_id, stock_status_id: p.stock_status_id ?? null, base_qty: p.qty })),
    }));
    const result = mode === "edit" ? await updateDeliveryNoteAction(note!.id, header, payload) : await createDeliveryNoteAction(header, payload);
    setSaving(false);
    if (!result.ok) {
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.errors)) {
        const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        if (m) mapped[`lines.${lines[Number(m[1])]?.key}.${m[2]}`] = v;
        else mapped[k] = v;
      }
      setErrors(mapped);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Delivery Note disimpan", `${result.dnNo} · Draft`, "ok");
    router.push(withStep(`/inventory/delivery-note/${result.id}`, step));
  }


  const headerCard = (
    <DeliveryNoteHeaderCard
      mode={mode}
      purpose={purpose}
      header={header}
      set={set}
      errors={errors}
      source={
        source
          ? {
              id: source.id,
              no: source.decisionNo,
              href: `/sales/return-decision/${source.id}`,
              referenceNo: source.returnNo,
              referenceHref: `/sales/return/${source.salesReturnId}`,
              partnerLabel: source.customerLabel,
              partnerName: source.customerName,
              warehouseLabel: warehouse?.label ?? "",
              warehouseName: warehouse?.name,
              addressText: source.addressText,
            }
          : undefined
      }
      sourceOptions={options.decisions.map((r) => ({ id: r.id, label: r.decisionNo, name: r.customerName }))}
      warehousePicker={
        <Combobox
          value={header.warehouse_id ?? null}
          options={options.warehouses.map((w) => ({ id: w.id, label: w.label, name: w.name, active: true }))}
          placeholder="Pilih Gudang…"
          invalid={Boolean(errors.warehouse_id)}
          onChange={(id) => {
            setHeader((x) => ({ ...x, warehouse_id: id }));
            // Lots belong to a warehouse: another one empties every pick.
            setLines((ls) => ls.map((l) => ({ ...l, picks: [] })));
            touch("warehouse_id", "_lines");
          }}
        />
      }
      onPickSource={pickSource}
      note={note}
      fnote={
        note?.cancelReason && status === "Cancelled" ? (
          <p className="fnote"><b>Dibatalkan:</b> {note.cancelReason}</p>
        ) : (
          <p className="fnote">
            {posted
              ? "Diposting: barang sudah keluar dari stok dan tidak dapat diubah. Koreksi dengan dokumen baru."
              : "Draft belum mengubah stok maupun journal; Posting mengeluarkan setiap lot dan menjalankan keputusannya, tanpa Invoice."}
          </p>
        )
      }
    />
  );

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci"><Icon name="box" size={15} /></span>
        <div className="ct">
          <h3>Barang Keluar</h3>
          <p>Ganti Barang diambil dari lot Tersedia; Dikembalikan hanya dari lot retur itu sendiri.</p>
        </div>
      </div>
      {errors._lines && (
        <div className="nbox bad slim"><Icon name="warn" size={15} className="ni" /><div><b>{errors._lines}</b></div></div>
      )}
      {lines.length === 0 ? (
        <div className="empty sm"><div className="ic"><Icon name="box" size={18} /></div><b>{source ? "Tidak ada sisa untuk dikirim" : "Pilih Keputusan Retur dulu…"}</b></div>
      ) : (
        <div className="tw boxed">
          <table className="grid" style={{ minWidth: 880 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                <th style={{ width: 120 }}>Hasil</th>
                {editing && <th className="num" style={{ width: 110 }}>{purpose.remainingLabel}</th>}
                <th className="num" style={{ width: 140 }}>Qty</th>
                <th>Lot</th>
                {posted && <th className="num" style={{ width: 130 }}>Nilai</th>}
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const d = lineOf.get(l.source_doc_line_id);
                const stored = note?.lines.find((x) => Number(x.source_doc_line_id) === l.source_doc_line_id);
                const qtyBase = units(l.qty) / SCALE;
                const picked = l.picks.reduce((s, p) => s + units(p.qty), 0) / SCALE;
                const full = qtyBase > 0 && units(picked) === units(qtyBase);
                const err = errors[`lines.${l.key}.qty`] ?? errors[`lines.${l.key}.picks`] ?? errors[`lines.${l.key}.source_doc_line_id`];
                return (
                  <tr key={l.key} className={err ? "overrow" : undefined}>
                    <td className="num">{i + 1}</td>
                    <td>
                      <span className="lab">{d?.itemLabel}</span> <span>{d?.itemName}</span>
                      {err && <span className="overtag">{err}</span>}
                    </td>
                    <td>{d && RETURN_OUTCOME_TEXT[d.outcome]}</td>
                    {editing && <td className="num">{d ? `${formatQty((units(d.qty) - units(d.held)) / SCALE)} ${d.uomLabel}` : ""}</td>}
                    <td className="num">
                      {editing ? (
                        <MoneyInput value={l.qty} decimals={4} onChange={(v) => setLine(l.key, { qty: v, picks: [] })} />
                      ) : (
                        `${formatQty(Number(l.qty))} ${d?.uomLabel ?? ""}`
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <>
                          <button className="btn sm" disabled={!(qtyBase > 0) || !header.warehouse_id} onClick={() => setLotsFor(l.key)}>
                            <Icon name="layers" size={14} /> {l.picks.length ? `${l.picks.length} lot` : "Pilih Lot"}
                          </button>{" "}
                          <span className={full ? "fulltag" : "overtag"}>{!header.warehouse_id ? "pilih Gudang dulu" : qtyBase > 0 ? `${formatQty(picked)} / ${formatQty(qtyBase)}${full ? "" : " · belum penuh"}` : "isi Qty dulu"}</span>
                        </>
                      ) : (
                        <span className="dstack" style={{ gap: 6 }}>
                          {(stored?.pickedLots ?? []).map((p) => (
                            <span key={`${p.lotId}:${p.locationId ?? 0}:${p.statusId}`} className="dstack">
                              <span className="lab">{p.lotNo}</span>
                              <span className="d2">{formatQty(p.baseQty)} {d?.uomLabel}{p.locationLabel ? ` · ${p.locationLabel}` : ""}</span>
                              {p.statusLabel !== "TERSEDIA" && <span className="bdg t-warn">{p.statusName}</span>}
                            </span>
                          ))}
                        </span>
                      )}
                    </td>
                    {posted && <td className="num"><Amount value={stored?.cost ?? 0} /></td>}
                    {editing && (
                      <td>
                        <button className="iact del" title="Hapus baris" onClick={() => { setLines((ls) => ls.filter((x) => x.key !== l.key)); touch("_lines"); }}>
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
                  <td colSpan={5} style={{ textAlign: "right" }}>Total nilai stok keluar</td>
                  <td className="num"><Amount value={note?.cost ?? 0} big /></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {lotsFor && (() => {
        const l = lines.find((x) => x.key === lotsFor);
        const d = l ? lineOf.get(l.source_doc_line_id) : undefined;
        if (!l || !d) return null;
        return (
          <DeliveryNoteLotPicker
            line={{ itemLabel: d.itemLabel, itemName: d.itemName, uomLabel: d.uomLabel }}
            lots={lotsOf(d.id)}
            lineQty={units(l.qty) / SCALE}
            current={l.picks}
            shipDate={header.dn_date}
            emptyText={d.outcome === "SentBack" ? "Lot yang diretur tidak ada lagi di gudang ini." : "Gudang ini tidak menyimpan stok Tersedia untuk barang ini."}
            onApply={(picks) => { setLine(l.key, { picks }); touch(`lines.${l.key}.picks`); setLotsFor(null); }}
            onClose={() => setLotsFor(null)}
          />
        );
      })()}
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Persediaan"
        trail={[{ label: "Delivery Note", href: "/inventory/delivery-note" }]}
        icon="truck"
        number={note?.dnNo}
        placeholder="Pengiriman Retur Baru"
        status={note ? status : null}
        statusLabel={note ? { text: DELIVERY_NOTE_STATUS_TEXT[status], tone: DELIVERY_NOTE_STATUS_BADGE[status] } : undefined}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={note ? `/inventory/delivery-note/${note.id}` : "/inventory/delivery-note"} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <DeliveryNoteActions id={note!.id} subject={note!.dnNo} status={status} can={can} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs tabs={[{ key: "lines", label: "Barang", icon: "box", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard }]} />
        </div>
      </div>
    </>
  );
}
