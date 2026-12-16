"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormBody, FormRow } from "@/components/ui/form";
import { MoneyInput } from "@/components/ui/money-input";
import { PercentInput } from "@/components/ui/percent-input";
import { advancePlanProblems, type AdvancePlanInput } from "@/lib/erp/po-advance-plan";
import { computeAdvance, type AdvanceAmountType, type AdvanceBasis, type PpnRates } from "@/lib/erp/sales-tax";
import { ADVANCE_STATUS_BADGE, ADVANCE_STATUS_TEXT, type AdvanceStatus } from "@/lib/erp/ar-advance-workflow";
import { formatDate, formatMoney, formatPct } from "@/lib/format";

/**
 * The Purchase Order's *Uang Muka* tab (P388, PO-Advance-Tab-Plan.md): one
 * planned bill (more are made in the Uang Muka menu), changed in a dialog and written by the
 * order's own Simpan (P38). Each row previews its figures with `computeAdvance`,
 * as the bill will; Setujui makes each row a Draft Uang Muka Pembelian, which
 * the row then links to.
 */

export type PlanRow = AdvancePlanInput & { advanceId?: number | null };
export type PlanBill = { id: number; advanceNo: string; status: AdvanceStatus };

const blank = (date: string, description: string): PlanRow => ({
  amount_type: "Percent",
  amount_value: 0,
  planned_date: date,
  due_days: 7,
  description,
  note: "",
});

