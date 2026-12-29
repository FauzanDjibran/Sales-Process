"use client";

import { useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icon";
import { Combobox } from "@/components/ui/combobox";
import { MoneyInput } from "@/components/ui/money-input";
import { qtyText } from "@/components/production/execution-parts";
import type { JobChoice } from "@/components/production/job-picker";

/**
 * The one way a production document takes goods (`Workspace-Unit-Plan-r11.md`
 * U3, the artifact's `bar()`): pick or scan a No. Job / No. Stok in the
 * dropdown, type the qty when the goods may be taken in part, then Tambah
 * (Enter in the qty does the same). A Job is always taken whole, so it asks
 * no qty. Every form — Grading, Assign, QC Check, Kirim, Cabut, Job
 * Order — fills itself through this bar.
 */
export function InputBar({
  choices,
  onAdd,
  partial = () => false,
  label = "No. Job / No. Stok",
  emptyText = "Tidak ada lagi yang menunggu.",
  extra,
}: {
  choices: JobChoice[];
  /** `qty` only for a choice that may be taken in part; null means all of it. */
  onAdd: (key: string, qty: number | null) => void;
  /** Whether a choice may be taken in part (goods without a Job, where the document allows it). */
  partial?: (c: JobChoice) => boolean;
  label?: string;
  emptyText?: string;
  /** A control the row also needs before Tambah, e.g. a Single Cabut's karyawan, kept between adds. */
  extra?: ReactNode;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [qty, setQty] = useState("");
  const [error, setError] = useState("");
  // After a pick the next key goes where it belongs, so a scanner's Enter adds the row (U3).
  const qtyBox = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const cur = picked ? choices[picked - 1] : undefined;
  const part = cur ? partial(cur) : false;
  const options = choices.map((c, i) => ({
    id: i + 1,
    label: c.jobNo ?? c.lotNo,
    name: [c.jobNo ? `${c.count} No. Stok` : c.itemName, `${qtyText(c.qty)}${c.uomLabel ? ` ${c.uomLabel}` : ""}`, c.partaiNo].filter(Boolean).join(" · "),
    active: true,
  }));

  function add() {
    if (!cur) return;
    let taken: number | null = null;
    if (part && qty !== "") {
      taken = Number(qty);
      if (!(taken > 0) || taken > cur.qty) return setError(`Isi qty lebih dari 0, paling banyak ${qtyText(cur.qty)}.`);
      if (taken === cur.qty) taken = null;
    }
    onAdd(cur.key, taken);
    setPicked(null);
    setQty("");
    setError("");
  }

  return (
    <form
      className="toolbar"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <div style={{ width: 340 }}>
        <Combobox
          size="sm"
          value={picked}
          options={options}
          placeholder={choices.length ? `Pilih atau scan ${label}…` : "Tidak ada yang tersedia"}
          emptyText={emptyText}
          disabled={!choices.length}
          onChange={(v) => {
            setPicked(v);
            setQty("");
            setError("");
            const c = v ? choices[v - 1] : undefined;
            setTimeout(() => (c && partial(c) ? qtyBox.current?.querySelector("input") : addButton.current)?.focus(), 0);
          }}
        />
      </div>
      {part && (
        <div style={{ width: 160 }} ref={qtyBox}>
          <MoneyInput size="sm" decimals={4} value={qty} placeholder={qtyText(cur!.qty)} ariaLabel="Qty diambil" onChange={setQty} />
        </div>
      )}
      {extra}
      <button ref={addButton} type="submit" className="btn sm primary" disabled={!cur}>
        <Icon name="plus" size={14} /> Tambah
      </button>
      <span className="uw-hint">{error || (part ? "Qty kosong = ambil semua; Enter = Tambah." : `${choices.length} tersedia.${choices.some((c) => c.jobNo) ? " Job diambil utuh." : ""}`)}</span>
    </form>
  );
}
