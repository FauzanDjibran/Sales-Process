"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { Amount } from "@/components/ui/amount";
import { Dialog } from "@/components/ui/dialog";
import type { StockRevaluationItem } from "@/lib/erp/stock-revaluation";
import { formatNumber } from "@/lib/format";

const qtyText = (n: number) => formatNumber(n, n % 1 ? 4 : 0);

/** Items whose pool holds stock (Q > 0), to tick those whose value is corrected; a search narrows by code or name. */
export function StockRevaluationPicker({ items, current, onApply, onClose }: { items: StockRevaluationItem[]; current: Set<number>; onApply: (ids: number[]) => void; onClose: () => void }) {
  const held = items.filter((i) => i.qty > 0);
  const [on, setOn] = useState<Set<number>>(() => new Set(held.map((i) => i.id).filter((id) => current.has(id))));
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = held.filter((i) => !needle || `${i.label} ${i.name}`.toLowerCase().includes(needle));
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
      icon="scale"
      title="Pilih Barang"
      subtitle="Barang yang masih ada stoknya; centang yang nilainya akan disesuaikan"
      width={820}
      onClose={onClose}
      headExtra={<input className="inp sm" value={q} placeholder="Cari barang…" aria-label="Cari barang" onChange={(e) => setQ(e.target.value)} />}
      foot={
        <>
          <span className="fnote">{on.size ? `${on.size} barang dipilih · Nilai Baru diisi di baris` : "Centang barang yang akan disesuaikan."}</span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button className="btn primary" onClick={() => onApply(held.filter((i) => on.has(i.id)).map((i) => i.id))}>
            <Icon name="check" size={15} /> Terapkan
          </button>
        </>
      }
    >
      {held.length ? (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th className="pick" />
                <th>Barang</th>
                <th className="num" style={{ width: 130 }}>
                  Qty Stok
                </th>
                <th className="num" style={{ width: 150 }}>
                  Nilai
                </th>
                <th className="num" style={{ width: 120 }}>
                  Rata-rata
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => {
                const v = on.has(i.id);
                return (
                  <tr key={i.id} className={v ? "clk" : "clk unpicked"} onClick={() => toggle(i.id, !v)}>
                    <td className="pick">
                      <input type="checkbox" checked={v} aria-label={`Pilih ${i.label}`} onClick={(e) => e.stopPropagation()} onChange={(e) => toggle(i.id, e.target.checked)} />
                    </td>
                    <td>
                      <span className="idc">
                        <span className="lab">{i.label}</span>
                        <span className="nm">{i.name}</span>
                      </span>
                    </td>
                    <td className="num">
                      {qtyText(i.qty)} {i.uomLabel}
                    </td>
                    <td className="num">
                      <Amount value={i.value} />
                    </td>
                    <td className="num">{formatNumber(i.value / i.qty, 2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty sm">
          <h4>Tidak ada barang yang punya stok</h4>
          <p>Stock Revaluation hanya mengoreksi nilai barang yang masih ada.</p>
        </div>
      )}
    </Dialog>
  );
}
