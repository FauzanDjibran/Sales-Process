"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { MoneyInput } from "@/components/ui/money-input";
import { PercentInput } from "@/components/ui/percent-input";
import { useToast } from "@/components/ui/toast";
import { AdvanceActions } from "@/components/finance/advance-actions";
import { createSalesAdvanceAction, updateSalesAdvanceAction } from "@/app/actions/ar-advance";
import { createPermitAdvanceAction, updatePermitAdvanceAction } from "@/app/actions/permit-advance";
import {
  advanceAmountProblem,
  computeAdvance,
  taxScale,
  type AdvanceAmountType,
  type PriceMode,
} from "@/lib/erp/sales-tax";
import {
  ADVANCE_STATUS_BADGE,
  ADVANCE_STATUS_TEXT,
  AR_ADVANCE_TYPE_TEXT,
  type AdvanceAbilities,
  type AdvanceVariant,
  type ArAdvanceType,
} from "@/lib/erp/ar-advance-workflow";
import type { SalesAdvanceOptions, SalesAdvanceView } from "@/lib/erp/ar-advance";
import type { PermitAdvanceOptions, PermitAdvanceView } from "@/lib/erp/permit-advance";
import { formatTaxId } from "@/lib/erp/partner-shape";
import { formatDate, formatMoney, formatPct, todayIso } from "@/lib/format";
import { BASE_CURRENCY_LABEL } from "@/lib/erp/currency";
import { DocumentHeader } from "@/components/ui/document-header";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { ADVANCE_TRANSITIONS_OF, availableAdvanceActions } from "@/lib/erp/ar-advance-workflow";

/**
 * Uang Muka Penjualan — the AR advance bill, in all three modes: `new`,
 * `edit` (Draft only) and `view` (P54–P58).
 *
 * The PO Customer comes first and decides everything the bill follows —
 * customer, address, PO, mode harga, Kena PPN — laid out as the PO Customer's
 * own header is, then the bill itself, then its value. The order's lines are
 * not copied onto the bill: a bill shows its own figures and links to the
 * order (S13/S14). The order is one line — the bill's Uraian beside the
 * order's total and DPP — and the value drawn from it is typed below (P64).
 *
 * The value is typed as a percent of the order or a flat value, with the same
 * toggle as a PO Customer line's discount (P55), and read in the order's price
 * mode. Every figure is `computeAdvance`, which the Server Action stores from.
 *
 * The AP advance will be this form with the other side's words (P58).
 */

export type AdvanceMode = "new" | "edit" | "view";

type State = {
  order_id: number | null;
  advance_date: string;
  due_date: string;
  cash_bank_id: number | null;
  description: string;
  note: string;
  amount_type: AdvanceAmountType;
  amount_value: string;
};

const MODE_TEXT: Record<PriceMode, string> = { Exclude: "Exclude PPN", Include: "Include PPN" };
const DUE_DAYS = 7;

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The words and routes of each advance bill (P137): Uang Muka Penjualan draws
 * from a PO Customer, Uang Muka Perizinan from a Pengajuan Perizinan's
 * estimate. Same form, same arithmetic; their own tables and actions.
 */
const VARIANT = {
  sales: {
    title: "Uang Muka Penjualan",
    base: "/finance/advance/sales",
    source: "PO Customer",
    sourceDate: "Tanggal PO Customer",
    sourceRoute: "/sales/customer-order",
    sourceHelp: "hanya PO Customer berstatus Open",
    sourceEmpty: "Belum ada PO Customer berstatus Open yang masih punya sisa nilai.",
    section: "Pesanan",
    noun: "pesanan",
    lineNoun: "barang",
    account: "Uang Muka Penjualan",
    lead: "Uang muka atas pesanan",
  },
  permit: {
    title: "Uang Muka Perizinan",
    base: "/finance/advance/permit",
    source: "Pengajuan Perizinan",
    sourceDate: "Tanggal Pengajuan",
    sourceRoute: "/sales/permit",
    sourceHelp: "Open atau Terealisasi, belum ditagih",
    sourceEmpty: "Belum ada Pengajuan Perizinan yang disetujui dan masih punya sisa estimasi.",
    section: "Pengajuan",
    noun: "estimasi",
    lineNoun: "perizinan",
    account: "Uang Muka Perizinan",
    lead: "Uang muka jasa pengurusan perizinan",
  },
} as const;

