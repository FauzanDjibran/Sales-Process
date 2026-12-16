"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import type { StockAdjustmentOptions, StockChoices } from "@/lib/erp/stock-adjustment";
import { formatQty } from "@/lib/format";

type Choice = StockChoices["rows"][number];
const qtyText = formatQty;

/** One bucket: lot · location · status. */
export const placeKey = (l: { tracking_no: string; location_id: number | null; stock_status_id: number }) => `${l.tracking_no}|${l.location_id ?? 0}|${l.stock_status_id}`;

/** Shared with QC Inspection (P391). The warehouse's stock with qty > 0, to tick what is corrected; a search narrows by item or lot. */
export function StockAdjustmentPicker({
  choices,
  current,
  itemById,
  statusName,
  onApply,
  onClose,
  subtitle = "Stok yang masih ada di gudang ini; centang yang qty-nya akan disesuaikan",
  pickedHint = "Qty Baru diisi di baris",
  emptyHint = "Stock Adjustment hanya mengoreksi stok yang ada.",
}: {
  choices: StockChoices;
  current: Set<string>;
  itemById: Map<number, StockAdjustmentOptions["items"][number]>;
  statusName: (id: number) => string;
  onApply: (picked: Choice[]) => void;
  onClose: () => void;
  subtitle?: string;
  pickedHint?: string;
  emptyHint?: string;
}) {
  const [on, setOn] = useState<Set<string>>(() => new Set(choices.rows.map(placeKey).filter((k) => current.has(k))));
  const [q, setQ] = useState("");
  const locationOf = (id: number | null) => choices.locations.find((x) => x.id === id)?.label ?? "";
  const needle = q.trim().toLowerCase();
  const shown = choices.rows.filter((c) => {
    if (!needle) return true;
    const item = itemById.get(c.item_id);
    return [item?.label, item?.name, c.tracking_no, locationOf(c.location_id)].join(" ").toLowerCase().includes(needle);
  });
  const toggle = (k: string, v: boolean) =>
    setOn((x) => {
      const next = new Set(x);
      if (v) next.add(k);
      else next.delete(k);
      return next;
    });

  return (
    <Dialog
      open
      icon="layers"
      title="Pilih Stok"
      subtitle={subtitle}
      width={860}
      onClose={onClose}
      headExtra={<input className="inp sm" value={q} placeholder="Cari barang atau lot…" aria-label="Cari stok" onChange={(e) => setQ(e.target.value)} />}
      foot={
        <>
          <span className="fnote">{on.size ? `${on.size} stok dipilih · ${pickedHint}` : "Centang stoknya."}</span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button className="btn primary" onClick={() => onApply(choices.rows.filter((c) => on.has(placeKey(c))))}>
            <Icon name="check" size={15} /> Terapkan
          </button>
        </>
      }
    >
      {choices.rows.length ? (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th className="pick" />
                <th>Barang</th>
                <th style={{ width: 170 }}>Lot</th>
                <th style={{ width: 170 }}>Tempat</th>
                <th className="num" style={{ width: 130 }}>
                  Qty
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const k = placeKey(c);
                const v = on.has(k);
                const item = itemById.get(c.item_id);
                return (
                  <tr key={k} className={v ? "clk" : "clk unpicked"} onClick={() => toggle(k, !v)}>
                    <td className="pick">
                      <input type="checkbox" checked={v} aria-label={`Pilih ${c.tracking_no}`} onClick={(e) => e.stopPropagation()} onChange={(e) => toggle(k, e.target.checked)} />
                    </td>
                    <td>
                      <span className="idc">
                        <span className="lab">{item?.label}</span>
                        <span className="nm">{item?.name}</span>
                      </span>
                    </td>
                    <td>
                      <span className="mono">{c.tracking_no}</span>
                    </td>
                    <td>{[locationOf(c.location_id), statusName(c.stock_status_id)].filter(Boolean).join(" · ")}</td>
                    <td className="num">
                      <span className="mny">
                        {qtyText(c.book_qty)} {item?.uomLabel}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty sm">
          <h4>Gudang ini tidak punya stok</h4>
          <p>{emptyHint}</p>
        </div>
      )}
    </Dialog>
  );
}
