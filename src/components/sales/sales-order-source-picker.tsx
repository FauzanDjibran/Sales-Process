"use client";

import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import type { AdvanceStanding } from "@/lib/erp/ar-advance";

export const ADVANCE_STANDING: Record<AdvanceStanding, { text: string; tone: string }> = {
  none: { text: "Tanpa UM", tone: "t-slate" },
  unpaid: { text: "Belum Lunas", tone: "t-warn" },
  paid: { text: "Lunas", tone: "t-ok" },
};

type Row = { id: number; orderNo: string; customerLabel: string; customerName: string };

/**
 * The Open PO Customers a Sales Order may be drawn from, each with where its
 * Uang Muka stands — information only: an unpaid advance never stops the
 * Sales Order (P360). A click picks the row.
 */
export function SalesOrderSourcePicker({
  orders,
  standing,
  onPick,
  onClose,
}: {
  orders: Row[];
  standing: Record<number, AdvanceStanding>;
  onPick: (id: number) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const rows = needle
    ? orders.filter((o) => `${o.orderNo} ${o.customerLabel} ${o.customerName}`.toLowerCase().includes(needle))
    : orders;

  return (
    <Dialog
      open
      icon="box"
      title="Pilih PO Customer"
      subtitle="hanya PO Customer berstatus Open"
      width={720}
      onClose={onClose}
      headExtra={<input className="inp sm" value={q} placeholder="Cari nomor atau customer…" aria-label="Cari PO Customer" onChange={(e) => setQ(e.target.value)} />}
      foot={
        <button className="btn" onClick={onClose}>
          Batal
        </button>
      }
    >
      {rows.length === 0 ? (
        <div className="empty sm">
          <p>{orders.length ? "Tidak ada PO Customer yang cocok." : "Belum ada PO Customer berstatus Open."}</p>
        </div>
      ) : (
      <div className="tw">
        <table className="grid ltab" style={{ minWidth: 560 }}>
          <thead>
            <tr>
              <th style={{ width: 190 }}>No. PO Customer</th>
              <th>Customer</th>
              <th style={{ width: 130 }}>Uang Muka</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => {
                const s = ADVANCE_STANDING[standing[o.id] ?? "none"];
                return (
                  <tr key={o.id} className="clk" onClick={() => onPick(o.id)}>
                    <td className="mono">{o.orderNo}</td>
                    <td>
                      <span className="lab">{o.customerLabel}</span> {o.customerName}
                    </td>
                    <td>
                      <span className={`bdg ${s.tone}`}>{s.text}</span>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      )}
    </Dialog>
  );
}
