"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { DocumentHeader } from "@/components/ui/document-header";
import { JournalReference } from "@/components/ui/journal-reference";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { CreditNoteActions } from "@/components/finance/credit-note-actions";
import { createCreditNoteAction, updateCreditNoteAction } from "@/app/actions/ar-credit-note";
import {
  CREDIT_NOTE_STATUS_BADGE,
  CREDIT_NOTE_STATUS_TEXT,
  creditLine,
  type CreditNoteAbilities,
} from "@/lib/erp/ar-credit-note-workflow";
import type { CnDecision, CreditNoteHeaderInput, CreditNoteView } from "@/lib/erp/ar-credit-note";
import { taxScale } from "@/lib/erp/sales-tax";
import { formatDate, formatMoney, todayIso, formatQty } from "@/lib/format";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { CREDIT_NOTE_TRANSITIONS, availableCreditNoteActions } from "@/lib/erp/ar-credit-note-workflow";

/**
 * A Credit Note Penjualan in all three modes (P292, `Sales-Return-Plan.md` §6).
 *
 * It carries out one Open Keputusan Retur (SR41): the decision, then the posted
 * Invoice Penjualan that billed its Ganti Uang goods — chosen when there are
 * several — both locked once saved. The lines follow whole from the two; each
 * line's figures are the Invoice line's own by cumulative share, so the preview
 * is what Posting stores. Posting itself is the Credit Note's page.
 */

export type CreditNoteMode = "new" | "edit" | "view";

/** One document that used the credit: a Penerapan Kredit line or a refund (P335). */
export type CreditUsage = {
  key: string;
  date: string;
  no: string;
  href: string;
  kind: "Penerapan Kredit" | "Pengembalian Dana";
  target: { no: string; href: string } | null;
  status: string;
  amount: number;
};
const USAGE_STATUS: Record<string, [string, string]> = { Draft: ["Draft", "s-warn"], Posted: ["Diposting", "s-ok"], Cancelled: ["Dibatalkan", "s-mute"] };

const qtyText = formatQty;

