"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import type { LotOption } from "@/lib/erp/inventory";
import type { StockIssueItem } from "@/lib/erp/stock-issue";
import { formatQty } from "@/lib/format";

/** One stock the warehouse holds: an item's lot in a location. */
export type StockChoice = LotOption & { itemId: number };

/** The warehouse's stock, to tick what leaves; a search narrows by item, lot or location. */
export function StockIssuePicker({
  choices,
  current,
  itemById,
  onApply,
  onClose,
}: {
  choices: StockChoice[];
  current: Set<string>;
  itemById: Map<number, StockIssueItem>;
  onApply: (picked: StockChoice[]) => void;
  onClose: () => void;
}) {
  const keyOf = (c: StockChoice) => `${c.itemId}|${c.key}`;
  const [on, setOn] = useState<Set<string>>(() => new Set(choices.map(keyOf).filter((k) => current.has(k))));
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = choices.filter((c) => {
    if (!needle) return true;
    const item = itemById.get(c.itemId);
    return [item?.label, item?.name, c.lotNo, c.locationLabel].join(" ").toLowerCase().includes(needle);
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
      subtitle="Stok tersedia di gudang ini; centang yang akan keluar"
      width={900}
      onClose={onClose}
      headExtra={<input className="inp sm" value={q} placeholder="Cari barang, No. Stok atau lokasi…" aria-label="Cari stok" onChange={(e) => setQ(e.target.value)} />}
      foot={
        <>
          <span className="fnote">{on.size ? `${on.size} stok dipilih · Qty diisi di baris` : "Centang stok yang akan keluar."}</span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button className="btn primary" onClick={() => onApply(choices.filter((c) => on.has(keyOf(c))))}>
            <Icon name="check" size={15} /> Terapkan
          </button>
        </>
      }
    >
      {choices.length ? (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 800 }}>
            <thead>
              <tr>
                <th className="pick" />
                <th>Barang</th>
                <th style={{ width: 180 }}>No. Stok</th>
                <th style={{ width: 150 }}>Lokasi</th>
                <th className="num" style={{ width: 130 }}>
                  Tersedia
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const k = keyOf(c);
                const v = on.has(k);
                const item = itemById.get(c.itemId);
                return (
                  <tr key={k} className={v ? "clk" : "clk unpicked"} onClick={() => toggle(k, !v)}>
                    <td className="pick">
                      <input type="checkbox" checked={v} aria-label={`Pilih ${c.lotNo}`} onClick={(e) => e.stopPropagation()} onChange={(e) => toggle(k, e.target.checked)} />
                    </td>
                    <td>
                      <span className="idc">
                        <span className="lab">{item?.label}</span>
                        <span className="nm">{item?.name}</span>
                      </span>
                    </td>
                    <td>
                      <span className="mono">{c.lotNo}</span>
                    </td>
                    <td>{c.locationLabel ?? <span className="dash">—</span>}</td>
                    <td className="num">
                      <span className="mny">{formatQty(c.available)}</span> {item?.uomLabel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty sm">
          <h4>Gudang ini tidak punya stok tersedia</h4>
          <p>Hanya Barang dengan Kelola Stok yang dapat keluar.</p>
        </div>
      )}
    </Dialog>
  );
}
