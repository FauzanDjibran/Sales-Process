"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import { DECISION_SIDE, type DecisionSide } from "@/components/sales/return-decision-side";
import type { DecisionReceipt, DecisionReceiptLine } from "@/lib/erp/return-decision";
import { formatQty } from "@/lib/format";

/**
 * The billed goods of the chosen return note, to tick the ones this
 * Keputusan Retur settles (P413). A line with nothing left is shown but cannot
 * be ticked; one already on the page stays ticked and keeps its rows.
 */
export function ReturnDecisionLinePicker({
  receipt,
  current,
  onApply,
  onClose,
  side = "sales",
}: {
  receipt: DecisionReceipt;
  current: number[];
  onApply: (ids: number[]) => void;
  onClose: () => void;
  side?: DecisionSide;
}) {
  const [on, setOn] = useState<Set<number>>(() => new Set(current));
  const leftOf = (l: DecisionReceiptLine) => Math.max(0, l.received - l.held);
  const pickable = receipt.lines.filter((l) => leftOf(l) > 0 || on.has(l.id));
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
      title="Pilih Barang Retur"
      subtitle={`${receipt.rnNo} · ${DECISION_SIDE[side].pickSubtitle}`}
      width={820}
      onClose={onClose}
      foot={
        <>
          <span className="fnote">{on.size ? `${on.size} barang dipilih` : "Centang barang yang akan diputuskan."}</span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button className="btn primary" onClick={() => onApply(receipt.lines.filter((l) => on.has(l.id)).map((l) => l.id))}>
            <Icon name="check" size={15} /> Terapkan
          </button>
        </>
      }
    >
      <div className="tw">
        <table className="grid ltab" style={{ minWidth: 760 }}>
          <thead>
            <tr>
              <th className="pick">
                <input
                  type="checkbox"
                  checked={allOn}
                  aria-label="Pilih semua"
                  onChange={(e) => setOn(new Set(e.target.checked ? pickable.map((l) => l.id) : []))}
                />
              </th>
              <th>Barang</th>
              <th className="num" style={{ width: 130 }}>
                {DECISION_SIDE[side].moved}
              </th>
              <th className="num" style={{ width: 150 }}>
                Sudah Diputuskan
              </th>
              <th className="num" style={{ width: 130 }}>
                Sisa
              </th>
            </tr>
          </thead>
          <tbody>
            {receipt.lines.map((l) => {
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
                      aria-label={`Pilih ${l.itemLabel} dari ${l.deliveryNoteNo}`}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => toggle(l.id, e.target.checked)}
                    />
                  </td>
                  <td>
                    <span className="idc">
                      <span className="lab">{l.itemLabel}</span>
                      <span className="nm">
                        {l.itemName} · {l.deliveryNoteNo}
                      </span>
                    </span>
                  </td>
                  <td className="num">
                    <span className="mny">
                      {formatQty(l.received)} {l.uomLabel}
                    </span>
                  </td>
                  <td className="num">
                    {l.held ? (
                      <span className="mny">
                        {formatQty(l.held)} {l.uomLabel}
                      </span>
                    ) : (
                      <span className="dash">—</span>
                    )}
                  </td>
                  <td className="num">
                    {left > 0 ? (
                      <span className="mny">
                        {formatQty(left)} {l.uomLabel}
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
