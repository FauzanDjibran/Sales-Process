"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import { formatDate, formatMoney } from "@/lib/format";
import type { BillableRealization } from "@/lib/erp/permit-realization";

/** *Pilih Realisasi* (P397 RZ15): the issued Realisasi of the Pengajuan no other live invoice bills. */
export function PermitRealizationPicker({
  realizations,
  current,
  orderNo,
  onApply,
  onClose,
}: {
  realizations: BillableRealization[];
  current: number[];
  orderNo: string;
  onApply: (ids: number[]) => void;
  onClose: () => void;
}) {
  const [on, setOn] = useState<Set<number>>(() => new Set(current));
  const flip = (id: number) =>
    setOn((x) => {
      const n = new Set(x);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const dpp = realizations.filter((r) => on.has(r.id)).reduce((a, r) => a + r.dpp, 0);

  return (
    <Dialog
      open
      icon="clip"
      title="Pilih Realisasi"
      subtitle={`${orderNo} · Realisasi yang diterbitkan dan belum ditagih`}
      width={720}
      onClose={onClose}
      foot={
        <>
          <span className="fnote">{on.size ? `${on.size} realisasi · DPP ${formatMoney(dpp, "IDR")}` : "Centang realisasi yang ditagih."}</span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button className="btn primary" onClick={() => onApply(realizations.filter((r) => on.has(r.id)).map((r) => r.id))}>
            <Icon name="check" size={15} /> Terapkan
          </button>
        </>
      }
    >
      {realizations.length === 0 ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="clip" size={18} />
          </div>
          <h4>Belum ada realisasi untuk ditagih</h4>
          <p>Invoice Perizinan menagih Realisasi Perizinan yang sudah diterbitkan.</p>
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 600 }}>
            <thead>
              <tr>
                <th className="pick" />
                <th>Realisasi</th>
                <th style={{ width: 130 }}>Tanggal</th>
                <th className="num" style={{ width: 160 }}>DPP</th>
                <th className="num" style={{ width: 160 }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {realizations.map((r) => (
                <tr key={r.id} className={on.has(r.id) ? "clk" : "clk unpicked"} onClick={() => flip(r.id)}>
                  <td className="pick">
                    <input type="checkbox" checked={on.has(r.id)} aria-label={`Pilih ${r.realizationNo}`} onChange={() => flip(r.id)} onClick={(e) => e.stopPropagation()} />
                  </td>
                  <td>
                    <span className="lab">{r.realizationNo}</span>
                  </td>
                  <td>{formatDate(r.date)}</td>
                  <td className="num">
                    <span className="mny">{formatMoney(r.dpp, "IDR")}</span>
                  </td>
                  <td className="num">
                    <span className="mny">{formatMoney(r.total, "IDR")}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
