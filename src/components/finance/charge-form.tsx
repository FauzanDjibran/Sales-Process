"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { DocumentHeader } from "@/components/ui/document-header";
import { JournalReference } from "@/components/ui/journal-reference";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { InvoiceActions } from "@/components/finance/invoice-actions";
import { createPurchaseChargeAction, createSalesChargeAction, updatePurchaseChargeAction, updateSalesChargeAction } from "@/app/actions/charge";
import { CHARGE_BASE, CHARGE_TITLE, CHARGE_TRANSITIONS, computeCharge } from "@/lib/erp/charge-shape";
import { purchaseWithholdingRate } from "@/lib/erp/purchase-order-workflow";
import { INVOICE_STATUS_BADGE, INVOICE_STATUS_TEXT, availableInvoiceActions, type InvoiceAbilities } from "@/lib/erp/ar-invoice-workflow";
import type { PriceMode } from "@/lib/erp/sales-tax";
import type { ArChargeOptions, ArChargeView, ChargeLineInput } from "@/lib/erp/ar-charge";
import type { ApChargeOptions, ApChargeView } from "@/lib/erp/ap-charge";
import { formatDate, formatMoney, formatPct, todayIso } from "@/lib/format";
import Link from "next/link";

/**
 * Tagihan Lain-lain Penjualan / Pembelian (Tagihan-Lain-lain-Plan.md), in three
 * modes. The first screen without help text that only repeats the obvious
 * (§4.1): what stays is what one needs to act — figures, refusals, warnings.
 */

type Mode = "new" | "edit" | "view";
type Line = { charge_type_id: number | null; amount: string; description: string };

const MODE_TEXT: Record<PriceMode, string> = { Exclude: "Exclude PPN", Include: "Include PPN" };
const money = (n: number) => formatMoney(n, "IDR");

