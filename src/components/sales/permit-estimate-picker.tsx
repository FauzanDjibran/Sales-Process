"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import type { PermitRealizationSourceOption } from "@/lib/erp/permit-realization";
import { formatMoney } from "@/lib/format";

const money = (n: number) => formatMoney(n, "IDR");

/** The Pengajuan's estimate lines; one already realised by a live Realisasi is shown but cannot be ticked (RZ8). */
export function EstimatePicker({
  source,
  onLines,
  onApply,
  onClose,
}: {
  source: PermitRealizationSourceOption;
  onLines: Set<number | null>;
  onApply: (ids: number[]) => void;
  onClose: () => void;
}) {
  const [on, setOn] = useState<Set<number>>(new Set());
  const toggle = (id: number) =>
    setOn((x) => {
      const next = new Set(x);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <Dialog
      open
      icon="clip"
      title="Pilih dari Pengajuan"
      subtitle={`${source.requestNo} — perizinan yang sudah dikerjakan; harga estimasi menjadi harga realisasi awal`}
      width={720}
      onClose={onClose}
      foot={
        <>
          <span className="fnote">{on.size ? `${on.size} perizinan dipilih` : "Centang perizinan yang sudah dikerjakan."}</span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button className="btn primary" disabled={!on.size} onClick={() => onApply([...on])}>
            <Icon name="plus" size={15} /> Tambah ke Dokumen
          </button>
        </>
      }
    >
      <div className="tw">
        <table className="grid ltab" style={{ minWidth: 600 }}>
          <thead>
            <tr>
              <th className="pick" />
              <th>Perizinan</th>
              <th>Uraian</th>
              <th className="num" style={{ width: 140 }}>
                Estimasi
              </th>
            </tr>
          </thead>
          <tbody>
            {source.lines.map((l) => {
              const holder = source.takenLines[l.id] ?? (onLines.has(l.id) ? "dokumen ini" : null);
              const v = on.has(l.id);
              return (
                <tr key={l.id} className={holder ? "unpicked" : v ? "clk" : "clk unpicked"} onClick={holder ? undefined : () => toggle(l.id)}>
                  <td className="pick">
                    <input
                      type="checkbox"
                      checked={v || Boolean(holder)}
                      disabled={Boolean(holder)}
                      aria-label={`Pilih ${l.permitLabel}`}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggle(l.id)}
                    />
                  </td>
                  <td>
                    <span className="idc">
                      <span className="lab">{l.permitLabel}</span>
                      <span className="nm">
                        {l.permitName} {holder && <span className="bdg t-slate">di {holder}</span>}
                      </span>
                    </span>
                  </td>
                  <td>{l.description}</td>
                  <td className="num">
                    <span className="mny">{money(l.estimatePrice)}</span>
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
