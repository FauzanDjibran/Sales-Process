"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { CashReceiptActions } from "@/components/finance/cash-receipt-actions";
import { BillPicker, type PickedLine } from "@/components/finance/cash-receipt-bill-picker";
import { createCashReceiptAction, updateCashReceiptAction } from "@/app/actions/cash-receipt";
import { settleBill, taxScale, type SettlementLine } from "@/lib/erp/sales-tax";
import { RateInput } from "@/components/ui/rate-input";
import { BASE_CURRENCY_LABEL, isBaseCurrency } from "@/lib/erp/currency";
import { SETTLED_DOC_ROUTE, SETTLED_DOC_TEXT, billKey, cashBankPurpose, isInvoiceKind } from "@/lib/erp/cash-bank-purposes";
import {
  CASH_BANK_TX_STATUS_BADGE,
  CASH_BANK_TX_STATUS_TEXT,
  type CashReceiptAbilities,
} from "@/lib/erp/cash-bank-tx-workflow";
import type { CashReceiptOptions, CashReceiptView, OpenBill } from "@/lib/erp/cash-bank-tx";
import { TAX_MODULE_HIDDEN } from "@/lib/erp/nav";
import type { TaxDocRefs } from "@/lib/erp/tax-document-workflow";
import { formatDate, formatMoney, formatPct, formatRate, todayIso } from "@/lib/format";
import { DocumentHeader } from "@/components/ui/document-header";
import { JournalReference } from "@/components/ui/journal-reference";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { CASH_RECEIPT_TRANSITIONS, availableCashReceiptActions } from "@/lib/erp/cash-bank-tx-workflow";

/**
 * Penerimaan Kas & Bank, in all three modes: `new`, `edit` (Draft only) and
 * `view` (P66–P70, P76).
 *
 * **Tujuan, then Partner, decide what can be settled** (P67). The page shows
 * only the bills being paid: **Pilih Tagihan** opens the partner's open bills
 * in a dialog — dates, totals and earlier payments live there — and the ticked
 * ones become the lines.
 *
 * **Each line takes the part of the bill settled — Dilunasi** (P302): the PPh
 * of a bill that carries one is always withheld from it, a partial payment the
 * same way, and the money received is Dilunasi less its PPh. The header's money
 * follows from the lines: what they received, less the bank charge, is what
 * reached the bank.
 */

export type CashReceiptMode = "new" | "edit" | "view";

type Line = PickedLine;

type Header = {
  purpose: string;
  tx_date: string;
  partner_id: number | null;
  cash_bank_id: number | null;
  bank_ref: string;
  note: string;
  bank_charge: string;
  /** Kurs Terima of a foreign Kas & Bank (MC11). */
  exchange_rate: string;
};

type LiveLine = { bill: OpenBill; input: Line; line: SettlementLine };


/** Where a settled document opens. */
const billHref = (b: OpenBill) => `${SETTLED_DOC_ROUTE[b.kind]}/${b.id}`;

