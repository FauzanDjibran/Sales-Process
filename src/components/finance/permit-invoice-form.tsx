"use client";

import { useState } from "react";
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
import { InvoiceActions } from "@/components/finance/invoice-actions";
import { createPermitInvoiceAction, updatePermitInvoiceAction } from "@/app/actions/permit-invoice";
import { advancePpnUsed, computeInvoice, type PriceMode } from "@/lib/erp/sales-tax";
import { INVOICE_STATUS_BADGE, INVOICE_STATUS_TEXT, type InvoiceAbilities } from "@/lib/erp/ar-invoice-workflow";
import type { PermitInvoiceOptions, PermitInvoiceView } from "@/lib/erp/permit-invoice";
import { PermitRealizationPicker } from "@/components/finance/permit-realization-picker";
import { formatDate, formatMoney, formatPct, todayIso } from "@/lib/format";
import { DocumentHeader } from "@/components/ui/document-header";
import { JournalReference } from "@/components/ui/journal-reference";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { PERMIT_INVOICE_TRANSITIONS, availableInvoiceActions } from "@/lib/erp/ar-invoice-workflow";

/**
 * Invoice Perizinan (P137, P397 step 5), in three modes. Issued Realisasi of
 * one Pengajuan, picked in *Pilih Realisasi* and billed as **one line** — the
 * Uraian the customer sees — at the sum of their DPP (RZ16). The
 * Pengajuan's own Uang Muka is picked with the DPP used, its PPN recalculated
 * (P118); every figure is `computeInvoice` over that one line, the function
 * Posting stores from.
 */

export type PermitInvoiceMode = "new" | "edit" | "view";

type Ded = { ar_item_id: number; dpp_used: string };

const MODE_TEXT: Record<PriceMode, string> = { Exclude: "Exclude PPN", Include: "Include PPN" };
const money = (n: number) => formatMoney(n, "IDR");
const describe = (productName: string, nos: string[]) => `Jasa pengurusan perizinan — ${productName}${nos.length ? ` · realisasi ${nos.join(", ")}` : ""}`;

