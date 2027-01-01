"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { DocumentHeader } from "@/components/ui/document-header";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { JournalReference } from "@/components/ui/journal-reference";
import { MoneyInput } from "@/components/ui/money-input";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { useToast } from "@/components/ui/toast";
import { CostBillActions } from "./cost-bill-actions";
import { createCostBillAction, updateCostBillAction } from "@/app/actions/production-cost-bill";
import {
  COST_BILL_PATH,
  COST_BILL_PAYMENT_BADGE,
  COST_BILL_PAYMENT_TEXT,
  COST_BILL_STATUS_BADGE,
  COST_BILL_STATUS_TEXT,
  COST_BILL_TRANSITIONS,
  availableCostBillActions,
  costBillPayment,
  type CostBillAbilities,
} from "@/lib/erp/production-cost-bill-workflow";
import type { CostBillInput, CostBillOptions, CostBillView } from "@/lib/erp/production-cost-bill";
import { formatDate, formatMoney, todayIso } from "@/lib/format";

/**
 * A Tagihan Biaya in all three modes (R9), in the shape of Tagihan Lain-lain
 * (P439): header → tab → total. A line picks a Jenis Biaya and never shows an
 * account; the journal is on the Posting confirmation and in Referensi.
 */

type Line = { cost_type_id: number | null; amount: string; note: string };

const money = (n: number) => formatMoney(n, "IDR");
const blankLine: Line = { cost_type_id: null, amount: "", note: "" };

