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
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { ReturnDecisionActions } from "@/components/sales/return-decision-actions";
import { ReturnDecisionLinePicker } from "@/components/sales/return-decision-line-picker";
import { createReturnDecisionAction, updateReturnDecisionAction } from "@/app/actions/return-decision";
import { createPurchaseReturnDecisionAction, updatePurchaseReturnDecisionAction } from "@/app/actions/purchase-return-decision";
import { DECISION_SIDE, type DecisionSide } from "@/components/sales/return-decision-side";
import {
  RETURN_DECISION_REASON_TEXT,
  RETURN_DECISION_STATUS_BADGE,
  RETURN_DECISION_STATUS_TEXT,
  RETURN_OUTCOMES,
  RETURN_OUTCOME_TEXT,
  availableReturnDecisionActions,
  outcomeShips,
  type ReturnDecisionAbilities,
  type ReturnOutcome,
} from "@/lib/erp/return-decision-workflow";
import type { DecisionReceipt, ReturnDecisionHeaderInput, ReturnDecisionLineInput, ReturnDecisionResult, ReturnDecisionView } from "@/lib/erp/return-decision";
import { formatDate, formatQty, todayIso } from "@/lib/format";
import { FormTabs, tabHasError, type FormTab } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";

/**
 * A Keputusan Retur in all three modes (P413, P418): one return Receipt Note,
 * and per item what becomes of the quantity that came back after billing. An
 * item takes one row per outcome; *Bagi* splits it. The delivery address is
 * asked only when goods leave for the customer. A return to a supplier (P423)
 * is the same form on its Delivery Note, through `side`.
 */

export type ReturnDecisionMode = "new" | "edit" | "view";

type LineState = { key: string; lineId: number; outcome: ReturnOutcome | ""; qty: string };

let seq = 0;
const newKey = () => `l${Date.now().toString(36)}${seq++}`;
const num = (v: string) => Number(v) || 0;
/** Quantities carry four decimals; adding them as numbers may not. */
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** Saves on the side it belongs to; the purchase side's fields are named after its Delivery Note. */
async function save(side: DecisionSide, id: number | null, header: ReturnDecisionHeaderInput, lines: ReturnDecisionLineInput[]): Promise<ReturnDecisionResult> {
  if (side === "sales") return id ? updateReturnDecisionAction(id, header, lines) : createReturnDecisionAction(header, lines);
  const head = { delivery_note_id: header.receipt_note_id, decision_date: header.decision_date, note: header.note };
  const rows = lines.map(({ receipt_note_line_id, ...l }) => ({ ...l, delivery_note_line_id: receipt_note_line_id }));
  const r = await (id ? updatePurchaseReturnDecisionAction(id, head, rows) : createPurchaseReturnDecisionAction(head, rows));
  return r.ok ? r : { ok: false, errors: Object.fromEntries(Object.entries(r.errors).map(([k, v]) => [k.replace("delivery_note", "receipt_note"), v])) };
}