export function PurchaseOrderAdvanceTab({
  plans,
  onChange,
  editing,
  basis,
  rates,
  scale,
  currencyLabel,
  orderDate,
  defaultDescription,
  bills,
  error,
}: {
  plans: PlanRow[];
  onChange: (plans: PlanRow[]) => void;
  editing: boolean;
  basis: AdvanceBasis;
  rates: PpnRates | null;
  scale: number;
  currencyLabel: string;
  orderDate: string;
  defaultDescription: string;
  /** The bills the rows became, by id (view only). */
  bills: Map<number, PlanBill>;
  error?: string;
}) {
  const [open, setOpen] = useState<{ index: number | null; row: PlanRow } | null>(null);
  const money = (n: number) => formatMoney(n, currencyLabel);
  const problems = advancePlanProblems(plans, basis, orderDate, scale);
  const figures = (r: PlanRow) => computeAdvance({ basis, type: r.amount_type as AdvanceAmountType, typed: Number(r.amount_value) || 0, rates, scale });

  const addButton = (
    <button className="btn sm" onClick={() => setOpen({ index: null, row: blank(orderDate, defaultDescription) })}>
      <Icon name="plus" size={14} /> Tambah Uang Muka
    </button>
  );

  return (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="wallet" size={15} />
        </span>
        <div className="ct">
          <h3>Rencana Uang Muka</h3>
          <p>Satu uang muka: saat Purchase Order disetujui menjadi Uang Muka Pembelian berstatus Draft untuk diterbitkan Finance. Uang muka berikutnya dibuat di menu Uang Muka Pembelian.</p>
        </div>
        {editing && plans.length === 0 && addButton}
      </div>
      {error && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>{error}</b>
          </div>
        </div>
      )}
      {plans.length === 0 ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="wallet" size={18} />
          </div>
          <h4>Tanpa uang muka</h4>
          <p>Kosongkan bila supplier tidak meminta uang muka.</p>
          {editing && <div className="cta">{addButton}</div>}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 900 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th style={{ width: 120 }}>Rencana Tagihan</th>
                <th style={{ width: 100 }}>Jatuh Tempo</th>
                <th>Uraian</th>
                <th className="num" style={{ width: 120 }}>Nilai</th>
                <th className="num" style={{ width: 120 }}>PPN</th>
                <th className="num" style={{ width: 130 }}>Total</th>
                <th style={{ width: editing ? 72 : 170 }}>{editing ? "" : "Uang Muka Pembelian"}</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((r, i) => {
                const f = figures(r);
                const bill = r.advanceId ? bills.get(r.advanceId) : undefined;
                return (
                  <tr key={i} className={editing && problems[i] ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td className="mono">{formatDate(r.planned_date)}</td>
                    <td>{r.due_days} hari</td>
                    <td>
                      {r.description}
                      {editing && problems[i] && <span className="overtag">{problems[i]}</span>}
                    </td>
                    <td className="num">
                      <span className="mny">{money(f.amount)}</span>
                      {r.amount_type === "Percent" && <span className="fulltag" style={{ display: "block" }}>{formatPct(Number(r.amount_value))}</span>}
                    </td>
                    <td className="num">
                      <span className="mny">{money(f.ppn)}</span>
                    </td>
                    <td className="num">
                      <span className="mny">{money(f.total)}</span>
                    </td>
                    <td>
                      {editing ? (
                        <>
                          <button className="iact" title="Ubah baris" onClick={() => setOpen({ index: i, row: { ...r } })}>
                            <Icon name="pen" size={14} />
                          </button>
                          <button className="iact del" title="Hapus baris" onClick={() => onChange(plans.filter((_, k) => k !== i))}>
                            <Icon name="trash" size={14} />
                          </button>
                        </>
                      ) : bill ? (
                        <>
                          <Link className="drl mono" href={`/finance/advance/purchase/${bill.id}`}>
                            {bill.advanceNo}
                          </Link>{" "}
                          <span className={`bdg ${ADVANCE_STATUS_BADGE[bill.status]}`}>{ADVANCE_STATUS_TEXT[bill.status]}</span>
                        </>
                      ) : (
                        <span className="fulltag">Dibuat saat disetujui</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <PlanDialog
          row={open.row}
          index={open.index}
          others={plans.filter((_, k) => k !== open.index)}
          basis={basis}
          rates={rates}
          scale={scale}
          currencyLabel={currencyLabel}
          orderDate={orderDate}
          onClose={() => setOpen(null)}
          onApply={(row) => {
            onChange(open.index === null ? [...plans, row] : plans.map((x, k) => (k === open.index ? row : x)));
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

function PlanDialog({
  row,
  index,
  others,
  basis,
  rates,
  scale,
  currencyLabel,
  orderDate,
  onClose,
  onApply,
}: {
  row: PlanRow;
  index: number | null;
  others: PlanRow[];
  basis: AdvanceBasis;
  rates: PpnRates | null;
  scale: number;
  currencyLabel: string;
  orderDate: string;
  onClose: () => void;
  onApply: (row: PlanRow) => void;
}) {
  const [r, setR] = useState(row);
  const [value, setValue] = useState(row.amount_value ? String(row.amount_value) : "");
  const [shown, setShown] = useState(false);
  const draft: PlanRow = { ...r, amount_value: Number(value) || 0 };
  // Checked in its place among the other rows, so the room left is the server's.
  const at = index ?? others.length;
  const all = [...others.slice(0, at), draft, ...others.slice(at)];
  const problem = advancePlanProblems(all, basis, orderDate, scale)[at];
  const f = computeAdvance({ basis, type: draft.amount_type as AdvanceAmountType, typed: draft.amount_value, rates, scale });
  const money = (n: number) => formatMoney(n, currencyLabel);
  const label = "Nilai Uang Muka";

  return (
    <Dialog
      open
      icon="wallet"
      title={index === null ? "Tambah Rencana Uang Muka" : `Ubah Rencana Uang Muka ${index + 1}`}
      subtitle={`Nilai dalam ${basis.taxable && basis.mode === "Include" ? "Include PPN" : "DPP"} Purchase Order`}
      width={640}
      onClose={onClose}
      foot={
        <>
          <span className="fnote">{shown && problem ? <b>{problem}</b> : "Diperiksa lagi saat Simpan dan Ajukan."}</span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button
            className="btn primary"
            onClick={() => {
              setShown(true);
              if (!problem) onApply(draft);
            }}
          >
            Terapkan
          </button>
        </>
      }
    >
      <FormBody>
        <FormRow>
          <Field label={label} span={6} required>
            <div className="dcell">
              <span className="dtog" role="group" aria-label="Cara mengisi nilai uang muka">
                {(["Percent", "Amount"] as AdvanceAmountType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={r.amount_type === t ? "on" : undefined}
                    onClick={() => {
                      if (r.amount_type === t) return;
                      setR((x) => ({ ...x, amount_type: t }));
                      setValue("");
                    }}
                  >
                    {t === "Percent" ? "%" : "Nominal"}
                  </button>
                ))}
              </span>
              {r.amount_type === "Percent" ? (
                <PercentInput value={value} ariaLabel={label} onChange={setValue} />
              ) : (
                <MoneyInput value={value} decimals={scale === 1 ? 0 : 2} currencyLabel={currencyLabel} ariaLabel={label} onChange={setValue} />
              )}
            </div>
          </Field>
          <Field label="Perkiraan Tagihan" span={6}>
            <div className="ro">
              <span className="mny">{money(f.total)}</span>
              {basis.taxable && <> · PPN {money(f.ppn)}</>}
            </div>
          </Field>
        </FormRow>
        <FormRow>
          <Field label="Rencana Tanggal Tagihan" span={6} required help="bila sudah lewat saat disetujui, dipakai tanggal Setujui">
            <DateInput value={r.planned_date} onChange={(v) => setR((x) => ({ ...x, planned_date: v }))} ariaLabel="Rencana Tanggal Tagihan" />
          </Field>
          <Field label="Jatuh Tempo (hari)" span={6} required help="setelah tanggal tagihan">
            <MoneyInput value={String(r.due_days)} decimals={0} ariaLabel="Jatuh Tempo (hari)" onChange={(v) => setR((x) => ({ ...x, due_days: Number(v) || 0 }))} />
          </Field>
        </FormRow>
        <FormRow>
          <Field label="Uraian" span={12} required help="tercetak pada tagihan">
            <input className="inp" value={r.description} autoComplete="off" onChange={(e) => setR((x) => ({ ...x, description: e.target.value }))} />
          </Field>
        </FormRow>
        <FormRow>
          <Field label="Catatan" span={12} help="opsional">
            <input className="inp" value={r.note} autoComplete="off" onChange={(e) => setR((x) => ({ ...x, note: e.target.value }))} />
          </Field>
        </FormRow>
      </FormBody>
    </Dialog>
  );
}