function addDays(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function PermitInvoiceForm({
  mode,
  invoice,
  options,
  can,
  payments = [],
}: {
  mode: PermitInvoiceMode;
  invoice: PermitInvoiceView | null;
  options: PermitInvoiceOptions;
  can: InvoiceAbilities;
  payments?: { id: number; txNo: string; status: string; settled: number }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";

  const [h, setH] = useState(() =>
    invoice
      ? { ...invoice.input, permit_request_id: Number(invoice.input.permit_request_id) }
      : {
          permit_request_id: null as number | null,
          realization_ids: [] as number[],
          invoice_date: todayIso(),
          address_id: null as number | null,
          cash_bank_id: options.banks.filter((b) => b.active).length === 1 ? options.banks.find((b) => b.active)!.id : (null as number | null),
          description: "",
          note: "",
        }
  );
  const [deds, setDeds] = useState<Ded[]>(() => (invoice?.deductions ?? []).map((d) => ({ ar_item_id: d.ar_item_id, dpp_used: String(d.dpp_used) })));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);

  const source = options.sources.find((s) => s.id === h.permit_request_id) ?? null;
  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };

  /** DPP of the Realisasi billed (RZ16). */
  const dppOf = (s: PermitInvoiceOptions["sources"][number] | null, ids: number[]) => (s?.realizations ?? []).filter((r) => ids.includes(r.id)).reduce((a, r) => a + r.dpp, 0);

  /** Choosing the Pengajuan takes all its unbilled Realisasi; see `bill`. */
  const pick = (id: number | null) => {
    const s = options.sources.find((x) => x.id === id) ?? null;
    bill(s, s ? s.realizations.map((r) => r.id) : [], { permit_request_id: id, address_id: s ? (s.addresses.find((a) => a.isBilling)?.id ?? s.addressId) : null });
    touch("permit_request_id", "address_id");
  };

  /** The Realisasi billed fill the Uraian and the Uang Muka as far as they reach (Z16). */
  const bill = (s: PermitInvoiceOptions["sources"][number] | null, ids: number[], extra: Partial<typeof h> = {}) => {
    const nos = (s?.realizations ?? []).filter((r) => ids.includes(r.id)).map((r) => r.realizationNo);
    setH((x) => ({ ...x, ...extra, realization_ids: ids, description: s ? describe(s.productName, nos) : "" }));
    let room = s ? computeInvoice({ lines: [line(s, dppOf(s, ids))], mode: "Exclude", taxable: s.basis.taxable, rates: s.rates, advanceUsed: 0 }).dpp : 0;
    const next: Ded[] = [];
    for (const a of s?.advances ?? []) {
      const take = Math.min(Math.max(0, a.balance - a.reserved), room);
      if (take > 0) {
        next.push({ ar_item_id: a.id, dpp_used: String(take) });
        room -= take;
      }
    }
    setDeds(next);
    touch("realization_ids", "description", "_deductions");
  };

  const rates = source?.rates ?? null;
  const advanceUsed = deds.reduce((a, d) => a + (Number(d.dpp_used) || 0), 0);
  const advancePpn = deds.reduce((a, d) => {
    const item = source?.advances.find((x) => x.id === d.ar_item_id);
    return a + (item && source?.basis.taxable ? advancePpnUsed({ rates, usedBefore: item.original - item.balance, used: Number(d.dpp_used) || 0 }) : 0);
  }, 0);
  const figures = source
    ? computeInvoice({ lines: [line(source, dppOf(source, h.realization_ids))], mode: "Exclude", taxable: source.basis.taxable, rates: source.rates, advanceUsed, advancePpn })
    : null;
  const shown = mode === "view" && invoice ? invoice.figures : null;

  // Every editable document is a Draft, so its next step is the Draft's (P309).
  const next = firstStep(availableInvoiceActions("Draft", can), PERMIT_INVOICE_TRANSITIONS);

  async function onSave(step?: string) {
    setSaving(true);
    const payload = deds.map((d) => ({ ar_item_id: d.ar_item_id, dpp_used: Number(d.dpp_used) || 0 }));
    const result =
      mode === "edit" ? await updatePermitInvoiceAction(invoice!.id, h, payload) : await createPermitInvoiceAction(h, payload);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._deductions ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Invoice Perizinan disimpan", `${result.invoiceNo} · Draft`, "ok");
    router.push(withStep(`/finance/invoice/permit/${result.id}`, step));
  }

  const status = invoice?.status ?? "Draft";
  const backHref = invoice ? `/finance/invoice/permit/${invoice.id}` : "/finance/invoice/permit";
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (t?: string) => <div className={`ro nil${t || editing ? "" : " opt"}`}>{t ?? "tidak diisi"}</div>;
  const wait = "menunggu Pengajuan";

  const header = (
    <div className="card">
      <FormBody>
        <FormSection title="Pengajuan">
          <FormRow>
            <Field
              label="Pengajuan Perizinan"
              span={6}
              required={mode === "new"}
              locked={mode === "edit"}
              help={mode === "new" ? "Realisasi yang belum ditagih" : undefined}
              error={errors.permit_request_id}
            >
              {mode === "new" ? (
                <Combobox
                  value={h.permit_request_id}
                  options={options.sources.map((s) => ({ id: s.id, label: s.orderNo, name: `${s.customerName} · ${s.productName}`, active: true }))}
                  placeholder="Pilih Pengajuan Perizinan…"
                  emptyText="Belum ada Pengajuan Perizinan terealisasi yang belum ditagih."
                  invalid={Boolean(errors.permit_request_id)}
                  onChange={pick}
                />
              ) : source ? (
                ro(
                  <>
                    <Link className="drl" href={`/sales/permit/${source.id}`}>
                      <span className="mono">{source.orderNo}</span>
                    </Link>
                  </>
                )
              ) : (
                nil()
              )}
            </Field>
            <Field label="Customer" span={6}>
              {source
                ? ro(
                    <>
                      <span className="lab">{source.customerLabel}</span>
                      <span>{source.customerName}</span>
                    </>
                  )
                : nil(wait)}
            </Field>
            <Field label="Alamat Penagihan" span={12} required={editing} error={errors.address_id}>
              {editing ? (
                <Select
                  value={h.address_id ? String(h.address_id) : ""}
                  options={(source?.addresses ?? []).map((a) => ({ value: String(a.id), label: a.text, hint: a.isBilling ? "Penagihan" : "" }))}
                  placeholder="Pilih Alamat…"
                  waitingFor={source ? null : "Pilih Pengajuan dulu…"}
                  invalid={Boolean(errors.address_id)}
                  listWidth="wide"
                  onChange={(v) => {
                    setH((x) => ({ ...x, address_id: v ? Number(v) : null }));
                    touch("address_id");
                  }}
                />
              ) : (
                ro(source?.addresses.find((a) => a.id === h.address_id)?.text ?? "")
              )}
            </Field>
            <Field label="PPN" span={4}>
              {source
                ? ro(
                    <span className={`bdg ${source.basis.taxable ? "t-info" : "t-slate"}`}>
                      {source.basis.taxable ? `Kena PPN · ${MODE_TEXT[source.basis.mode]}` : "Tidak Kena PPN"}
                    </span>
                  )
                : nil(wait)}
            </Field>
            <Field label="Jenis PPh" span={4}>
              {source?.withholdingTaxId
                ? ro(
                    <>
                      <span className="lab">{source.withholdingLabels[String(source.withholdingTaxId)]}</span>
                      <span>{formatPct(source.withholdingRate ?? 0)}</span>
                    </>
                  )
                : nil(source ? "Tanpa PPh" : wait)}
            </Field>
            <Field label="Termin Pembayaran" span={4}>
              {source ? ro(<span className="lab">{source.termLabel}</span>) : nil(wait)}
            </Field>
          </FormRow>
        </FormSection>
        <FormSection title="Invoice">
          <FormRow>
            <Field label="Tanggal Invoice" span={3} required={editing} help={editing ? "juga tanggal faktur pajak" : undefined} error={errors.invoice_date}>
              {editing ? (
                <DateInput
                  value={h.invoice_date}
                  invalid={Boolean(errors.invoice_date)}
                  onChange={(v) => {
                    setH((x) => ({ ...x, invoice_date: v }));
                    touch("invoice_date");
                  }}
                />
              ) : (
                ro(formatDate(h.invoice_date))
              )}
            </Field>
            <Field label="Jatuh Tempo" span={3}>
              {source ? ro(formatDate(invoice && !editing ? invoice.dueDate : addDays(h.invoice_date, source.termDays))) : nil(wait)}
            </Field>
            <Field label="Rekening Pembayaran" span={6} required={editing} help={editing ? "tercetak pada invoice" : undefined} error={errors.cash_bank_id}>
              {editing ? (
                <Combobox
                  value={h.cash_bank_id}
                  options={options.banks}
                  placeholder="Pilih Rekening…"
                  invalid={Boolean(errors.cash_bank_id)}
                  onChange={(v) => {
                    setH((x) => ({ ...x, cash_bank_id: v }));
                    touch("cash_bank_id");
                  }}
                />
              ) : (
                ro(
                  <>
                    <span className="lab">{invoice?.bankLabel}</span>
                    <span>{invoice?.bankName}</span>
                  </>
                )
              )}
            </Field>
            {!editing && invoice?.status === "Posted" && (
              <Field label="Pembayaran" span={12}>
                {ro(
                  <>
                    <span className={`bdg ${invoice.paid >= invoice.figures.total ? "t-ok" : invoice.paid > 0 ? "t-info" : "t-warn"}`}>
                      {invoice.paid >= invoice.figures.total ? "Lunas" : invoice.paid > 0 ? `Sebagian · ${money(invoice.paid)}` : "Belum Dibayar"}
                    </span>
                    {payments.map((p) => (
                      <Link key={p.id} className="drl" href={`/finance/cash-bank/receipt/${p.id}`}>
                        <span className="mono">{p.txNo}</span>
                      </Link>
                    ))}
                  </>
                )}
              </Field>
            )}
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea
                  className="ta"
                  rows={2}
                  value={h.note}
                  placeholder="Catatan internal, tidak tercetak…"
                  onChange={(e) => {
                    setH((x) => ({ ...x, note: e.target.value }));
                    setDirty(true);
                  }}
                />
              ) : h.note ? (
                <div className="ro multi">{h.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        <JournalReference id={invoice?.journal?.id} no={invoice?.journal?.no} />
        {invoice?.status === "Cancelled" && invoice.cancelReason && (
          <p className="fnote">
            <b>Dibatalkan:</b> {invoice.cancelReason}
          </p>
        )}
      </FormBody>
    </div>
  );

  // The Realisasi billed: picked from the source while editing, as stored once read.
  const billed: { id: number; realizationNo: string; date: string; dpp: number }[] = editing
    ? (source?.realizations ?? []).filter((r) => h.realization_ids.includes(r.id))
    : (invoice?.realizations ?? []).map((r) => ({ ...r, date: source?.realizations.find((x) => x.id === r.id)?.date ?? "" }));

  const v = shown ?? (figures ? { amount: figures.amount, dpp: figures.dpp, advanceDpp: figures.advanceUsed, advancePpn: figures.advancePpn, netDpp: figures.netDpp, dppOther: figures.dppOther, fullPpn: figures.fullPpn, ppn: figures.ppn, total: figures.total } : null);

  const lineCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="clip" size={15} />
        </span>
        <div className="ct">
          <h3>Realisasi Ditagih</h3>
          <p>Satu baris sebesar DPP realisasi yang ditagih — rincian per perizinan ada di realisasinya.</p>
        </div>
        {editing && source && (
          <button className="btn sm" onClick={() => setPicking(true)}>
            <Icon name="plus" size={14} /> Pilih Realisasi
          </button>
        )}
      </div>
      {errors.realization_ids && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>{errors.realization_ids}</b>
          </div>
        </div>
      )}
      {!source || !v ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="clip" size={18} />
          </div>
          <h4>Pilih realisasi perizinan</h4>
          <p>Nilai invoice diambil dari realisasi sebagai satu baris.</p>
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 550 }}>
            <thead>
              <tr>
                <th style={{ width: 34 }}>No</th>
                <th>Uraian pada Invoice</th>
                <th className="num" style={{ width: 150 }}>DPP</th>
                <th className="num" style={{ width: 140 }}>PPN</th>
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
                        value={h.description}
                        aria-label="Uraian pada Invoice"
                        onChange={(e) => {
                          setH((x) => ({ ...x, description: e.target.value }));
                          touch("description");
                        }}
                      />
                    ) : (
                      <span className="d1">{h.description}</span>
                    )}
                    <span className="d2">
                      {source.orderNo} · {billed.length} realisasi
                    </span>
                  </span>
                  {errors.description && <span className="overtag">{errors.description}</span>}
                </td>
                <td className="num">
                  <span className="mny">{money(v.dpp)}</span>
                </td>
                <td className="num">
                  <span className="mny">{money(v.fullPpn)}</span>
                </td>
              </tr>
            </tbody>
          </table>
          {billed.length > 0 && (
            <table className="grid ltab" style={{ minWidth: 550, marginTop: 10 }}>
              <thead>
                <tr>
                  <th>Realisasi</th>
                  <th style={{ width: 130 }}>Tanggal</th>
                  <th className="num" style={{ width: 150 }}>DPP</th>
                </tr>
              </thead>
              <tbody>
                {billed.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link className="drl" href={`/sales/permit-realization/${r.id}`}>
                        <span className="mono">{r.realizationNo}</span>
                      </Link>
                    </td>
                    <td>{r.date ? formatDate(r.date) : <span className="dash">—</span>}</td>
                    <td className="num">
                      <span className="mny">{money(r.dpp)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {picking && source && (
        <PermitRealizationPicker
          realizations={source.realizations}
          current={h.realization_ids}
          orderNo={source.orderNo}
          onClose={() => setPicking(false)}
          onApply={(ids) => {
            setPicking(false);
            bill(source, ids);
          }}
        />
      )}
    </div>
  );

  const advances = source?.advances ?? [];
  const advanceCard = source && (advances.length > 0 || deds.length > 0) && (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="wallet" size={15} />
        </span>
        <div className="ct">
          <h3>Uang Muka Dipakai</h3>
          <p>Uang Muka Perizinan Pengajuan ini; DPP yang dipakai diisi per item, PPN-nya dihitung ulang.</p>
        </div>
      </div>
      {errors._deductions && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>{errors._deductions}</b>
          </div>
        </div>
      )}
      <div className="tw">
        <table className="grid ltab" style={{ minWidth: 540 }}>
          <thead>
            <tr>
              <th>AR Item</th>
              <th className="num" style={{ width: 150 }}>Sisa</th>
              <th className="num" style={{ width: 170 }}>DPP Dipakai</th>
            </tr>
          </thead>
          <tbody>
            {(editing ? advances : (invoice?.deductions ?? []).map((d) => ({ id: d.ar_item_id, arItemNo: d.ar_item_no, balance: 0, reserved: 0, sourceNo: "" }))).map((a, i) => {
              const d = deds.find((x) => x.ar_item_id === a.id);
              const err = errors[`deductions.${deds.findIndex((x) => x.ar_item_id === a.id)}.dpp_used`];
              return (
                <tr key={a.id} className={err ? "overrow" : undefined}>
                  <td>
                    <span className="idc">
                      <span className="lab">{a.arItemNo}</span>
                      <span className="nm">{a.sourceNo}</span>
                    </span>
                    {err && <span className="overtag">{err}</span>}
                  </td>
                  <td className="num">{editing ? <span className="mny">{money(Math.max(0, a.balance - a.reserved))}</span> : <span className="dash">—</span>}</td>
                  <td className="num">
                    {editing ? (
                      <MoneyInput
                        size="sm"
                        value={d?.dpp_used ?? ""}
                        ariaLabel={`DPP dipakai ${i + 1}`}
                        onChange={(val) => {
                          setDeds((xs) => {
                            const rest = xs.filter((x) => x.ar_item_id !== a.id);
                            return Number(val) > 0 ? [...rest, { ar_item_id: a.id, dpp_used: val }] : rest;
                          });
                          touch("_deductions");
                        }}
                      />
                    ) : (
                      <span className="mny">{money(Number(d?.dpp_used ?? 0))}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  const figuresBox = v && source && (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="cardfoot multi" style={{ borderTop: 0 }}>
        {figures && figures.withholdingTotal > 0 && (
          <div className="impact">
            <div className="ttl">Estimasi Penerimaan</div>
            <div className="ir">
              <span>Total Invoice</span>
              <b>{money(figures.total)}</b>
            </div>
            {figures.withholdings.map((w) => (
              <div className="ir" key={w.key}>
                <span>
                  {source.withholdingLabels[w.key] ?? "PPh"} {formatPct(w.rate)} × DPP {money(w.dpp)}
                </span>
                <b>−{money(w.amount)}</b>
              </div>
            ))}
            <div className="ir tot">
              <span>Estimasi dana diterima</span>
              <b>{money(figures.expectedReceipt)}</b>
            </div>
          </div>
        )}
        <div className="impact">
          <div className="ttl">Nilai Invoice · {source.basis.taxable ? MODE_TEXT[source.basis.mode] : "Tidak Kena PPN"}</div>
          <div className="ir">
            <span>DPP jasa perizinan</span>
            <b>{money(v.dpp)}</b>
          </div>
          {v.advanceDpp > 0 && (
            <div className="ir">
              <span>Uang muka dipakai (DPP)</span>
              <b>−{money(v.advanceDpp)}</b>
            </div>
          )}
          {source.basis.taxable && (
            <>
              <div className="ir">
                <span>DPP Nilai Lain ({rates ? `${rates.otherNum}/${rates.otherDen}` : "—"})</span>
                <b>{money(v.dppOther)}</b>
              </div>
              <div className="ir">
                <span>PPN {rates ? formatPct(rates.rate) : "—"} atas DPP penuh</span>
                <b>{money(v.fullPpn)}</b>
              </div>
              {v.advancePpn > 0 && (
                <div className="ir">
                  <span>PPN uang muka (sudah difakturkan)</span>
                  <b>−{money(v.advancePpn)}</b>
                </div>
              )}
            </>
          )}
          <div className="ir tot">
            <span>Total Invoice</span>
            <b>{money(v.total)}</b>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Finance"
        trail={[{ label: "Invoice Perizinan", href: "/finance/invoice/permit" }]}
        icon="file"
        number={invoice?.invoiceNo}
        placeholder="Invoice Perizinan Baru"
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
          <InvoiceActions id={invoice!.id} subject={`${invoice!.invoiceNo} – ${money(invoice!.figures.total)}`} status={status} can={can} variant="permit" />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {header}
          <FormTabs
            tabs={[
              { key: "lines", label: "Realisasi", icon: "clip", count: billed.length, bad: tabHasError(errors, "description", "realization_ids"), content: lineCard },
              advanceCard && { key: "advances", label: "Uang Muka", icon: "wallet", count: deds.length, bad: tabHasError(errors, "_deductions", "deductions."), content: advanceCard },
            ]}
            foot={figuresBox}
          />
        </div>
      </div>
    </>
  );
}

/** The invoice's one line, as `computeInvoice` reads a line: the DPP of the Realisasi billed, priced Exclude (RZ16). */
function line(s: PermitInvoiceOptions["sources"][number], amount: number) {
  return {
    qty: 1,
    orderQty: 1,
    orderGross: amount,
    orderDiscount: 0,
    price: amount,
    discountType: null,
    discountValue: null,
    billedQtyBefore: 0,
    withholdingRate: s.withholdingRate,
    withholdingKey: s.withholdingTaxId ? String(s.withholdingTaxId) : null,
  };
}