export function ReturnDecisionForm({
  mode,
  doc,
  receipts,
  can,
  extraTabs = [],
  side = "sales",
}: {
  mode: ReturnDecisionMode;
  doc: ReturnDecisionView | null;
  receipts: DecisionReceipt[];
  can: ReturnDecisionAbilities;
  extraTabs?: FormTab[];
  side?: DecisionSide;
}) {
  const t = DECISION_SIDE[side];
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";

  const [header, setHeader] = useState<ReturnDecisionHeaderInput>(() =>
    doc ? { ...doc.header } : { receipt_note_id: null, decision_date: todayIso(), address_id: null, note: "" }
  );
  const [lines, setLines] = useState<LineState[]>(() =>
    (doc?.lines ?? []).map((l) => ({ key: newKey(), lineId: Number(l.receipt_note_line_id), outcome: l.outcome || "", qty: String(l.qty) }))
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);

  const receipt = receipts.find((r) => r.id === header.receipt_note_id);
  const srcById = new Map((receipt?.lines ?? []).map((l) => [l.id, l]));
  const settled = new Map((doc?.lines ?? []).map((l) => [`${l.receipt_note_line_id}:${l.outcome}`, l.settled]));
  const ships = t.ships && lines.some((l) => outcomeShips(l.outcome || null));
  // Until the user picks one, goods go back where they were collected.
  const addressId = header.address_id ?? receipt?.addressId ?? null;
  const address = receipt?.addresses.find((a) => a.id === addressId);
  const leftOf = (lineId: number) => {
    const s = srcById.get(lineId);
    return s ? round4(s.received - s.held) : 0;
  };
  const typedOf = (lineId: number, except?: string) => lines.reduce((t, l) => (l.lineId === lineId && l.key !== except ? t + num(l.qty) : t), 0);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof ReturnDecisionHeaderInput>(k: K, v: ReturnDecisionHeaderInput[K]) => {
    setHeader((x) => ({ ...x, [k]: v }));
    touch(k);
  };
  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines", "address_id", ...Object.keys(patch).map((f) => `lines.${key}.${f}`));
  };
  /** The picker's ticks become the rows: kept ones stay as they are, new ones take all that is left. */
  const applyPicked = (ids: number[]) => {
    setLines((ls) =>
      ids.flatMap((id) => {
        const kept = ls.filter((l) => l.lineId === id);
        return kept.length ? kept : [{ key: newKey(), lineId: id, outcome: "" as const, qty: String(leftOf(id)) }];
      })
    );
    touch("_lines");
    setPicking(false);
  };
  /** Another outcome for the same item, taking what its rows have not. */
  const split = (l: LineState) => {
    const rest = round4(Math.max(0, leftOf(l.lineId) - typedOf(l.lineId)));
    setLines((ls) => {
      const at = ls.findLastIndex((x) => x.lineId === l.lineId);
      return [...ls.slice(0, at + 1), { key: newKey(), lineId: l.lineId, outcome: "", qty: rest ? String(rest) : "" }, ...ls.slice(at + 1)];
    });
    touch("_lines");
  };

  const next = firstStep(availableReturnDecisionActions("Draft", can), t.transitions);

  async function onSave(step?: string) {
    setSaving(true);
    const sent = lines;
    const head = { ...header, address_id: ships ? addressId : null };
    const payload = sent.map((l) => ({ receipt_note_line_id: l.lineId, outcome: l.outcome, qty: l.qty }));
    const result = await save(side, mode === "edit" ? doc!.id : null, head, payload);
    setSaving(false);
    if (!result.ok) {
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.errors)) {
        const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        if (m) mapped[`lines.${sent[Number(m[1])]?.key}.${m[2]}`] = v;
        else mapped[k] = v;
      }
      setErrors(mapped);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast(`${t.title} disimpan`, `${result.decisionNo} · Draft`, "ok");
    router.push(withStep(`${t.path}/${result.id}`, step));
  }

  const status = doc?.status ?? "Draft";
  const backHref = doc ? `${t.path}/${doc.id}` : t.path;
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (t?: string) => <div className={`ro nil${t || editing ? "" : " opt"}`}>{t ?? "tidak diisi"}</div>;
  const lineErr = (key: string, f: string) => errors[`lines.${key}.${f}`];
  const showSettled = status === "Open" || status === "Closed";

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Sumber">
          <FormRow>
            <Field label={t.source} span={4} required={mode === "new"} locked={mode === "edit"} error={errors.receipt_note_id}>
              {mode === "new" ? (
                <Combobox
                  value={header.receipt_note_id}
                  options={receipts.map((r) => ({ id: r.id, label: r.rnNo, name: r.customerName, active: true }))}
                  placeholder={`Pilih ${t.source}…`}
                  emptyText="Tidak ada barang retur yang menunggu keputusan."
                  invalid={Boolean(errors.receipt_note_id)}
                  onChange={(id) => {
                    setHeader((x) => ({ ...x, receipt_note_id: id, address_id: null }));
                    setLines([]);
                    touch("receipt_note_id", "address_id", "_lines");
                  }}
                />
              ) : receipt ? (
                ro(
                  <Link className="drl" href={`${t.sourcePath}/${receipt.id}`}>
                    <span className="mono">{receipt.rnNo}</span>
                  </Link>
                )
              ) : (
                nil()
              )}
            </Field>
            <Field label={t.partner} span={5}>
              {receipt
                ? ro(
                    <>
                      <span className="lab">{receipt.customerLabel}</span>
                      <span>{receipt.customerName}</span>
                    </>
                  )
                : nil(`menunggu ${t.source}`)}
            </Field>
            <Field label={t.moved} span={3}>
              {receipt ? ro(formatDate(receipt.rnDate)) : nil("—")}
            </Field>
            <Field label={t.returnDoc} span={4}>
              {receipt
                ? ro(
                    <Link className="drl" href={`${t.returnPath}/${receipt.salesReturnId}`}>
                      <span className="mono">{receipt.returnNo}</span>
                    </Link>
                  )
                : nil(`menunggu ${t.source}`)}
            </Field>
            <Field label={t.order} span={5}>
              {receipt
                ? ro(
                    <Link className="drl" href={`${t.orderPath}/${receipt.customerOrderId}`}>
                      <span className="mono">{receipt.customerOrderNo}</span>
                    </Link>
                  )
                : nil(`menunggu ${t.source}`)}
            </Field>
          </FormRow>
        </FormSection>
        <FormSection title="Keputusan">
          <FormRow>
            <Field label="Tanggal" span={3} required={editing} error={errors.decision_date}>
              {editing ? (
                <DateInput value={header.decision_date} invalid={Boolean(errors.decision_date)} onChange={(v) => set("decision_date", v)} />
              ) : (
                ro(formatDate(header.decision_date))
              )}
            </Field>
            {ships && (
              <Field label="Alamat Kirim" span={12} required={editing} error={errors.address_id}>
                {editing ? (
                  <Select
                    value={addressId ? String(addressId) : ""}
                    options={(receipt?.addresses ?? []).map((a) => ({ value: String(a.id), label: a.text }))}
                    placeholder="Pilih Alamat…"
                    invalid={Boolean(errors.address_id)}
                    listWidth="wide"
                    onChange={(v) => set("address_id", v ? Number(v) : null)}
                  />
                ) : address ? (
                  <div className="ro multi">{address.text}</div>
                ) : (
                  nil()
                )}
              </Field>
            )}
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea className="ta" rows={2} value={header.note} placeholder="Dasar keputusan ini…" onChange={(e) => set("note", e.target.value)} />
              ) : header.note ? (
                <div className="ro multi">{header.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        {doc?.statusReason && RETURN_DECISION_REASON_TEXT[status] && (
          <p className="fnote">
            <b>{RETURN_DECISION_REASON_TEXT[status]}:</b> {doc.statusReason}
          </p>
        )}
      </FormBody>
    </div>
  );

  const pickButton = (cta?: boolean) => (
    <button className={`btn sm primary${cta ? " cta" : ""}`} disabled={!receipt} onClick={() => setPicking(true)}>
      <Icon name="plus" size={14} /> Pilih Barang
    </button>
  );

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="box" size={15} />
        </span>
        <div className="ct">
          <h3>Hasil per Barang</h3>
          <p>{t.linesHelp}</p>
        </div>
        {editing && lines.length > 0 && pickButton()}
      </div>
      {errors._lines && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>{errors._lines}</b>
          </div>
        </div>
      )}
      {lines.length === 0 ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="box" size={18} />
          </div>
          <h4>Belum ada barang</h4>
          <p>{receipt ? "Pilih barang retur yang akan diputuskan." : `Pilih ${t.source} dulu.`}</p>
          {editing && pickButton(true)}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 820 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                {editing && (
                  <th className="num" style={{ width: 130 }}>
                    Sisa
                  </th>
                )}
                <th style={{ width: 210 }}>Hasil</th>
                <th style={{ width: editing ? 190 : 140 }}>Qty</th>
                {showSettled && <th style={{ width: 140 }}>Dijalankan</th>}
                {editing && <th style={{ width: 76 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const src = srcById.get(l.lineId);
                const lineError = lineErr(l.key, "receipt_note_line_id") ?? lineErr(l.key, "outcome") ?? lineErr(l.key, "qty");
                const used = new Set(lines.filter((x) => x.lineId === l.lineId && x.key !== l.key).map((x) => x.outcome));
                const first = lines.findIndex((x) => x.lineId === l.lineId) === i;
                return (
                  <tr key={l.key} className={lineError ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      <span className="idc">
                        <span className="lab">{src?.itemLabel}</span>
                        <span className="nm">
                          {src?.itemName} · {src?.deliveryNoteNo}
                        </span>
                      </span>
                      {lineError && <span className="overtag">{lineError}</span>}
                    </td>
                    {editing && (
                      <td className="num">
                        {first && (
                          <span className="mny">
                            {formatQty(leftOf(l.lineId))} {src?.uomLabel}
                          </span>
                        )}
                      </td>
                    )}
                    <td>
                      {editing ? (
                        <Select
                          size="sm"
                          value={l.outcome}
                          options={RETURN_OUTCOMES.filter((o) => !used.has(o)).map((o) => ({ value: o, label: RETURN_OUTCOME_TEXT[o] }))}
                          placeholder="Pilih Hasil…"
                          invalid={Boolean(lineErr(l.key, "outcome"))}
                          onChange={(v) => setLine(l.key, { outcome: v as ReturnOutcome })}
                        />
                      ) : (
                        l.outcome && RETURN_OUTCOME_TEXT[l.outcome]
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <div className="qcell">
                          <MoneyInput
                            size="sm"
                            decimals={4}
                            value={l.qty}
                            invalid={Boolean(lineErr(l.key, "qty"))}
                            ariaLabel={`Qty ${src?.itemLabel ?? ""}`}
                            onChange={(v) => setLine(l.key, { qty: v })}
                          />
                          <span className="qu">{src?.uomLabel}</span>
                        </div>
                      ) : (
                        <span className="qview">
                          <span className="mny">{formatQty(num(l.qty))}</span>
                          <span className="lab">{src?.uomLabel}</span>
                        </span>
                      )}
                    </td>
                    {showSettled && (
                      <td>
                        <span className="qview">
                          <span className="mny">{formatQty(settled.get(`${l.lineId}:${l.outcome}`) ?? 0)}</span>
                          <span className="lab">{src?.uomLabel}</span>
                        </span>
                      </td>
                    )}
                    {editing && (
                      <td>
                        <span className="ract">
                          {used.size + 1 < RETURN_OUTCOMES.length && (
                            <button className="iact" title="Bagi ke hasil lain" onClick={() => split(l)}>
                              <Icon name="plus" size={14} />
                            </button>
                          )}
                          <button
                            className="iact del"
                            title="Hapus baris"
                            onClick={() => {
                              setLines((ls) => ls.filter((x) => x.key !== l.key));
                              touch("_lines");
                            }}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </span>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <>
      <DocumentHeader
        module={t.module}
        trail={[{ label: t.title, href: t.path }]}
        icon="clip"
        number={doc?.decisionNo}
        placeholder={`${t.title} Baru`}
        status={status}
        statusLabel={{ text: RETURN_DECISION_STATUS_TEXT[status], tone: RETURN_DECISION_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <ReturnDecisionActions id={doc!.id} subject={doc!.decisionNo} status={status} can={can} side={side} />
        )}
      </DocumentHeader>

      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs tabs={[{ key: "lines", label: "Barang", icon: "box", count: lines.length, bad: tabHasError(errors, "_lines", "lines."), content: linesCard }, ...extraTabs]} />
        </div>
      </div>

      {picking && receipt && (
        <ReturnDecisionLinePicker receipt={receipt} current={[...new Set(lines.map((l) => l.lineId))]} onApply={applyPicked} onClose={() => setPicking(false)} side={side} />
      )}
    </>
  );
}