export function CostBillForm({
  mode,
  bill,
  options,
  can,
  payments = [],
}: {
  mode: "new" | "edit" | "view";
  bill: CostBillView | null;
  options: CostBillOptions;
  can: CostBillAbilities;
  payments?: { id: number; txNo: string }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";

  const [h, setH] = useState<CostBillInput>(() =>
    bill
      ? {
          bill_date: bill.billDate,
          partner_id: bill.partnerId,
          supplier_ref: bill.supplierRef ?? "",
          due_date: bill.dueDate ?? "",
          description: bill.description,
          note: bill.note ?? "",
        }
      : { bill_date: todayIso(), partner_id: null, supplier_ref: "", due_date: "", description: "", note: "" }
  );
  const [lines, setLines] = useState<Line[]>(() =>
    bill ? bill.lines.map((l) => ({ cost_type_id: l.costTypeId, amount: String(l.amount), note: l.note ?? "" })) : [blankLine]
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const status = bill?.status ?? "Draft";
  const total = lines.reduce((a, l) => a + (Number(l.amount) || 0), 0);
  const next = firstStep(availableCostBillActions("Draft", can), COST_BILL_TRANSITIONS);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const rest = { ...e };
      for (const n of names) delete rest[n];
      return rest;
    });
  };
  const set = <K extends keyof CostBillInput>(key: K, v: CostBillInput[K]) => {
    setH((x) => ({ ...x, [key]: v }));
    // A number already recorded is that supplier's, so either field clears it.
    touch(key, ...(key === "partner_id" ? ["supplier_ref"] : []));
  };
  const setLine = (i: number, patch: Partial<Line>, ...names: string[]) => {
    setLines((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    touch("_lines", ...names.map((n) => `lines.${i}.${n}`));
  };

  async function onSave(step?: string) {
    setSaving(true);
    const result = mode === "edit" ? await updateCostBillAction(bill!.id, h, lines) : await createCostBillAction(h, lines);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Tagihan Biaya disimpan", `${result.billNo} · Draft`, "ok");
    router.push(withStep(`${COST_BILL_PATH}/${result.id}`, step));
  }

  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const opt = <div className="ro nil opt">tidak diisi</div>;
  const pay = bill ? costBillPayment(bill.total, bill.paid) : null;

  const header = (
    <div className="card">
      <FormBody>
        <FormSection title="Tagihan">
          <FormRow>
            <Field label="Supplier" span={6} required={editing} error={errors.partner_id}>
              {editing ? (
                <Combobox
                  value={Number(h.partner_id) || null}
                  options={options.suppliers}
                  placeholder="Pilih Supplier…"
                  invalid={Boolean(errors.partner_id)}
                  onChange={(v) => set("partner_id", v)}
                />
              ) : bill?.partner ? (
                ro(
                  <>
                    <span className="lab">{bill.partner.label}</span>
                    <span>{bill.partner.name}</span>
                  </>
                )
              ) : (
                opt
              )}
            </Field>
            <Field label="Tanggal Tagihan" span={3} required={editing} error={errors.bill_date}>
              {editing ? <DateInput value={h.bill_date} invalid={Boolean(errors.bill_date)} onChange={(v) => set("bill_date", v)} /> : ro(formatDate(h.bill_date))}
            </Field>
            <Field label="Jatuh Tempo" span={3} error={errors.due_date}>
              {editing ? <DateInput value={h.due_date ?? ""} invalid={Boolean(errors.due_date)} onChange={(v) => set("due_date", v)} /> : h.due_date ? ro(formatDate(h.due_date)) : opt}
            </Field>
            <Field label="No. Tagihan Supplier" span={4} error={errors.supplier_ref}>
              {editing ? (
                <input className={`inp mono${errors.supplier_ref ? " bad" : ""}`} value={h.supplier_ref ?? ""} onChange={(e) => set("supplier_ref", e.target.value)} />
              ) : h.supplier_ref ? (
                ro(<span className="mono">{h.supplier_ref}</span>)
              ) : (
                opt
              )}
            </Field>
            <Field label="Uraian" span={8} required={editing} error={errors.description}>
              {editing ? (
                <input className={`inp${errors.description ? " bad" : ""}`} value={h.description} placeholder="mis. Listrik pabrik Oktober 2026" onChange={(e) => set("description", e.target.value)} />
              ) : (
                ro(h.description)
              )}
            </Field>
            {!editing && bill?.status === "Posted" && bill.isPayable && pay && (
              <Field label="Pembayaran" span={12}>
                {ro(
                  <>
                    <span className={`bdg ${COST_BILL_PAYMENT_BADGE[pay]}`}>
                      {COST_BILL_PAYMENT_TEXT[pay]}
                      {pay === "Partial" && ` · ${money(bill.paid)}`}
                    </span>
                    {payments.map((p) => (
                      <Link key={p.id} className="drl" href={`/finance/cash-bank/payment/${p.id}`}>
                        <span className="mono">{p.txNo}</span>
                      </Link>
                    ))}
                  </>
                )}
              </Field>
            )}
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea className="ta" rows={2} value={h.note ?? ""} onChange={(e) => set("note", e.target.value)} />
              ) : h.note ? (
                <div className="ro multi">{h.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        <JournalReference id={bill?.journal?.id} no={bill?.journal?.no} />
        {bill?.cancelReason && (
          <p className="fnote">
            <b>Dibatalkan:</b> {bill.cancelReason}
          </p>
        )}
      </FormBody>
    </div>
  );

  const lineCard = (
    <div className="card">
      {errors._lines && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>{errors._lines}</b>
          </div>
        </div>
      )}
      <div className="tw">
        <table className="grid ltab" style={{ minWidth: 640 }}>
          <thead>
            <tr>
              <th style={{ width: 34 }}>No</th>
              <th style={{ width: 260 }}>Jenis Biaya</th>
              <th>Keterangan</th>
              <th className="num" style={{ width: 170 }}>Nominal</th>
              {editing && <th style={{ width: 44 }} />}
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const errType = errors[`lines.${i}.cost_type_id`];
              const errAmt = errors[`lines.${i}.amount`];
              return (
                <tr key={i} className={errType || errAmt ? "overrow" : undefined}>
                  <td className="no">{i + 1}</td>
                  <td>
                    {editing ? (
                      <Combobox
                        size="sm"
                        value={l.cost_type_id}
                        options={options.costTypes.filter((t) => t.active || t.id === l.cost_type_id)}
                        placeholder="Pilih Jenis Biaya…"
                        emptyText="Belum ada Jenis Biaya. Buat di Produksi › Master Biaya."
                        invalid={Boolean(errType)}
                        onChange={(v) => setLine(i, { cost_type_id: v }, "cost_type_id")}
                      />
                    ) : (
                      <span className="idc">
                        <span className="lab">{bill?.lines[i]?.costTypeLabel}</span>
                        <span className="nm">{bill?.lines[i]?.costTypeName}</span>
                      </span>
                    )}
                    {errType && <span className="overtag">{errType}</span>}
                  </td>
                  <td>
                    {editing ? (
                      <input className="inp sm" value={l.note} aria-label={`Keterangan ${i + 1}`} onChange={(e) => setLine(i, { note: e.target.value })} />
                    ) : l.note ? (
                      <span className="d1">{l.note}</span>
                    ) : (
                      <span className="dash">—</span>
                    )}
                  </td>
                  <td className="num">
                    {editing ? (
                      <MoneyInput size="sm" value={l.amount} invalid={Boolean(errAmt)} ariaLabel={`Nominal ${i + 1}`} onChange={(v) => setLine(i, { amount: v }, "amount")} />
                    ) : (
                      <span className="mny">{money(Number(l.amount))}</span>
                    )}
                    {errAmt && <span className="overtag">{errAmt}</span>}
                  </td>
                  {editing && (
                    <td>
                      <button
                        type="button"
                        className="iact del"
                        title="Hapus baris"
                        disabled={lines.length === 1}
                        onClick={() => {
                          setLines((xs) => xs.filter((_, j) => j !== i));
                          setErrors({});
                          setDirty(true);
                        }}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && (
        <div className="cardfoot">
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setLines((xs) => [...xs, blankLine]);
              setDirty(true);
            }}
          >
            <Icon name="plus" size={14} /> Tambah Baris
          </button>
        </div>
      )}
    </div>
  );

  const totalBox = (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="cardfoot multi" style={{ borderTop: 0 }}>
        <div className="impact">
          <div className="ttl">Nilai Tagihan</div>
          <div className="ir tot">
            <span>Total Tagihan</span>
            <b>{money(total)}</b>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Produksi"
        trail={[{ label: "Tagihan Biaya", href: COST_BILL_PATH }]}
        icon="file"
        number={bill?.billNo}
        placeholder="Tagihan Biaya Baru"
        status={status}
        statusLabel={{ text: COST_BILL_STATUS_TEXT[status], tone: COST_BILL_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={bill ? `${COST_BILL_PATH}/${bill.id}` : COST_BILL_PATH} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <CostBillActions id={bill!.id} subject={`${bill!.billNo} – ${money(bill!.total)}`} status={status} can={can} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {header}
          <FormTabs tabs={[{ key: "lines", label: "Biaya", icon: "coin", count: lines.length, bad: tabHasError(errors, "_lines", "lines."), content: lineCard }]} foot={totalBox} />
        </div>
      </div>
    </>
  );
}