/** A receipt that names this bill, as its page lists them (P66). */
export type AdvancePayment = { id: number; txNo: string; date: string; status: string; settled: number; direction: "In" | "Out" };

export function AdvanceForm({
  mode,
  advance,
  options,
  can,
  payments = [],
  variant = "sales",
}: {
  mode: AdvanceMode;
  advance: SalesAdvanceView | PermitAdvanceView | null;
  options: SalesAdvanceOptions | PermitAdvanceOptions;
  can: AdvanceAbilities;
  payments?: AdvancePayment[];
  variant?: AdvanceVariant;
}) {
  // A Proforma Invoice is a sales advance bill under another title and number
  // (P361), chosen on the new form and fixed once saved, since it decides the series.
  const [advanceType, setAdvanceType] = useState<ArAdvanceType>(
    advance && "advanceType" in advance ? advance.advanceType : "Advance"
  );
  const proforma = variant === "sales" && advanceType === "Proforma";
  const V = proforma
    ? { ...VARIANT.sales, title: AR_ADVANCE_TYPE_TEXT.Proforma, lead: "Proforma invoice atas pesanan" }
    : VARIANT[variant];
  const descriptionFor = (orderNo: string, poNo: string | null) => `${V.lead} ${orderNo}${poNo ? ` (Ref. ${poNo})` : ""}`;
  // Both sources share the fields the form reads (PermitAdvanceSource mirrors AdvanceSourceOrder).
  const orders = options.orders as SalesAdvanceOptions["orders"];
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";

  const [s, setS] = useState<State>(() => {
    if (advance) {
      const i = advance.input;
      return {
        order_id: Number(i.order_id),
        advance_date: i.advance_date,
        due_date: i.due_date,
        cash_bank_id: Number(i.cash_bank_id),
        description: i.description,
        note: i.note,
        amount_type: i.amount_type as AdvanceAmountType,
        amount_value: String(i.amount_value),
      };
    }
    const today = todayIso();
    const banks = options.banks.filter((b) => b.active);
    return {
      order_id: null,
      advance_date: today,
      due_date: addDays(today, DUE_DAYS),
      cash_bank_id: banks.length === 1 ? banks[0].id : null,
      description: "",
      note: "",
      amount_type: "Percent",
      amount_value: "",
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const order = orders.find((o) => o.id === s.order_id) ?? null;
  // The bill follows its order's currency (MC3); a Perizinan one is always rupiah.
  const currency = (order && "currency" in order ? order.currency : null) ?? BASE_CURRENCY_LABEL;
  const scale = taxScale(currency);
  const money = (n: number) => formatMoney(n, currency);
  // Only a bank in the bill's currency can print on it (MC14).
  const banks = options.banks.filter((b) => !("currency" in b) || b.currency === currency);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof State>(k: K, v: State[K]) => {
    setS((x) => ({ ...x, [k]: v }));
    touch(k === "amount_type" ? "amount_value" : k);
  };

  /** Choosing the order fills what the bill follows from it. */
  const pickOrder = (id: number | null) => {
    const o = orders.find((x) => x.id === id) ?? null;
    setS((x) => {
      const prev = orders.find((y) => y.id === x.order_id);
      const auto = !x.description || (prev && x.description === descriptionFor(prev.orderNo, prev.poNo));
      return {
        ...x,
        order_id: id,
        description: o && auto ? descriptionFor(o.orderNo, o.poNo) : x.description,
        // A Perizinan advance is usually billed in full (Z11), and a Proforma
        // Invoice bills the rest (P361): both start on all that is left; an
        // Uang Muka starts empty.
        ...((variant === "permit" || proforma) && o && o.left > 0
          ? o.drawn === 0
            ? { amount_type: "Percent" as const, amount_value: "100" }
            : { amount_type: "Amount" as const, amount_value: String(o.left) }
          : { amount_value: "" }),
      };
    });
    touch("order_id", "description", "amount_value");
  };

  const typed = Number(s.amount_value) || 0;
  // A stored bill shows the rate it carries; one being edited previews the
  // rate in force, which its save will snapshot (P60).
  const rates = mode === "view" ? (advance?.rates ?? null) : options.ppnRates;
  const figures = order ? computeAdvance({ basis: order.basis, type: s.amount_type, typed, rates, scale }) : null;
  const factor = rates ? `${rates.otherNum}/${rates.otherDen}` : "—";
  const ratePct = rates ? formatPct(rates.rate) : "—";
  const over =
    editing && order && typed > 0
      ? advanceAmountProblem(s.amount_type, typed, order.value, order.left, scale) !== null
      : false;

  const fillRest = () => {
    if (!order) return;
    setS((x) =>
      order.drawn === 0
        ? { ...x, amount_type: "Percent", amount_value: "100" }
        : { ...x, amount_type: "Amount", amount_value: String(order.left) }
    );
    touch("amount_value");
  };

  // Every editable document is a Draft, so its next step is the Draft's (P309).
  const next = firstStep(availableAdvanceActions("Draft", can), ADVANCE_TRANSITIONS_OF[variant]);

  async function onSave(step?: string) {
    setSaving(true);
    const input = { ...s, amount_value: typed, advance_type: advanceType };
    const result =
      variant === "permit"
        ? mode === "edit"
          ? await updatePermitAdvanceAction(advance!.id, input)
          : await createPermitAdvanceAction(input)
        : mode === "edit"
          ? await updateSalesAdvanceAction(advance!.id, input)
          : await createSalesAdvanceAction(input);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.errors);
      const n = Object.keys(result.errors).filter((k) => !k.startsWith("_")).length;
      toast(
        result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan",
        result.errors._form ?? `${n} field perlu diperbaiki.`,
        "err"
      );
      return;
    }
    setDirty(false);
    toast(`${proforma ? "Proforma invoice" : "Tagihan uang muka"} disimpan`, `${result.advanceNo} · Draft`, "ok");
    router.push(withStep(`${V.base}/${result.id}`, step));
  }

  const status = advance?.status ?? "Draft";
  const backHref = advance ? `${V.base}/${advance.id}` : V.base;
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (text?: string) => <div className={`ro nil${text || editing ? "" : " opt"}`}>{text ?? "tidak diisi"}</div>;
  const waitOrder = `menunggu ${V.source}`;

  const taxStatus = order
    ? [order.isPkp ? "PKP" : "Non-PKP", order.basis.vatCollector ? "Pemungut PPN" : null, order.collectsPph22 ? "Pemungut PPh 22" : null].filter(
        (x): x is string => Boolean(x)
      )
    : null;
  /** A value that follows from the order, or a wait while none is chosen. */
  const fromOrder = (node: (o: NonNullable<typeof order>) => React.ReactNode, empty?: string) =>
    order ? node(order) ?? nil(empty) : nil(waitOrder);

  // ======================================================= header card
  //
  // The order's side reads exactly as the PO Customer's own header does —
  // Customer, Pesanan, Harga & Pajak, the same fields in the same places — so
  // a reader who knows one page finds everything on the other (P64). Only
  // the Tagihan section is the bill's own.
  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Customer">
          <FormRow>
            <Field label="Customer" span={6}>
              {fromOrder((o) =>
                ro(
                  <>
                    <span className="lab">{o.customerLabel}</span>
                    <span>{o.customerName}</span>
                  </>
                )
              )}
            </Field>
            <Field label={order?.taxIdType === "NIK" ? "NIK Pembeli" : "NPWP Pembeli"} span={3}>
              {fromOrder((o) => (o.taxId ? ro(<span className="mono">{formatTaxId(o.taxId)}</span>) : null))}
            </Field>
            <Field label="Status Pajak" span={3}>
              {/* One badge each, free to wrap, so three statuses never run out of a 3-column field. */}
              {fromOrder(() => (
                <div className="ro" style={{ flexWrap: "wrap", rowGap: 4 }}>
                  {taxStatus!.map((t) => (
                    <span key={t} className="bdg t-slate">
                      {t}
                    </span>
                  ))}
                </div>
              ))}
            </Field>
            <Field label="Alamat" span={12} help={editing && order ? `dari ${V.source}` : undefined}>
              {fromOrder((o) => ro(<span>{o.addressText}</span>))}
            </Field>
          </FormRow>
        </FormSection>

        <FormSection title={V.section}>
          <FormRow>
            <Field
              label={V.source}
              span={3}
              required={mode === "new"}
              locked={mode === "edit"}
              help={mode === "new" ? V.sourceHelp : undefined}
              error={errors.order_id}
            >
              {mode === "new" ? (
                <Combobox
                  value={s.order_id}
                  options={orders
                    .filter((o) => o.left > 0)
                    .map((o) => ({ id: o.id, label: o.orderNo, name: o.customerName, active: true }))}
                  placeholder={`Pilih ${V.source}…`}
                  emptyText={V.sourceEmpty}
                  invalid={Boolean(errors.order_id)}
                  onChange={pickOrder}
                />
              ) : order ? (
                ro(
                  <Link className="drl" href={`${V.sourceRoute}/${order.id}`}>
                    <span className="mono">{order.orderNo}</span>
                  </Link>
                )
              ) : (
                nil()
              )}
            </Field>
            <Field label={V.sourceDate} span={3}>
              {fromOrder((o) => ro(formatDate(o.orderDate)))}
            </Field>
            <Field label="No. Referensi Customer" span={3}>
              {fromOrder((o) => (o.poNo ? ro(<span className="mono">{o.poNo}</span>) : null))}
            </Field>
            <Field label="Tanggal Referensi" span={3}>
              {fromOrder((o) => (o.poDate ? ro(formatDate(o.poDate)) : null))}
            </Field>
            <Field label="Termin Pembayaran" span={3}>
              {fromOrder((o) =>
                ro(
                  <>
                    <span className="lab">{o.termLabel}</span>
                    <span>{o.termName}</span>
                  </>
                )
              )}
            </Field>
            <Field label="Salesperson" span={6}>
              {fromOrder((o) => (o.salesperson ? ro(o.salesperson) : null))}
            </Field>
          </FormRow>
        </FormSection>

        <FormSection title="Harga & Pajak">
          <FormRow>
            <Field label="PPN" span={4}>
              {fromOrder((o) =>
                ro(
                  <span className={`bdg ${o.basis.taxable ? "t-info" : "t-slate"}`}>
                    {o.basis.taxable ? "Kena PPN" : "Tidak Kena PPN"}
                  </span>
                )
              )}
            </Field>
            {order?.basis.taxable && (
              <Field label="Mode Harga" span={4}>
                {ro(<span className="bdg t-slate">{MODE_TEXT[order.basis.mode]}</span>)}
              </Field>
            )}
          </FormRow>
        </FormSection>

        <FormSection title="Tagihan">
          <FormRow>
            {variant === "sales" && (
              <Field
                label="Jenis Tagihan"
                span={12}
                locked={mode === "edit"}
                help={mode === "new" ? "menentukan judul dan nomor tagihan" : undefined}
              >
                {mode === "new" ? (
                  <span className="dtog" role="group" aria-label="Jenis tagihan">
                    {(["Advance", "Proforma"] as ArAdvanceType[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        className={advanceType === t ? "on" : undefined}
                        onClick={() => {
                          setAdvanceType(t);
                          setDirty(true);
                        }}
                      >
                        {AR_ADVANCE_TYPE_TEXT[t]}
                      </button>
                    ))}
                  </span>
                ) : (
                  ro(<span className="bdg t-slate">{AR_ADVANCE_TYPE_TEXT[advanceType]}</span>)
                )}
              </Field>
            )}
            <Field label="Tanggal Tagihan" span={3} required={editing} error={errors.advance_date}>
              {editing ? (
                <DateInput
                  value={s.advance_date}
                  invalid={Boolean(errors.advance_date)}
                  onChange={(v) => set("advance_date", v)}
                />
              ) : (
                ro(formatDate(s.advance_date))
              )}
            </Field>
            <Field label="Jatuh Tempo" span={3} required={editing} error={errors.due_date}>
              {editing ? (
                <DateInput value={s.due_date} invalid={Boolean(errors.due_date)} onChange={(v) => set("due_date", v)} />
              ) : (
                ro(
                  <>
                    {formatDate(s.due_date)}
                    {status === "Issued" && s.due_date < todayIso() && (
                      <span className="bdg t-bad">Lewat jatuh tempo</span>
                    )}
                  </>
                )
              )}
            </Field>
            <Field
              label="Rekening Pembayaran"
              span={6}
              required={editing}
              help={editing ? "tercetak pada tagihan" : undefined}
              error={errors.cash_bank_id}
            >
              {editing ? (
                <Combobox
                  value={s.cash_bank_id}
                  options={banks}
                  placeholder="Pilih Rekening…"
                  invalid={Boolean(errors.cash_bank_id)}
                  onChange={(v) => set("cash_bank_id", v)}
                />
              ) : (
                ro(
                  <>
                    <span className="lab">{advance?.bankLabel}</span>
                    <span>{advance?.bankName}</span>
                  </>
                )
              )}
            </Field>
            {!editing && (advance?.status === "Issued" || (advance?.status === "Closed" && payments.length > 0)) && (
              <Field label="Pembayaran" span={12}>
                {payments.length
                  ? ro(
                      <>
                        {(() => {
                          const paid = advance.paid;
                          const total = advance.figures.total;
                          return (
                            <span className={`bdg ${paid >= total ? "t-ok" : paid > 0 ? "t-info" : "t-warn"}`}>
                              {paid >= total ? "Lunas" : paid > 0 ? `Sebagian · ${money(paid)}` : "Belum Dibayar"}
                            </span>
                          );
                        })()}
                        {payments.map((p) => (
                          // A fragment, not a span: the row's flex gap spaces each part.
                          <Fragment key={p.id}>
                            <span className="rx">·</span>
                            <Link className="drl" href={`/finance/cash-bank/${p.direction === "In" ? "receipt" : "payment"}/${p.id}`}>
                              <span className="mono">{p.txNo}</span>
                            </Link>
                            <span className="rx">
                              {p.direction === "Out" && "dikembalikan "}
                              {p.status === "Posted" ? money(p.settled) : p.status === "Draft" ? "draft" : "dibatalkan"}
                            </span>
                          </Fragment>
                        ))}
                      </>
                    )
                  : nil("belum dibayar")}
              </Field>
            )}
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea
                  className="ta"
                  rows={2}
                  value={s.note}
                  placeholder="Catatan internal, tidak tercetak…"
                  onChange={(e) => set("note", e.target.value)}
                />
              ) : s.note ? (
                <div className="ro multi">{s.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        {(advance?.status === "Cancelled" || advance?.status === "Closed") && advance.cancelReason && (
          <p className="fnote">
            <b>{ADVANCE_STATUS_TEXT[advance.status]}:</b> {advance.cancelReason}
          </p>
        )}
        {!editing && advance?.status !== "Cancelled" && advance?.status !== "Closed" && (
          <p className="fnote">
            {advance?.status === "Draft"
              ? "Tagihan masih Draft — belum dikirim ke customer dan masih dapat diubah. Menerbitkan tagihan tidak membentuk journal."
              : `Tagihan sudah diterbitkan. Tagihan uang muka bukan transaksi, sehingga tidak membentuk journal: kas, ${V.account} dan PPN Keluaran dicatat saat pembayarannya diterima di menu Penerimaan Kas & Bank.`}
          </p>
        )}
      </FormBody>
    </div>
  );

  // ======================================================== basis card
  //
  // The order as one line — its Uraian, what it is worth and its DPP — then
  // the one value the bill draws from it (P64), the shape the simulation's
  // Uang Muka Perizinan gives its pengajuan.
  const inclusive = Boolean(order?.basis.taxable && order.basis.mode === "Include");
  // A Proforma Invoice reads as a bill, not an advance (P361); its arithmetic is the same.
  const drawnWord = proforma ? "Nilai Ditagih" : "Uang Muka Ditarik";
  const valueLabel = !order
    ? proforma ? "Nilai Tagihan" : "Nilai Uang Muka"
    : !order.basis.taxable
      ? `${drawnWord} (tanpa PPN)`
      : inclusive
        ? `${drawnWord} (termasuk PPN)`
        : `${drawnWord} (DPP)`;
  const basisTitle = proforma ? "Dasar Tagihan" : "Dasar Uang Muka";
  const totalTitle = proforma ? "Total Proforma Invoice" : "Total Tagihan Uang Muka";
  const orderValueLabel = !order || !order.basis.taxable ? `nilai ${V.noun}` : inclusive ? `total ${V.noun}` : `DPP ${V.noun}`;
  const roomHelp =
    editing && order
      ? `maks ${money(order.left)}${order.drawn ? ` — ${money(order.drawn)} sudah ditagih uang muka lain` : ""}`
      : undefined;

  const basisCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="calc" size={15} />
        </span>
        <div className="ct">
          <h3>{basisTitle}</h3>
          <p>
            {!order
              ? `Nilai ${V.noun} dari ${V.source} yang dipilih menjadi dasar uang muka.`
              : !order.basis.taxable
                ? `${V.section} sebagai satu baris, lalu satu nilai uang muka yang ditarik darinya. Tanpa PPN.`
                : inclusive
                  ? `${V.section} sebagai satu baris, lalu satu nilai uang muka yang ditarik darinya (sudah termasuk PPN). DPP, DPP Nilai Lain dan PPN dihitung dari nilai itu.`
                  : `${V.section} sebagai satu baris, lalu satu nilai uang muka yang ditarik darinya (sebelum PPN). DPP Nilai Lain dan PPN dihitung dari nilai itu.`}
          </p>
        </div>
      </div>
      {!order ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="box" size={18} />
          </div>
          <h4>Menunggu {V.source}</h4>
          <p>Nilai {V.noun} tampil di sini; uang muka ditarik dari nilai itu.</p>
        </div>
      ) : (
        <>
          <div className="tw">
            <table className="grid ltab" style={{ minWidth: 570 }}>
              <thead>
                <tr>
                  <th style={{ width: 34 }}>No</th>
                  <th>Uraian pada Tagihan</th>
                  <th className="num" style={{ width: 150 }}>Total {V.section}</th>
                  <th className="num" style={{ width: 160 }}>DPP (sebelum pajak)</th>
                </tr>
              </thead>
              <tbody>
                <tr className={errors.description ? "overrow" : undefined}>
                  <td className="no">1</td>
                  <td>
                    <span className="dstack">
                      {editing ? (
                        <input
                          className={`inp sm${errors.description ? " bad" : ""}`}
                          value={s.description}
                          placeholder={`mis. ${V.lead} …`}
                          autoComplete="off"
                          aria-label="Uraian pada Tagihan"
                          onChange={(e) => set("description", e.target.value)}
                        />
                      ) : (
                        <span className="d1" title={s.description}>
                          {s.description}
                        </span>
                      )}
                      <span className="d2">
                        {order.orderNo}
                        {order.poNo ? ` · Ref. ${order.poNo}` : ""} · {order.lineCount} {V.lineNoun}
                      </span>
                    </span>
                    {errors.description && <span className="overtag">{errors.description}</span>}
                  </td>
                  <td className="num">
                    <span className="mny">{money(order.basis.total)}</span>
                  </td>
                  <td className="num">
                    <span className="mny">{money(order.basis.dpp)}</span>
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="totrow">
                  <td colSpan={3} style={{ textAlign: "right" }}>
                    Total DPP {V.noun}
                  </td>
                  <td className="num">
                    <span className="mny big">{money(order.basis.dpp)}</span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <FormBody>
            <FormRow>
              <Field label={valueLabel} span={6} required={editing} help={roomHelp} error={errors.amount_value}>
                {editing ? (
                  <div className="dcell">
                    <span className="dtog" role="group" aria-label="Cara mengisi nilai uang muka">
                      {(["Percent", "Amount"] as AdvanceAmountType[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={s.amount_type === t ? "on" : undefined}
                          onClick={() => {
                            if (s.amount_type === t) return;
                            setS((x) => ({ ...x, amount_type: t, amount_value: "" }));
                            touch("amount_value");
                          }}
                        >
                          {t === "Percent" ? "%" : "Nominal"}
                        </button>
                      ))}
                    </span>
                    {s.amount_type === "Percent" ? (
                      <PercentInput
                        value={s.amount_value}
                        invalid={Boolean(errors.amount_value) || over}
                        ariaLabel={valueLabel}
                        onChange={(v) => set("amount_value", v)}
                      />
                    ) : (
                      <MoneyInput
                        value={s.amount_value}
                        decimals={scale === 1 ? 0 : 2}
                        invalid={Boolean(errors.amount_value)}
                        over={over}
                        ariaLabel={valueLabel}
                        onChange={(v) => set("amount_value", v)}
                      />
                    )}
                    <button type="button" className="btn sm" onClick={fillRest} disabled={order.left <= 0}>
                      Sisa
                    </button>
                  </div>
                ) : (
                  ro(<span className="mny">{s.amount_type === "Percent" ? formatPct(typed) : money(typed)}</span>)
                )}
              </Field>
              <Field label="Nilai Ditarik" span={6}>
                {figures && figures.amount > 0
                  ? ro(
                      <>
                        <span className="mny">{money(figures.amount)}</span>
                        <span className="rx">
                          {formatPct(figures.percent)} dari {orderValueLabel} {money(order.value)}
                        </span>
                      </>
                    )
                  : nil("belum diisi")}
              </Field>
            </FormRow>
          </FormBody>
          {figures && (
            <div className="cardfoot multi">
              {(figures.withholdingTotal > 0 || figures.collectedPpn > 0) && (
                <div className="impact">
                  <div className="ttl">Estimasi Penerimaan</div>
                  <div className="ir">
                    <span>{totalTitle}</span>
                    <b>{money(figures.total)}</b>
                  </div>
                  {figures.withholdings.map((w) => (
                    <div className="ir" key={w.key}>
                      <span>
                        {order.withholdingLabels[w.key] ?? "PPh"} {formatPct(w.rate)} × DPP {money(w.dpp)}
                      </span>
                      <b>−{money(w.amount)}</b>
                    </div>
                  ))}
                  {figures.collectedPpn > 0 && (
                    <div className="ir">
                      <span>PPN dipungut pembeli (WAPU)</span>
                      <b>−{money(figures.collectedPpn)}</b>
                    </div>
                  )}
                  <div className="ir tot">
                    <span>Estimasi dana diterima</span>
                    <b>{money(figures.expectedReceipt)}</b>
                  </div>
                </div>
              )}
              <div className="impact">
                <div className="ttl">
                  Perhitungan Uang Muka · {order.basis.taxable ? MODE_TEXT[order.basis.mode] : "Tidak Kena PPN"}
                </div>
                <div className="ir">
                  <span>DPP {V.noun}</span>
                  <b>{money(order.basis.dpp)}</b>
                </div>
                {order.basis.taxable ? (
                  <>
                    {inclusive && (
                      <div className="ir">
                        <span>Uang muka ditarik (termasuk PPN)</span>
                        <b>{money(figures.amount)}</b>
                      </div>
                    )}
                    <div className="ir">
                      <span>
                        {inclusive ? "DPP uang muka = nilai − PPN" : "Uang muka ditarik (DPP)"} · {formatPct(figures.percent)}
                      </span>
                      <b>{money(figures.dpp)}</b>
                    </div>
                    <div className="ir">
                      <span>DPP Nilai Lain ({factor})</span>
                      <b>{money(figures.dppOther)}</b>
                    </div>
                    <div className="ir">
                      <span>PPN {ratePct} × DPP Nilai Lain</span>
                      <b>{money(figures.ppn)}</b>
                    </div>
                    {inclusive && figures.total !== figures.amount && (
                      <div className="ir est">
                        <span>Pembulatan PPN (diserap DPP)</span>
                        <b>−{money(figures.amount - figures.total)}</b>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="ir">
                      <span>Uang muka ditarik · {formatPct(figures.percent)}</span>
                      <b>{money(figures.dpp)}</b>
                    </div>
                    <div className="ir">
                      <span>PPN</span>
                      <b>Tidak Kena PPN</b>
                    </div>
                  </>
                )}
                <div className="ir tot">
                  <span>{totalTitle}</span>
                  <b>{money(figures.total)}</b>
                </div>
                {!editing && (
                  <div className="ir est">
                    <span>Sisa {orderValueLabel} setelah tagihan ini</span>
                    <b>{money(order.left - (status === "Cancelled" ? 0 : figures.amount))}</b>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );

  // ============================================================ page
  return (
    <>
      <DocumentHeader
        module="Finance"
        trail={[{ label: V.title, href: V.base }]}
        icon="wallet"
        number={advance?.advanceNo}
        placeholder={`${V.title} Baru`}
        status={status}
        statusLabel={{ text: ADVANCE_STATUS_TEXT[status], tone: ADVANCE_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <AdvanceActions
            id={advance!.id}
            subject={`${advance!.advanceNo} – ${money(advance!.figures.total)}`}
            status={status}
            can={can}
            figures={advance!.figures}
            variant={variant}
          />
        )}
      </DocumentHeader>

      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[
              { key: "lines", label: basisTitle, icon: "calc", bad: tabHasError(errors, "amount_value", "description"), content: basisCard },
            ]}
          />
        </div>
      </div>
    </>
  );
}