function addDays(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type Header = {
  partner_id: number | null;
  charge_date: string;
  payment_term_id: number | null;
  address_id: number | null;
  cash_bank_id: number | null;
  supplier_invoice_no: string;
  supplier_invoice_date: string;
  supplier_tax_invoice_no: string;
  is_taxable: boolean;
  price_mode: PriceMode;
  withholding_tax_id: number | null;
  note: string;
};

export function ChargeForm(
  props:
    | { side: "sales"; mode: Mode; charge: ArChargeView | null; options: ArChargeOptions; can: InvoiceAbilities; payments?: { id: number; txNo: string }[] }
    | { side: "purchase"; mode: Mode; charge: ApChargeView | null; options: ApChargeOptions; can: InvoiceAbilities; payments?: { id: number; txNo: string }[] }
) {
  const { side, mode, can, payments = [] } = props;
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const sales = side === "sales";
  const base = CHARGE_BASE[side];
  const title = CHARGE_TITLE[side];
  const ar = sales ? (props.charge as ArChargeView | null) : null;
  const ap = sales ? null : (props.charge as ApChargeView | null);
  const charge = ar ?? ap;
  const arOpt = sales ? (props.options as ArChargeOptions) : null;
  const apOpt = sales ? null : (props.options as ApChargeOptions);
  const options = props.options;

  const [h, setH] = useState<Header>(() => {
    const blank: Header = {
      partner_id: null,
      charge_date: todayIso(),
      payment_term_id: null,
      address_id: null,
      cash_bank_id: arOpt && arOpt.banks.filter((b) => b.active).length === 1 ? arOpt.banks.find((b) => b.active)!.id : null,
      supplier_invoice_no: "",
      supplier_invoice_date: todayIso(),
      supplier_tax_invoice_no: "",
      is_taxable: true,
      price_mode: "Exclude",
      withholding_tax_id: null,
      note: "",
    };
    if (ar) return { ...blank, ...ar.input, partner_id: ar.input.customer_id };
    if (ap) return { ...blank, ...ap.input, partner_id: ap.input.supplier_id };
    return blank;
  });
  const [lines, setLines] = useState<Line[]>(() =>
    charge ? charge.input.lines.map((l) => ({ charge_type_id: l.charge_type_id, amount: String(l.amount), description: l.description })) : [{ charge_type_id: null, amount: "", description: "" }]
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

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
    touch(String(k));
  };

  const customer = arOpt?.customers.find((c) => c.id === h.partner_id) ?? null;
  const supplier = apOpt?.suppliers.find((s) => s.id === h.partner_id) ?? null;
  const partners = sales ? arOpt!.customers : apOpt!.suppliers;
  const term = options.terms.find((t) => t.id === h.payment_term_id) ?? null;
  // A non-PKP supplier issues no faktur pajak, so its bill carries no PPN (B10).
  const ppnLocked = Boolean(supplier && !supplier.isPkp);
  const taxable = ppnLocked ? false : h.is_taxable;

  const pickPartner = (id: number | null) => {
    const c = arOpt?.customers.find((x) => x.id === id);
    const s = apOpt?.suppliers.find((x) => x.id === id);
    const p = c ?? s;
    setH((x) => ({
      ...x,
      partner_id: id,
      payment_term_id: p?.termId ?? x.payment_term_id,
      price_mode: p?.priceMode ?? x.price_mode,
      address_id: c ? (c.addresses.find((a) => a.isBilling)?.id ?? c.addresses[0]?.id ?? null) : null,
      is_taxable: s && !s.isPkp ? false : x.is_taxable,
    }));
    touch("partner_id", "customer_id", "supplier_id", "address_id", "payment_term_id", "is_taxable");
  };

  const tax = options.taxes.find((t) => t.id === h.withholding_tax_id) ?? null;
  const whtRate = tax ? (supplier ? purchaseWithholdingRate(tax.rate, supplier.hasTaxId) : tax.rate) : null;
  const rates = editing ? options.rates : (charge?.rates ?? null);
  const live = computeCharge({ amounts: lines.map((l) => Number(l.amount) || 0), mode: taxable ? h.price_mode : "Exclude", taxable, rates, withholdingRate: whtRate });
  const f = !editing && charge ? { ...charge.figures, lineDpp: charge.lines.map((l) => l.dpp) } : live;
  const typeOf = (id: number | null) => options.types.find((t) => t.id === id);

  const next = firstStep(availableInvoiceActions("Draft", can), CHARGE_TRANSITIONS[side]);

  async function onSave(step?: string) {
    setSaving(true);
    const payloadLines: ChargeLineInput[] = lines.map((l) => ({ charge_type_id: l.charge_type_id, amount: l.amount, description: l.description }));
    const common = { charge_date: h.charge_date, payment_term_id: h.payment_term_id, is_taxable: taxable, price_mode: h.price_mode, withholding_tax_id: h.withholding_tax_id, note: h.note, lines: payloadLines };
    const result = sales
      ? await (mode === "edit"
          ? updateSalesChargeAction(charge!.id, { ...common, customer_id: h.partner_id, address_id: h.address_id, cash_bank_id: h.cash_bank_id })
          : createSalesChargeAction({ ...common, customer_id: h.partner_id, address_id: h.address_id, cash_bank_id: h.cash_bank_id }))
      : await (mode === "edit"
          ? updatePurchaseChargeAction(charge!.id, { ...common, supplier_id: h.partner_id, supplier_invoice_no: h.supplier_invoice_no, supplier_invoice_date: h.supplier_invoice_date, supplier_tax_invoice_no: h.supplier_tax_invoice_no })
          : createPurchaseChargeAction({ ...common, supplier_id: h.partner_id, supplier_invoice_no: h.supplier_invoice_no, supplier_invoice_date: h.supplier_invoice_date, supplier_tax_invoice_no: h.supplier_tax_invoice_no }));
    setSaving(false);
    if (!result.ok) {
      setErrors({ ...result.errors, partner_id: result.errors.customer_id ?? result.errors.supplier_id ?? "" });
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast(`${title} disimpan`, `${result.chargeNo} · Draft`, "ok");
    router.push(withStep(`${base}/${result.id}`, step));
  }

  const status = charge?.status ?? "Draft";
  const backHref = charge ? `${base}/${charge.id}` : base;
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const opt = <div className="ro nil opt">tidak diisi</div>;
  const partnerErr = errors.partner_id || errors.customer_id || errors.supplier_id;
  const dueDate = !editing && charge ? charge.dueDate : term ? addDays(sales ? h.charge_date : h.supplier_invoice_date, term.days) : "";
  const total = sales ? f.total : f.total - f.pph;

  const header = (
    <div className="card">
      <FormBody>
        <FormSection title="Tagihan">
          <FormRow>
            <Field label={sales ? "Customer" : "Supplier"} span={6} required={editing} error={partnerErr}>
              {editing ? (
                <Combobox
                  value={h.partner_id}
                  options={partners.map((p) => ({ id: p.id, label: p.label, name: p.name, active: p.active }))}
                  placeholder={sales ? "Pilih Customer…" : "Pilih Supplier…"}
                  invalid={Boolean(partnerErr)}
                  onChange={pickPartner}
                />
              ) : (
                ro(
                  <>
                    <span className="lab">{charge?.partnerLabel}</span>
                    <span>{charge?.partnerName}</span>
                  </>
                )
              )}
            </Field>
            <Field label="Tanggal Tagihan" span={3} required={editing} error={errors.charge_date}>
              {editing ? <DateInput value={h.charge_date} invalid={Boolean(errors.charge_date)} onChange={(v) => set("charge_date", v)} /> : ro(formatDate(h.charge_date))}
            </Field>
            <Field label="Jatuh Tempo" span={3}>
              {dueDate ? ro(formatDate(dueDate)) : <div className="ro nil">—</div>}
            </Field>
            {!sales && (
              <>
                <Field label="No. Tagihan Supplier" span={4} required={editing} error={errors.supplier_invoice_no}>
                  {editing ? (
                    <input className={`inp mono${errors.supplier_invoice_no ? " bad" : ""}`} value={h.supplier_invoice_no} onChange={(e) => set("supplier_invoice_no", e.target.value)} />
                  ) : (
                    ro(<span className="mono">{h.supplier_invoice_no}</span>)
                  )}
                </Field>
                <Field label="Tanggal Tagihan Supplier" span={4} required={editing} error={errors.supplier_invoice_date}>
                  {editing ? (
                    <DateInput value={h.supplier_invoice_date} invalid={Boolean(errors.supplier_invoice_date)} onChange={(v) => set("supplier_invoice_date", v)} />
                  ) : (
                    ro(formatDate(h.supplier_invoice_date))
                  )}
                </Field>
                <Field label="No. Faktur Pajak Supplier" span={4}>
                  {editing ? (
                    <input className="inp mono" value={h.supplier_tax_invoice_no} onChange={(e) => set("supplier_tax_invoice_no", e.target.value)} />
                  ) : h.supplier_tax_invoice_no ? (
                    ro(<span className="mono">{h.supplier_tax_invoice_no}</span>)
                  ) : (
                    opt
                  )}
                </Field>
              </>
            )}
            {sales && (
              <Field label="Alamat Penagihan" span={12} required={editing} error={errors.address_id}>
                {editing ? (
                  <Select
                    value={h.address_id ? String(h.address_id) : ""}
                    options={(customer?.addresses ?? []).map((a) => ({ value: String(a.id), label: a.text, hint: a.isBilling ? "Penagihan" : "" }))}
                    placeholder="Pilih Alamat…"
                    waitingFor={customer ? null : "Pilih Customer dulu…"}
                    invalid={Boolean(errors.address_id)}
                    listWidth="wide"
                    onChange={(v) => set("address_id", v ? Number(v) : null)}
                  />
                ) : (
                  ro(ar?.addressText ?? "")
                )}
              </Field>
            )}
            <Field label="Termin Pembayaran" span={4} required={editing} error={errors.payment_term_id}>
              {editing ? (
                <Combobox
                  value={h.payment_term_id}
                  options={options.terms.map((t) => ({ id: t.id, label: t.label, name: t.name, active: t.active }))}
                  placeholder="Pilih Termin…"
                  invalid={Boolean(errors.payment_term_id)}
                  onChange={(v) => set("payment_term_id", v)}
                />
              ) : (
                ro(<span className="lab">{charge?.termLabel}</span>)
              )}
            </Field>
            {sales && (
              <Field label="Rekening Pembayaran" span={8} required={editing} error={errors.cash_bank_id}>
                {editing ? (
                  <Combobox value={h.cash_bank_id} options={arOpt!.banks} placeholder="Pilih Rekening…" invalid={Boolean(errors.cash_bank_id)} onChange={(v) => set("cash_bank_id", v)} />
                ) : (
                  ro(
                    <>
                      <span className="lab">{ar?.bankLabel}</span>
                      <span>{ar?.bankName}</span>
                    </>
                  )
                )}
              </Field>
            )}
          </FormRow>
        </FormSection>
        <FormSection title="Pajak">
          <FormRow>
            <Field label="PPN" span={3} locked={editing && ppnLocked} error={errors.is_taxable}>
              {editing && !ppnLocked ? (
                <label className="chk sm">
                  <input type="checkbox" checked={h.is_taxable} onChange={(e) => set("is_taxable", e.target.checked)} />
                  <span>
                    <span className="ct">Kena PPN</span>
                  </span>
                </label>
              ) : (
                ro(<span className={`bdg ${taxable ? "t-info" : "t-slate"}`}>{taxable ? "Kena PPN" : "Tidak Kena PPN"}</span>)
              )}
            </Field>
            {taxable && (
              <Field label="Mode Harga" span={3} required={editing}>
                {editing ? (
                  <Select
                    value={h.price_mode}
                    options={[
                      { value: "Exclude", label: MODE_TEXT.Exclude },
                      { value: "Include", label: MODE_TEXT.Include },
                    ]}
                    onChange={(v) => set("price_mode", (v || "Exclude") as PriceMode)}
                  />
                ) : (
                  ro(<span className="bdg t-slate">{MODE_TEXT[h.price_mode]}</span>)
                )}
              </Field>
            )}
            <Field label="Jenis PPh" span={6} error={errors.withholding_tax_id}>
              {editing ? (
                <Select
                  value={h.withholding_tax_id ? String(h.withholding_tax_id) : ""}
                  options={[{ value: "", label: "Tanpa PPh" }, ...options.taxes.filter((t) => t.active || t.id === h.withholding_tax_id).map((t) => ({ value: String(t.id), label: `${t.label} · ${formatPct(t.rate)}`, hint: t.name }))]}
                  onChange={(v) => set("withholding_tax_id", v ? Number(v) : null)}
                />
              ) : charge?.withholdingLabel ? (
                ro(
                  <>
                    <span className="lab">{charge.withholdingLabel}</span>
                    {charge.withholdingRate != null && <span>{formatPct(charge.withholdingRate)}</span>}
                  </>
                )
              ) : (
                ro("Tanpa PPh")
              )}
            </Field>
            {!editing && charge?.status === "Posted" && (
              <Field label="Pembayaran" span={12}>
                {ro(
                  <>
                    <span className={`bdg ${charge.paid >= total ? "t-ok" : charge.paid > 0 ? "t-info" : "t-warn"}`}>
                      {charge.paid >= total ? "Lunas" : charge.paid > 0 ? `Sebagian · ${money(charge.paid)}` : "Belum Dibayar"}
                    </span>
                    {payments.map((p) => (
                      <Link key={p.id} className="drl" href={`/finance/cash-bank/${sales ? "receipt" : "payment"}/${p.id}`}>
                        <span className="mono">{p.txNo}</span>
                      </Link>
                    ))}
                  </>
                )}
              </Field>
            )}
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea className="ta" rows={2} value={h.note} onChange={(e) => set("note", e.target.value)} />
              ) : h.note ? (
                <div className="ro multi">{h.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        <JournalReference id={charge?.journal?.id} no={charge?.journal?.no} />
        {charge?.status === "Cancelled" && charge.cancelReason && (
          <p className="fnote">
            <b>Dibatalkan:</b> {charge.cancelReason}
          </p>
        )}
      </FormBody>
    </div>
  );

  const setLine = (i: number, patch: Partial<Line>, ...names: string[]) => {
    setLines((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    touch("_lines", ...names.map((n) => `lines.${i}.${n}`));
  };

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
              <th style={{ width: 260 }}>Jenis Tagihan</th>
              <th>Keterangan</th>
              <th className="num" style={{ width: 170 }}>Nominal</th>
              {editing && <th style={{ width: 44 }} />}
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const errType = errors[`lines.${i}.charge_type_id`];
              const errAmt = errors[`lines.${i}.amount`];
              const t = typeOf(l.charge_type_id);
              return (
                <tr key={i} className={errType || errAmt ? "overrow" : undefined}>
                  <td className="no">{i + 1}</td>
                  <td>
                    {editing ? (
                      <Combobox
                        size="sm"
                        value={l.charge_type_id}
                        options={options.types.filter((x) => x.active || x.id === l.charge_type_id).map((x) => ({ id: x.id, label: x.label, name: x.name, active: x.active }))}
                        placeholder="Pilih Jenis Tagihan…"
                        invalid={Boolean(errType)}
                        onChange={(v) => {
                          const picked = typeOf(v);
                          setLine(i, { charge_type_id: v, description: l.description || picked?.defaultDescription || "" }, "charge_type_id");
                        }}
                      />
                    ) : (
                      <span className="idc">
                        <span className="lab">{charge?.lines[i]?.typeLabel ?? t?.label}</span>
                        <span className="nm">{charge?.lines[i]?.typeName ?? t?.name}</span>
                      </span>
                    )}
                    {errType && <span className="overtag">{errType}</span>}
                  </td>
                  <td>
                    {editing ? (
                      <input className="inp sm" value={l.description} aria-label={`Keterangan ${i + 1}`} onChange={(e) => setLine(i, { description: e.target.value })} />
                    ) : (
                      <span className="d1">{l.description}</span>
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
              setLines((xs) => [...xs, { charge_type_id: null, amount: "", description: "" }]);
              setDirty(true);
            }}
          >
            <Icon name="plus" size={14} /> Tambah Baris
          </button>
        </div>
      )}
    </div>
  );

  const figuresBox = (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="cardfoot multi" style={{ borderTop: 0 }}>
        {f.pph > 0 && (
          <div className="impact">
            <div className="ttl">{sales ? "Estimasi Penerimaan" : "Hutang ke Supplier"}</div>
            <div className="ir">
              <span>Total Tagihan</span>
              <b>{money(f.total)}</b>
            </div>
            <div className="ir">
              <span>
                {(editing ? tax?.label : charge?.withholdingLabel) ?? "PPh"} {formatPct((editing ? whtRate : charge?.withholdingRate) ?? 0)} × DPP {money(f.dpp)}
              </span>
              <b>−{money(f.pph)}</b>
            </div>
            <div className="ir tot">
              <span>{sales ? "Estimasi dana diterima" : "Dibayar ke supplier"}</span>
              <b>{money(f.total - f.pph)}</b>
            </div>
          </div>
        )}
        <div className="impact">
          <div className="ttl">Nilai Tagihan · {taxable ? MODE_TEXT[h.price_mode] : "Tidak Kena PPN"}</div>
          <div className="ir">
            <span>DPP</span>
            <b>{money(f.dpp)}</b>
          </div>
          {taxable && (
            <>
              <div className="ir">
                <span>DPP Nilai Lain ({rates ? `${rates.otherNum}/${rates.otherDen}` : "—"})</span>
                <b>{money(f.dppOther)}</b>
              </div>
              <div className="ir">
                <span>PPN {rates ? formatPct(rates.rate) : "—"}</span>
                <b>{money(f.ppn)}</b>
              </div>
            </>
          )}
          <div className="ir tot">
            <span>Total Tagihan</span>
            <b>{money(f.total)}</b>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Finance"
        trail={[{ label: title, href: base }]}
        icon="file"
        number={charge?.chargeNo}
        placeholder={`${title} Baru`}
        status={status}
        statusLabel={{ text: INVOICE_STATUS_TEXT[status], tone: INVOICE_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <InvoiceActions id={charge!.id} subject={`${charge!.chargeNo} – ${money(total)}`} status={status} can={can} variant={sales ? "sales_charge" : "purchase_charge"} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {header}
          <FormTabs
            tabs={[{ key: "lines", label: "Tagihan", icon: "file", count: lines.length, bad: tabHasError(errors, "_lines", "lines."), content: lineCard }]}
            foot={figuresBox}
          />
        </div>
      </div>
    </>
  );
}