export function CreditNoteForm({
  mode,
  note,
  decisions,
  can,
  usage = [],
}: {
  mode: CreditNoteMode;
  note: CreditNoteView | null;
  decisions: CnDecision[];
  can: CreditNoteAbilities;
  usage?: CreditUsage[];
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";

  const [header, setHeader] = useState<CreditNoteHeaderInput>(() =>
    note ? { ...note.header } : { return_decision_id: null, invoice_id: null, credit_date: todayIso(), customer_return_no: "", note: "" }
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const decision = decisions.find((d) => d.id === (header.return_decision_id ?? 0));
  const invoices = decision?.invoices ?? [];
  const invoice = invoices.find((i) => i.id === header.invoice_id);
  const byId = new Map((invoice?.lines ?? []).map((l) => [l.id, l]));
  const currency = invoice?.currency ?? "IDR";
  const money = (n: number) => formatMoney(n, currency);
  const scale = taxScale(currency);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof CreditNoteHeaderInput>(k: K, v: CreditNoteHeaderInput[K]) => {
    setHeader((x) => ({ ...x, [k]: v }));
    touch(k);
  };

  /** A page reads the stored figures; a form the share Posting would take now. */
  const lines =
    note && !editing
      ? note.lines
      : (invoice?.lines ?? []).map((l) => {
          const f = creditLine(l, l.before, l.credit!.qty, scale);
          return { invoiceLineId: l.id, qty: l.credit!.qty, dpp: f.dpp, ppn: f.ppn };
        });
  const dpp = editing ? lines.reduce((a, l) => a + l.dpp, 0) : (note?.dpp ?? 0);
  const ppn = editing ? lines.reduce((a, l) => a + l.ppn, 0) : (note?.ppn ?? 0);

  // Every editable document is a Draft, so its next step is the Draft's (P309).
  const next = firstStep(availableCreditNoteActions("Draft", can), CREDIT_NOTE_TRANSITIONS);

  async function onSave(step?: string) {
    setSaving(true);
    const result = mode === "edit" ? await updateCreditNoteAction(note!.id, header) : await createCreditNoteAction(header);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(
        result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan",
        result.errors._form ?? result.errors._lines ?? Object.values(result.errors)[0] ?? "Periksa kembali isian.",
        "err"
      );
      return;
    }
    setDirty(false);
    toast("Credit Note disimpan", `${result.creditNo} · Draft`, "ok");
    router.push(withStep(`/finance/invoice/credit-note/${result.id}`, step));
  }

  const status = note?.status ?? "Draft";
  const backHref = note ? `/finance/invoice/credit-note/${note.id}` : "/finance/invoice/credit-note";
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (t?: string) => <div className={`ro nil${t || editing ? "" : " opt"}`}>{t ?? "tidak diisi"}</div>;

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Keputusan dan Invoice">
          <FormRow>
            <Field label="Keputusan Retur" span={3} required={mode === "new"} locked={mode === "edit"} error={errors.return_decision_id}>
              {mode === "new" ? (
                <Combobox
                  value={header.return_decision_id}
                  options={decisions.map((d) => ({ id: d.id, label: d.decisionNo, name: d.customerName, active: true }))}
                  placeholder="Pilih Keputusan Retur…"
                  emptyText="Tidak ada keputusan Ganti Uang yang menunggu Credit Note."
                  invalid={Boolean(errors.return_decision_id)}
                  onChange={(id) => {
                    const d = decisions.find((x) => x.id === id);
                    setHeader((x) => ({
                      ...x,
                      return_decision_id: id,
                      invoice_id: d?.invoices.length === 1 ? d.invoices[0].id : null,
                      customer_return_no: d?.customerReturnNo ?? "",
                    }));
                    touch("return_decision_id", "invoice_id", "_lines");
                  }}
                />
              ) : decision?.id ? (
                ro(
                  <Link className="drl" href={`/sales/return-decision/${decision.id}`}>
                    <span className="mono">{decision.decisionNo}</span>
                  </Link>
                )
              ) : (
                nil()
              )}
            </Field>
            <Field label="Receipt Note Retur" span={3}>
              {decision?.receiptNoteId ? (
                ro(
                  <Link className="drl" href={`/inventory/receipt-note/${decision.receiptNoteId}`}>
                    <span className="mono">{decision.rnNo}</span>
                  </Link>
                )
              ) : (
                nil(editing ? "menunggu Keputusan Retur" : undefined)
              )}
            </Field>
            <Field label="Invoice Penjualan" span={3} required={mode === "new"} locked={mode === "edit"} error={errors.invoice_id}>
              {mode === "new" ? (
                <Combobox
                  value={header.invoice_id}
                  options={invoices.map((i) => ({ id: i.id, label: i.invoiceNo, name: formatDate(i.invoiceDate), active: true }))}
                  placeholder="Pilih Invoice Penjualan…"
                  waitingFor={decision ? null : "Pilih Keputusan Retur dulu…"}
                  invalid={Boolean(errors.invoice_id)}
                  onChange={(id) => {
                    set("invoice_id", id);
                    touch("_lines");
                  }}
                />
              ) : invoice ? (
                ro(
                  <Link className="drl" href={`/finance/invoice/sales/${invoice.id}`}>
                    <span className="mono">{invoice.invoiceNo}</span>
                  </Link>
                )
              ) : (
                nil()
              )}
            </Field>
            <Field label="Customer" span={6}>
              {invoice ? (
                ro(
                  <>
                    <span className="lab">{invoice.customerLabel}</span>
                    <span>{invoice.customerName}</span>
                  </>
                )
              ) : (
                nil("menunggu Invoice")
              )}
            </Field>
            <Field label="PO Customer" span={3}>
              {invoice ? (
                ro(
                  <Link className="drl" href={`/sales/customer-order/${invoice.customerOrderId}`}>
                    <span className="mono">{invoice.customerOrderNo}</span>
                  </Link>
                )
              ) : (
                nil("menunggu Invoice")
              )}
            </Field>
          </FormRow>
        </FormSection>
        <FormSection title="Credit Note">
          <FormRow>
            <Field label="Tanggal" span={3} required={editing} help={editing ? "periode retur" : undefined} error={errors.credit_date}>
              {editing ? (
                <DateInput value={header.credit_date} invalid={Boolean(errors.credit_date)} onChange={(v) => set("credit_date", v)} />
              ) : (
                ro(formatDate(header.credit_date))
              )}
            </Field>
            <Field label="No. Nota Retur Customer" span={4} help={editing ? "dari pembeli PKP, jika sudah ada" : undefined}>
              {editing ? (
                <input
                  className="inp idf"
                  value={header.customer_return_no}
                  placeholder="Nomor Nota Retur…"
                  autoComplete="off"
                  onChange={(e) => set("customer_return_no", e.target.value)}
                />
              ) : header.customer_return_no ? (
                ro(<span className="mono">{header.customer_return_no}</span>)
              ) : (
                nil()
              )}
            </Field>
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea className="ta" rows={2} value={header.note} placeholder="Catatan…" onChange={(e) => set("note", e.target.value)} />
              ) : header.note ? (
                <div className="ro multi">{header.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        <JournalReference id={note?.journalId} no={note?.journalNo} />
        {note?.cancelReason && (
          <p className="fnote">
            <b>Dibatalkan:</b> {note.cancelReason}
          </p>
        )}
      </FormBody>
    </div>
  );

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="box" size={15} />
        </span>
        <div className="ct">
          <h3>Barang Dikredit</h3>
          <p>
            Qty dari Keputusan Retur. DPP dan PPN adalah bagian baris Invoice untuk Qty itu.
          </p>
        </div>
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
          <h4>{invoice ? "Tidak ada baris" : decision ? "Pilih Invoice dulu…" : "Pilih Keputusan Retur dulu…"}</h4>
          <p>Barang Ganti Uang dari keputusan itu yang ditagih Invoice ini akan tampil di sini.</p>
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 820 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th style={{ width: 170 }}>Delivery Note</th>
                <th>Barang</th>
                <th style={{ width: 130 }}>Qty</th>
                <th className="num" style={{ width: 140 }}>DPP</th>
                <th className="num" style={{ width: 120 }}>PPN</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const inv = byId.get(l.invoiceLineId);
                return (
                  <tr key={l.invoiceLineId}>
                    <td className="no">{i + 1}</td>
                    <td>
                      {inv && (
                        <Link className="drl" href={`/inventory/delivery-note/${inv.dnId}`}>
                          <span className="mono">{inv.dnNo}</span>
                        </Link>
                      )}
                    </td>
                    <td>
                      <span className="idc">
                        <span className="lab">{inv?.itemLabel}</span>
                        <span className="nm">{inv?.itemName}</span>
                      </span>
                    </td>
                    <td>
                      <span className="qview">
                        <span className="mny">{qtyText(l.qty)}</span>
                        <span className="lab">{inv?.uomLabel}</span>
                      </span>
                    </td>
                    <td className="num mny">{money(l.dpp)}</td>
                    <td className="num mny">{money(l.ppn)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {invoice && lines.length > 0 && (
        <div className="cardfoot multi">
          {status === "Posted" && note && (
            <div className="impact">
              <div className="ttl">Kredit Customer</div>
              <div className="ir">
                <span>Sudah dipakai atau dikembalikan</span>
                <b>{money(note.total - note.openCredit)}</b>
              </div>
              <div className="ir tot">
                <span>Kredit terbuka</span>
                <b>{money(note.openCredit)}</b>
              </div>
            </div>
          )}
          <div className="impact">
            <div className="ttl">Nilai Credit Note</div>
            <div className="ir">
              <span>DPP dikredit</span>
              <b>{money(dpp)}</b>
            </div>
            {invoice.isTaxable && (
              <div className="ir">
                <span>PPN Keluaran dikurangi</span>
                <b>{money(ppn)}</b>
              </div>
            )}
            <div className="ir tot">
              <span>Total</span>
              <b>{money(dpp + ppn)}</b>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const usageCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="wallet" size={15} />
        </span>
        <div className="ct">
          <h3>Penggunaan Kredit</h3>
          <p>Penerapan Kredit yang memotongkannya ke Invoice dan Pengeluaran yang mengembalikannya. Draft menahan nilainya; yang dibatalkan tidak.</p>
        </div>
      </div>
      {usage.length === 0 ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="wallet" size={18} />
          </div>
          <h4>Kredit belum dipakai</h4>
          <p>Potongkan ke Invoice lewat Finance › Invoice › Penerapan Kredit, atau kembalikan lewat Finance › Kas & Bank › Pengeluaran, tujuan Pengembalian Dana Customer.</p>
        </div>
      ) : (
        <div className="tw">
          <table className="grid" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th style={{ width: 110 }}>Tanggal</th>
                <th style={{ width: 190 }}>Dokumen</th>
                <th>Jenis</th>
                <th style={{ width: 120 }}>Status</th>
                <th className="num" style={{ width: 150 }}>
                  Nilai
                </th>
              </tr>
            </thead>
            <tbody>
              {usage.map((u) => {
                const [text, tone] = USAGE_STATUS[u.status] ?? [u.status, "s-mute"];
                return (
                  <tr key={u.key}>
                    <td>{formatDate(u.date)}</td>
                    <td>
                      <Link className="drl" href={u.href}>
                        <span className="mono">{u.no}</span>
                      </Link>
                    </td>
                    <td>
                      {u.kind}
                      {u.target && (
                        <>
                          {" ke "}
                          <Link className="drl" href={u.target.href}>
                            <span className="mono">{u.target.no}</span>
                          </Link>
                        </>
                      )}
                    </td>
                    <td>
                      <span className={`bdg ${tone}`}>{text}</span>
                    </td>
                    <td className="num mny">{money(u.amount)}</td>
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
        module="Finance"
        trail={[{ label: "Credit Note Penjualan", href: "/finance/invoice/credit-note" }]}
        icon="file"
        number={note?.creditNo}
        placeholder="Credit Note Baru"
        status={status}
        statusLabel={{ text: CREDIT_NOTE_STATUS_TEXT[status], tone: CREDIT_NOTE_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <CreditNoteActions id={note!.id} subject={note!.creditNo} status={status} can={can} />
        )}
      </DocumentHeader>

      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[
              { key: "lines", label: "Barang Dikredit", icon: "box", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard },
              ...(status === "Posted" ? [{ key: "usage", label: "Penggunaan Kredit", icon: "wallet" as const, count: usage.length, content: usageCard }] : []),
            ]}
          />
        </div>
      </div>
    </>
  );
}
