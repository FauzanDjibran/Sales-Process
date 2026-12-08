"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import { formatQty } from "@/lib/format";

const qtyText = formatQty;

/** A source line as the picker shows it; `base` when its unit is not the item's base unit. */
export type PickerLine = { id: number; itemLabel: string; itemName: string; qty: number; uomLabel: string; held: number; base?: { qty: number; uomLabel: string } };

/**
 * The source's lines, to tick the ones this Receipt Note receives (B18, P373
 * RP3) — a Purchase Order's or a Sales Return's: its quantity, what other notes
 * hold (posted or Draft) and what is left. A line with nothing left is shown
 * but cannot be ticked.
 */
export function ReceiptNoteLinePicker({
  lines,
  current,
  orderNo,
  sourceNoun = "Purchase Order",
  qtyLabel = "Qty PO",
  onApply,
  onClose,
}: {
  lines: PickerLine[];
  current: number[];
  orderNo: string;
  /** The source, as its title and quantity column name it. */
  sourceNoun?: string;
  qtyLabel?: string;
  onApply: (ids: number[]) => void;
  onClose: () => void;
}) {
  const [on, setOn] = useState<Set<number>>(() => new Set(current));
  const leftOf = (l: PickerLine) => Math.max(0, l.qty - l.held);
  const pickable = lines.filter((l) => leftOf(l) > 0 || on.has(l.id));
  const allOn = pickable.length > 0 && pickable.every((l) => on.has(l.id));
  const toggle = (id: number, v: boolean) =>
    setOn((x) => {
      const next = new Set(x);
      if (v) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <Dialog
      open
      icon="box"
      title={`Pilih dari ${sourceNoun}`}
      subtitle={`${orderNo} · centang baris yang diterima`}
      width={760}
      onClose={onClose}
      foot={
        <>
          <span className="fnote">{on.size ? `${on.size} baris dipilih · Qty diisi di baris` : "Centang baris yang diterima."}</span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button className="btn primary" onClick={() => onApply(lines.filter((l) => on.has(l.id)).map((l) => l.id))}>
            <Icon name="check" size={15} /> Terapkan
          </button>
        </>
      }
    >
      <div className="tw">
        <table className="grid ltab" style={{ minWidth: 640 }}>
          <thead>
            <tr>
              <th className="pick">
                <input type="checkbox" checked={allOn} aria-label="Pilih semua" onChange={(e) => setOn(new Set(e.target.checked ? pickable.map((l) => l.id) : []))} />
              </th>
              <th>Barang / Jasa</th>
              <th className="num" style={{ width: 120 }}>{qtyLabel}</th>
              <th className="num" style={{ width: 120 }}>Sudah Diterima</th>
              <th className="num" style={{ width: 120 }}>Sisa</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const left = leftOf(l);
              const v = on.has(l.id);
              const can = left > 0 || v;
              return (
                <tr key={l.id} className={can ? (v ? "clk" : "clk unpicked") : "unpicked"} onClick={can ? () => toggle(l.id, !v) : undefined}>
                  <td className="pick">
                    <input
                      type="checkbox"
                      checked={v}
                      disabled={!can}
                      aria-label={`Pilih ${l.itemLabel}`}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => toggle(l.id, e.target.checked)}
                    />
                  </td>
                  <td>
                    <span className="idc">
                      <span className="lab">{l.itemLabel}</span>
                      <span className="nm">{l.itemName}</span>
                    </span>
                  </td>
                  <td className="num">
                    <span className="mny">
                      {qtyText(l.qty)} {l.uomLabel}
                    </span>
                    {l.base && (
                      <span className="fulltag" style={{ display: "block" }}>
                        = {qtyText(l.base.qty)} {l.base.uomLabel}
                      </span>
                    )}
                  </td>
                  <td className="num">{l.held ? <span className="mny">{qtyText(l.held)}</span> : <span className="dash">—</span>}</td>
                  <td className="num">
                    {left > 0 ? (
                      <span className="mny">
                        {qtyText(left)} {l.uomLabel}
                      </span>
                    ) : (
                      <span className="bdg s-mute">Habis</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}