export function CashReceiptForm({
  mode,
  receipt,
  options,
  can,
  taxDocs = null,
}: {
  mode: CashReceiptMode;
  receipt: CashReceiptView | null;
  options: CashReceiptOptions;
  can: CashReceiptAbilities;
  /** The faktur uang muka and bukti potong its posting made (P100). */
  taxDocs?: TaxDocRefs | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";

  const [h, setH] = useState<Header>(() => {
    if (receipt) {
      const i = receipt.input;
      return {
        purpose: i.purpose,
        tx_date: i.tx_date,
        partner_id: Number(i.partner_id),
        cash_bank_id: Number(i.cash_bank_id),
        bank_ref: i.bank_ref,
        note: i.note,
        bank_charge: i.bank_charge ? String(i.bank_charge) : "",
        exchange_rate: String(i.exchange_rate ?? "1"),
      };
    }
    const purposes = options.purposes;
    const banks = options.cashBanks.filter((b) => b.active);
    return {
      purpose: purposes.length === 1 ? purposes[0].key : "",
      tx_date: todayIso(),
      partner_id: null,
      cash_bank_id: banks.length === 1 ? banks[0].id : null,
      bank_ref: "",
      note: "",
      bank_charge: "",
      exchange_rate: "1",
    };
  });
  const [picked, setPicked] = useState<Line[]>(() =>
    (receipt?.input.lines ?? []).map((l) => {
      const kind = l.doc_type ?? "fin_ar_advance";
      return { key: billKey(kind, Number(l.doc_id)), kind, docId: Number(l.doc_id), settled: String(l.settled) };
    })
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const purpose = cashBankPurpose(h.purpose);
  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof Header>(k: K, v: Header[K]) => {
    setH((x) => ({ ...x, [k]: v }));
    touch(k);
  };

  // ---- the receipt is in its Kas & Bank's currency, and settles only bills in it (MC14)
  const cashBank = options.cashBanks.find((c) => c.id === h.cash_bank_id) ?? null;
  const currency = cashBank?.currency ?? BASE_CURRENCY_LABEL;
  const foreign = !isBaseCurrency(currency);
  const scale = taxScale(currency);
  const money = (n: number) => formatMoney(n, currency);
  // ---- what may be settled: the purpose's documents, owed by the partner
  // Already oldest due first (the server sorts), advance bills and Invoices together.
  const partnerBills =
    purpose && h.partner_id
      ? options.bills.filter((b) => b.customerId === h.partner_id && purpose.settles.includes(b.kind) && b.currency === currency)
      : [];
  const billByKey = useMemo(() => new Map(options.bills.map((b) => [b.key, b])), [options.bills]);
  const canWithhold = Boolean(purpose?.withholding);
  // Money a supplier gives back (P431): the same lines in a refund's words.
  const refund = Boolean(purpose?.refund);

  // ---- every line's figures, exactly as the Server Action will store them
  const lines: LiveLine[] = [];
  for (const l of picked) {
    const bill = billByKey.get(l.key);
    if (!bill) continue;
    lines.push({
      bill,
      input: l,
      line: settleBill({ bill, before: bill.paid, settled: Number(l.settled) || 0, withhold: canWithhold, scale }),
    });
  }
  const charge = Number(h.bank_charge) || 0;

  const setLine = (key: string, patch: Partial<Line>) => {
    setPicked((x) => x.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines", `lines.${key}`);
  };
  const removeLine = (key: string) => {
    setPicked((x) => x.filter((l) => l.key !== key));
    touch("_lines", `lines.${key}`);
  };
  const applyPicked = (next: Line[]) => {
    setPicked(next);
    setPickerOpen(false);
    touch("_lines", ...next.map((l) => `lines.${l.key}`));
  };

  // Every editable document is a Draft, so its next step is the Draft's (P309).
  const next = firstStep(availableCashReceiptActions("Draft", can), CASH_RECEIPT_TRANSITIONS);

  async function onSave(step?: string) {
    setSaving(true);
    const input = {
      ...h,
      bank_charge: charge,
      exchange_rate: foreign ? h.exchange_rate : 1,
      lines: lines.map((l) => ({ doc_type: l.bill.kind, doc_id: l.bill.id, settled: Number(l.input.settled) || 0 })),
    };
    const result =
      mode === "edit" ? await updateCashReceiptAction(receipt!.id, input) : await createCashReceiptAction(input);
    setSaving(false);
    if (!result.ok) {
      // Line errors come back by position; the table shows them by bill.
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.errors)) {
        const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        if (m) mapped[`lines.${lines[Number(m[1])]?.bill.key}`] = v;
        else mapped[k] = v;
      }
      setErrors(mapped);
      toast(
        result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan",
        result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.",
        "err"
      );
      return;
    }
    setDirty(false);
    toast("Penerimaan disimpan", `${result.txNo} · Draft`, "ok");
    router.push(withStep(`/finance/cash-bank/receipt/${result.id}`, step));
  }

  const status = receipt?.status ?? "Draft";
  const backHref = receipt ? `/finance/cash-bank/receipt/${receipt.id}` : "/finance/cash-bank/receipt";
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (text?: string) => <div className={`ro nil${text || editing ? "" : " opt"}`}>{text ?? "tidak diisi"}</div>;
  const partners = options.partners.filter((p) => !purpose || p.category === purpose.partnerCategory);
  const partner = options.partners.find((p) => p.id === h.partner_id) ?? null;
  const whtLabel = (key: string) => options.withholdingLabels[key] ?? "PPh";

  // The live figures while editing, the stored ones in view mode.
  const shown = editing
    ? lines.map((l) => ({
        bill: l.bill,
        cash: l.line.cash,
        settled: l.line.settled,
        whts: l.line.withholdings,
        pph: l.line.pph,
        dpp: l.line.dppPart,
        ppn: l.line.ppnPart,
      }))
    : (receipt?.lines ?? []).flatMap((l) => {
        const bill = billByKey.get(billKey(l.kind, l.docId));
        return bill
          ? [{ bill, cash: l.settled - l.pph, settled: l.settled, whts: l.withholdings, pph: l.pph, dpp: l.dppPart, ppn: l.ppnPart }]
          : [];
      });
  const received = shown.reduce((a, l) => a + l.cash, 0);
  const intoBank = received - charge;

  // ======================================================= header card
  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Penerimaan">
          <FormRow>
            <Field
              label="Tujuan"
              span={4}
              required={mode === "new"}
              locked={mode === "edit"}
              help={mode === "new" ? "menentukan dokumen yang dapat dilunasi" : undefined}
              error={errors.purpose}
            >
              {mode === "new" ? (
                <Select
                  value={h.purpose}
                  options={options.purposes.map((p) => ({ value: p.key, label: p.name }))}
                  placeholder="Pilih Tujuan…"
                  invalid={Boolean(errors.purpose)}
                  onChange={(v) => {
                    setH((x) => ({ ...x, purpose: v, partner_id: null }));
                    setPicked([]);
                    touch("purpose", "partner_id");
                  }}
                />
              ) : (
                ro(<span>{purpose?.name ?? h.purpose}</span>)
              )}
            </Field>
            <Field
              label={purpose?.partnerCategory ?? "Partner"}
              span={4}
              required={editing}
              help={editing && purpose ? refund ? "hanya saldo milik partner ini" : "hanya tagihan milik partner ini" : undefined}
              error={errors.partner_id}
            >
              {editing ? (
                <Combobox
                  value={h.partner_id}
                  options={partners}
                  placeholder={`Pilih ${purpose?.partnerCategory ?? "Partner"}…`}
                  waitingFor={purpose ? null : "Pilih Tujuan dulu…"}
                  invalid={Boolean(errors.partner_id)}
                  onChange={(v) => {
                    setH((x) => ({ ...x, partner_id: v }));
                    setPicked([]);
                    touch("partner_id", "_lines");
                  }}
                />
              ) : (
                ro(
                  <>
                    <span className="lab">{receipt?.partnerLabel}</span>
                    <span>{receipt?.partnerName}</span>
                  </>
                )
              )}
            </Field>
            <Field label="Kas & Bank" span={4} required={editing} help={editing ? "tempat dana diterima" : undefined} error={errors.cash_bank_id}>
              {editing ? (
                <Combobox
                  value={h.cash_bank_id}
                  options={options.cashBanks}
                  placeholder="Pilih Kas & Bank…"
                  invalid={Boolean(errors.cash_bank_id)}
                  onChange={(v) => {
                    // Another currency settles other bills: the lines picked go (MC14).
                    const next = options.cashBanks.find((c) => c.id === v);
                    if (next && next.currency !== currency) setPicked([]);
                    setH((x) => ({ ...x, cash_bank_id: v, exchange_rate: next && !isBaseCurrency(next.currency) ? "" : "1" }));
                    touch("cash_bank_id", "exchange_rate", "_lines");
                  }}
                />
              ) : (
                ro(
                  <>
                    <span className="lab">{receipt?.cashBankLabel}</span>
                    <span>{receipt?.cashBankName}</span>
                  </>
                )
              )}
            </Field>
            {foreign && (
              <Field label="Kurs Terima" span={4} required={editing} help={editing ? `${BASE_CURRENCY_LABEL} per 1 ${currency}, dari rekening koran` : undefined} error={errors.exchange_rate}>
                {editing ? (
                  <RateInput value={h.exchange_rate} pairLabel={`${currency} → ${BASE_CURRENCY_LABEL}`} invalid={Boolean(errors.exchange_rate)} onChange={(v) => set("exchange_rate", v)} />
                ) : (
                  ro(<span className="mny">{formatRate(Number(h.exchange_rate))}</span>)
                )}
              </Field>
            )}
            <Field label="Tanggal Terima" span={4} required={editing} error={errors.tx_date}>
              {editing ? (
                <DateInput value={h.tx_date} invalid={Boolean(errors.tx_date)} onChange={(v) => set("tx_date", v)} />
              ) : (
                ro(formatDate(h.tx_date))
              )}
            </Field>
            <Field label="Referensi Bank" span={8} help={editing ? "nomor di mutasi rekening" : undefined}>
              {editing ? (
                <input
                  className="inp idf"
                  value={h.bank_ref}
                  placeholder="mis. TRF 0930-551203"
                  autoComplete="off"
                  onChange={(e) => set("bank_ref", e.target.value)}
                />
              ) : h.bank_ref ? (
                ro(<span className="mono">{h.bank_ref}</span>)
              ) : (
                nil()
              )}
            </Field>
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea
                  className="ta"
                  rows={2}
                  value={h.note}
                  placeholder="Catatan internal…"
                  onChange={(e) => set("note", e.target.value)}
                />
              ) : h.note ? (
                <div className="ro multi">{h.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        <JournalReference id={receipt?.journal?.id} no={receipt?.journal?.journalNo}>
          {!TAX_MODULE_HIDDEN && receipt?.journal && (
            <Field label="Dokumen Pajak" span={8}>
              {ro(
                <>
                  {taxDocs?.fakturs.map((f) => (
                    <Fragment key={`f${f.id}`}>
                      <span className="rx">· Faktur Pajak</span>
                      <Link className="drl" href={`/tax/faktur/${f.id}`}>
                        <span className="mono">{f.fakturNo}</span>
                      </Link>
                    </Fragment>
                  ))}
                  {taxDocs?.slips.map((x) => (
                    <Fragment key={`s${x.id}`}>
                      <span className="rx">· Bukti Potong</span>
                      <Link className="drl" href={`/tax/withholding-slip/${x.id}`}>
                        <span className="mono">{x.slipNo}</span>
                      </Link>
                    </Fragment>
                  ))}
                </>
              )}
            </Field>
          )}
        </JournalReference>
        {receipt?.status === "Cancelled" && receipt.cancelReason && (
          <p className="fnote">
            <b>Dibatalkan:</b> {receipt.cancelReason}
          </p>
        )}
        {!editing && receipt?.status !== "Cancelled" && (
          <p className="fnote">
            {receipt?.status === "Draft"
              ? "Penerimaan masih Draft — belum membentuk journal, belum masuk Buku Kas & Bank, dan belum mengurangi tagihan."
              : refund
                ? "Diposting: dana tercatat di Buku Kas & Bank. Untuk uang muka, journal membalik Uang Muka Pembelian, PPN Masukan, dan Hutang PPh; untuk kredit retur, Hutang Usaha. Status tagihan uang muka tidak berubah."
              : "Diposting: dana tercatat di Buku Kas & Bank. Untuk uang muka, journal membukukan kewajiban uang muka dan PPN Keluaran; untuk faktur, piutang usaha berkurang. PPh yang dipotong customer dicatat pada tanggal terima; faktur pajak uang muka dan bukti potong PPh dibuat otomatis di menu Pajak."}
          </p>
        )}
      </FormBody>
    </div>
  );

  // ======================================================== lines card
  const waiting = !purpose ? "Pilih Tujuan dulu…" : !h.partner_id ? `Pilih ${purpose.partnerCategory} dulu…` : null;
  const noun = purpose?.docNoun ?? "Tagihan";

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="wallet" size={15} />
        </span>
        <div className="ct">
          <h3>{`${noun} yang ${refund ? "Dikembalikan" : "Dibayar"}`}</h3>
          <p>
            {refund
              ? editing
                ? "Isi nilai yang dikembalikan supplier, termasuk PPN. PPh yang dulu kita potong mengurangi uang yang diterima."
                : "Saldo yang dikembalikan penerimaan ini."
              : editing
              ? "Isi bagian tagihan yang dilunasi. PPh tagihan selalu dipotong darinya, juga untuk pelunasan sebagian; yang diterima adalah sisanya."
              : "Tagihan yang diselesaikan penerimaan ini."}
          </p>
        </div>
        {editing && !waiting && (
          <div className="ph-act" style={{ marginLeft: "auto" }}>
            <button type="button" className="btn sm" onClick={() => setPickerOpen(true)} disabled={!partnerBills.length}>
              <Icon name="plus" size={13} /> Pilih {noun}
            </button>
          </div>
        )}
      </div>
      {errors._lines && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>{errors._lines}</b>
          </div>
        </div>
      )}
      {editing && waiting ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="wallet" size={18} />
          </div>
          <h4>{waiting}</h4>
          <p>Tagihan yang dibayar dipilih setelah Tujuan dan Partner diisi.</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="wallet" size={18} />
          </div>
          {partnerBills.length ? (
            <>
              <h4>Belum ada {noun.toLowerCase()} dipilih</h4>
              <p>
                {partner?.name ?? "Partner ini"} memiliki {partnerBills.length} {noun.toLowerCase()} terbuka. Tekan <b>Pilih {noun}</b>{" "}
                untuk memilih yang {refund ? "dikembalikan" : "dibayar"}.
              </p>
            </>
          ) : (
            <>
              <h4>Tidak ada {noun.toLowerCase()} terbuka</h4>
              <p>
                {partner?.name ?? "Partner ini"} tidak memiliki {noun.toLowerCase()} {refund ? "yang masih bersisa" : "yang diterbitkan dan belum lunas"}.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: (editing ? 680 : 560) + (canWithhold ? 140 : 0) }}>
            <thead>
              <tr>
                <th style={{ minWidth: 220 }}>{noun}</th>
                {editing && (
                  <th className="num" style={{ width: 140 }}>
                    {refund ? "Sisa" : "Sisa Tagihan"}
                  </th>
                )}
                <th className="num" style={{ width: 170 }}>
                  {refund ? "Dikembalikan" : canWithhold ? "Dilunasi" : "Diterima"}
                </th>
                {canWithhold && <th style={{ width: 170 }}>{refund ? "PPh Dibalik" : "PPh Dipotong"}</th>}
                {canWithhold && (
                  <th className="num" style={{ width: 140 }}>
                    Diterima
                  </th>
                )}
                {editing && <th style={{ width: 44 }} />}
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => {
                const b = s.bill;
                const l = lines.find((x) => x.bill.key === b.key);
                const err = errors[`lines.${b.key}`];
                const hasWht = s.whts.length > 0 || b.withholdings.some((w) => w.amount > 0);
                const typed = Number(l?.input.settled) || 0;
                const over = Boolean(l && typed > b.open);
                // The PPN the money typed books; an Invoice's PPN was booked at the Invoice (P243).
                const split = !isInvoiceKind(b.kind) && s.ppn > 0 && (
                  <span className="fulltag">
                    PPN {money(s.ppn)}
                  </span>
                );
                return (
                  <tr key={b.key} className={err || over ? "overrow" : undefined}>
                    <td>
                      <span className="dstack">
                        <span className="d1">
                          <span className={`bdg ${b.kind === "fin_ar_invoice" ? "t-info" : "t-vio"}`}>{SETTLED_DOC_TEXT[b.kind]}</span>{" "}
                          <Link className="drl" href={billHref(b)} target="_blank">
                            <span className="mono">{b.no}</span>
                          </Link>
                        </span>
                        <span className="d2">
                          {b.orderNo} · {refund ? "tgl" : "jt"} {formatDate(b.dueDate)}
                        </span>
                      </span>
                      {err && <span className="overtag">{err}</span>}
                    </td>
                    {editing && (
                      <td className="num">
                        <span className="mny">{money(b.open)}</span>
                      </td>
                    )}
                    <td className="num">
                      {editing && l ? (
                        <>
                          <MoneyInput
                    decimals={scale === 1 ? 0 : 2}
                            size="sm"
                            value={l.input.settled}
                            over={over}
                            ariaLabel={`${refund ? "Dikembalikan" : "Dilunasi"} ${b.no}`}
                            onChange={(v) => setLine(b.key, { settled: v })}
                          />
                          {split}
                        </>
                      ) : (
                        <>
                          <span className="mny">{money(s.settled)}</span>
                          {split}
                        </>
                      )}
                    </td>
                    {canWithhold && (
                      <td>
                        {!hasWht ? (
                          <span className="dash">tidak ada PPh</span>
                        ) : s.whts.length ? (
                          <span className="dstack">
                            {s.whts.map((w) => (
                              <span key={w.key} title={`${formatPct(w.rate)} × DPP ${money(w.dpp)}`}>
                                <span className="lab">{whtLabel(w.key)}</span> <span className="mny">{money(w.amount)}</span>
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="dash">tidak dipotong</span>
                        )}
                      </td>
                    )}
                    {canWithhold && (
                      <td className="num">
                        <span className="mny">{money(s.cash)}</span>
                      </td>
                    )}
                    {editing && (
                      <td>
                        <button type="button" className="iact del" title={`Hapus ${b.no}`} onClick={() => removeLine(b.key)}>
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
      )}
      {shown.length > 0 && (
        // What this receipt moves (P243), as an Invoice states its total: the money received for the bills,
        // the bank charge typed under it, and what reaches the bank.
        <div className="cardfoot">
          <div className="impact">
            <div className="ttl">Penerimaan</div>
            <div className="ir">
              <span>{refund ? "Total dikembalikan supplier" : "Total diterima untuk tagihan"}</span>
              <b>{money(received)}</b>
            </div>
            <div className="ir">
              <span>Biaya bank (ditanggung perusahaan)</span>
              {editing ? (
                <span style={{ width: 160 }}>
                  <MoneyInput
                    decimals={scale === 1 ? 0 : 2}
                    size="sm"
                    value={h.bank_charge}
                    invalid={Boolean(errors.bank_charge)}
                    ariaLabel="Biaya Bank"
                    onChange={(v) => set("bank_charge", v)}
                  />
                </span>
              ) : (
                <b>−{money(charge)}</b>
              )}
            </div>
            {errors.bank_charge && <p className="fnote">{errors.bank_charge}</p>}
            {/* While the Dampak Transaksi card shows it, the box does not repeat it (P243). */}
            {!(status === "Draft" && cashBank) && (
              <div className="ir tot">
                <span>Dana masuk ke bank</span>
                <b>{money(intoBank)}</b>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  // ============================================== Dampak Transaksi card
  // What posting does to the Kas & Bank (P243): its balance now, the money coming in, and its balance after.
  // Only before posting: a posted document is already in the balance.
  const afterPost = cashBank ? cashBank.balance + intoBank : 0;
  const impactCard = shown.length > 0 && status === "Draft" && cashBank && (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="card-h" style={{ borderBottom: 0 }}>
        <span className="ci">
          <Icon name="down" size={15} />
        </span>
        <div className="ct">
          <h3>
            Dampak Transaksi (Penerimaan): <span className="lab">{cashBank.label}</span>
          </h3>
          <p>{cashBank.name}</p>
          <p>(1 entri Buku Kas & Bank)</p>
        </div>
        <span className="txsum">
          <span>
            <i>Saldo Saat Ini</i>
            <b>{money(cashBank.balance)}</b>
          </span>
          <span>
            <i>Dana Masuk ke Bank</i>
            <b>{money(intoBank)}</b>
          </span>
          <span className={afterPost < 0 ? "k neg" : "k"}>
            <i>{afterPost < 0 ? "Kekurangan" : "Saldo Setelah Posting"}</i>
            <b>{money(Math.abs(afterPost))}</b>
          </span>
        </span>
      </div>
    </div>
  );

  // ============================================================ page
  return (
    <>
      <DocumentHeader
        module="Finance"
        trail={[{ label: "Penerimaan", href: "/finance/cash-bank/receipt" }]}
        icon="down"
        number={receipt?.txNo}
        placeholder="Penerimaan Baru"
        status={status}
        statusLabel={{ text: CASH_BANK_TX_STATUS_TEXT[status], tone: CASH_BANK_TX_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <CashReceiptActions id={receipt!.id} subject={`${receipt!.txNo} – ${money(intoBank)}`} status={status} can={can} />
        )}
      </DocumentHeader>

      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[
              { key: "lines", label: "Tagihan", icon: "wallet", count: shown.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard },
            ]}
            foot={impactCard}
          />
        </div>
      </div>
      {cashBank && !cashBank.active && editing && (
        <p className="fnote">Kas & Bank {cashBank.label} sudah nonaktif — pilih yang lain sebelum menyimpan.</p>
      )}
      {pickerOpen && (
        <BillPicker
          bills={partnerBills}
          currency={currency}
          current={picked}
          noun={noun}
          partnerName={partner?.name ?? ""}
          withhold={canWithhold}
          refund={refund}
          onApply={applyPicked}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </>
  );
}

