"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { Combobox } from "@/components/ui/combobox";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { MoneyInput } from "@/components/ui/money-input";
import type { RrSourceTracking } from "@/lib/erp/receipt-note";
import type { WarehouseLocationOption } from "@/lib/erp/inventory";
import { formatDate, formatQty } from "@/lib/format";

export type ReturnLot = { key: string; source_tracking_id: number; qty: string; location_id: number | null; stock_status_id: number | null };

let seq = 0;
export const newReturnLotKey = () => `rl${Date.now().toString(36)}${seq++}`;
const qtyText = formatQty;
const units = (v: string | number) => Math.round((Number(v) || 0) * 10_000);

/**
 * How one returned line comes back lot by lot, shaped like the purchase Atur Lot
 * but the No. Stok is picked from the lots that left on the Delivery Note, never
 * typed and never pre-filled: the user picks one, sees how much of it can come
 * back, and types the quantity. A customer's goods are received as Tersedia
 * (`defaultStatusId`) and no status is asked; goods a supplier sent back (P423,
 * `statuses` given) start on the status they left with, which may be changed. A
 * row without a lot or quantity is dropped.
 */
export function ReturnLotDialog({
  itemLabel,
  uomLabel,
  lineQty,
  trackings,
  locations,
  defaultStatusId,
  statuses = null,
  lots: initial,
  onApply,
  onClose,
}: {
  itemLabel: string;
  uomLabel: string;
  lineQty: number;
  trackings: RrSourceTracking[];
  /** The warehouse's locations, or null when it keeps none. */
  locations: WarehouseLocationOption[] | null;
  defaultStatusId: number | null;
  statuses?: { id: number; name: string }[] | null;
  lots: ReturnLot[];
  onApply: (lots: ReturnLot[]) => void;
  onClose: () => void;
}) {
  const blank = (qty = ""): ReturnLot => ({ key: newReturnLotKey(), source_tracking_id: 0, qty, location_id: null, stock_status_id: defaultStatusId });
  const [rows, setRows] = useState<ReturnLot[]>(() => (initial.length ? initial : [blank(lineQty ? String(lineQty) : "")]));
  const byId = new Map(trackings.map((t) => [t.id, t]));
  const set = (key: string, patch: Partial<ReturnLot>) => setRows((rs) => rs.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const split = rows.reduce((s, x) => s + units(x.qty), 0);
  const rest = units(lineQty) - split;
  // One No. Stok is one row: a lot another row took is not offered again.
  const lotOptions = (r: ReturnLot) =>
    trackings
      .filter((t) => Number(t.room) > 0 && !rows.some((x) => x.key !== r.key && x.source_tracking_id === t.id))
      .map((t) => ({ id: t.id, label: t.trackingNo, name: t.expiryDate ? `kadaluarsa ${formatDate(t.expiryDate)}` : "", active: true }));
  const freeLots = trackings.filter((t) => Number(t.room) > 0 && !rows.some((x) => x.source_tracking_id === t.id)).length;

  return (
    <Dialog
      open
      icon="box"
      title="Atur Lot"
      subtitle={`${itemLabel} · ${qtyText(lineQty)} ${uomLabel} diterima kembali`}
      width={(locations ? 1060 : 900) + (statuses ? 150 : 0)}
      onClose={onClose}
      foot={
        <>
          <span className="fnote">
            {rest === 0
              ? `Seluruh ${qtyText(lineQty)} ${uomLabel} sudah dibagi ke lot.`
              : rest > 0
                ? `Belum dibagi ${qtyText(rest / 10_000)} ${uomLabel}.`
                : `Lot melebihi Qty baris sebanyak ${qtyText(-rest / 10_000)} ${uomLabel}.`}
          </span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button className="btn primary" onClick={() => onApply(rows.filter((x) => x.source_tracking_id && units(x.qty) > 0).map((x) => (statuses ? x : { ...x, stock_status_id: defaultStatusId })))}>
            <Icon name="check" size={15} /> Terapkan
          </button>
        </>
      }
    >
      <div className="tw">
        <table className="grid ltab" style={{ minWidth: (locations ? 1000 : 840) + (statuses ? 150 : 0) }}>
          <thead>
            <tr>
              <th style={{ width: 40 }}>No</th>
              <th>Lot</th>
              <th style={{ width: 120 }}>Kadaluarsa</th>
              <th className="num" style={{ width: 130 }}>
                Bisa Kembali
              </th>
              {statuses && <th style={{ width: 150 }}>Status Stok</th>}
              {locations && <th style={{ width: 180 }}>Lokasi *</th>}
              <th style={{ width: 230 }}>Qty</th>
              <th style={{ width: 40 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const t = byId.get(r.source_tracking_id);
              const room = units(t?.room ?? 0);
              return (
                <tr key={r.key} style={{ cursor: "default" }}>
                  <td className="no">{i + 1}</td>
                  <td>
                    <Combobox
                      value={r.source_tracking_id || null}
                      options={lotOptions(r)}
                      placeholder="Pilih Lot dari Delivery Note…"
                      emptyText="Tidak ada lot yang bisa kembali."
                      onChange={(v) => set(r.key, { source_tracking_id: v ?? 0, ...(statuses ? { stock_status_id: byId.get(v ?? 0)?.statusId ?? defaultStatusId } : {}) })}
                    />
                  </td>
                  <td>{t?.expiryDate ? formatDate(t.expiryDate) : <span className="dash">—</span>}</td>
                  <td className="num">
                    {t ? (
                      <span className="mny">
                        {qtyText(t.room)} {uomLabel}
                      </span>
                    ) : (
                      <span className="dash">—</span>
                    )}
                  </td>
                  {statuses && (
                    <td>
                      <Select
                        size="sm"
                        value={r.stock_status_id ? String(r.stock_status_id) : ""}
                        options={statuses.map((s) => ({ value: String(s.id), label: s.name }))}
                        onChange={(v) => set(r.key, { stock_status_id: Number(v) || null })}
                      />
                    </td>
                  )}
                  {locations && (
                    <td>
                      <Combobox
                        value={r.location_id}
                        options={locations}
                        placeholder="Pilih Lokasi…"
                        emptyText="Gudang ini belum punya lokasi aktif."
                        onChange={(v) => set(r.key, { location_id: v })}
                      />
                    </td>
                  )}
                  <td>
                    <div className="qcell">
                      <MoneyInput size="sm" decimals={4} value={r.qty} ariaLabel={`Qty lot ${i + 1}`} onChange={(v) => set(r.key, { qty: v })} />
                      <span className="qu">{uomLabel}</span>
                    </div>
                    {t && units(r.qty) > room && (
                      <span className="fulltag" style={{ display: "block", color: "var(--bad)" }}>
                        melebihi yang bisa kembali
                      </span>
                    )}
                  </td>
                  <td>
                    <button className="iact del" title="Hapus lot" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                      <Icon name="trash" size={13} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 10 }}>
        <button className="btn sm" disabled={!freeLots} onClick={() => setRows((rs) => [...rs, blank(rest > 0 ? String(rest / 10_000) : "")])}>
          <Icon name="plus" size={13} /> Tambah Lot
        </button>
      </div>
    </Dialog>
  );
}
