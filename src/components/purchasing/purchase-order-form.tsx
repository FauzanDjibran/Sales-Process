"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { MoneyInput } from "@/components/ui/money-input";
import { PercentInput } from "@/components/ui/percent-input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { PurchaseOrderActions } from "@/components/purchasing/purchase-order-actions";
import { PurchaseOrderRequestPicker } from "@/components/purchasing/purchase-order-request-picker";
import { PurchaseOrderAdvanceTab, type PlanBill, type PlanRow } from "@/components/purchasing/purchase-order-advance-tab";
import { createPurchaseOrderAction, updatePurchaseOrderAction } from "@/app/actions/purchase-order";
import { computeSalesTotals, taxScale, type DiscountType, type PriceMode } from "@/lib/erp/sales-tax";
import { CurrencyFields } from "@/components/finance/currency-fields";
import { BASE_CURRENCY_LABEL, isBaseCurrency } from "@/lib/erp/currency";
import { sumBase, withBase } from "@/lib/erp/fx";
import {
  PURCHASE_ORDER_KINDS,
  PURCHASE_ORDER_REASON_TEXT,
  PURCHASE_ORDER_STATUS_BADGE,
  PURCHASE_ORDER_STATUS_TEXT,
  purchaseWithholdingRate,
  sharePurchaseOrderLine,
  type PurchaseOrderAbilities,
  type PurchaseOrderKind,
} from "@/lib/erp/purchase-order-workflow";
import type { PurchaseOrderHeaderInput, PurchaseOrderLineInput, PurchaseOrderOptions, PurchaseOrderView } from "@/lib/erp/purchase-order";
import { PURCHASE_REQUEST_KINDS } from "@/lib/erp/purchase-request-workflow";
import { formatTaxId } from "@/lib/erp/partner-shape";
import { formatDate, formatMoney, formatPct, formatPrice, formatQty, todayIso } from "@/lib/format";
import { DocumentHeader } from "@/components/ui/document-header";
import { FormTabs, tabHasError, type FormTab } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { PURCHASE_ORDER_TRANSITIONS, availablePurchaseOrderActions } from "@/lib/erp/purchase-order-workflow";

/**
 * The Purchase Order in all three modes (P124): the supplier first — its Termin
 * and mode harga fill in from its purchase defaults (P122) — then the order,
 * then the lines, which come only from Open Purchase Requests (*Tambah dari
 * PR*, B13): request lines of one item are merged into one line in its base
 * unit (B9), whose unit may then be changed to any of the item's (B14), its
 * quantity and price then typed afresh in that unit (P320). Each
 * line shows how its base quantity is shared over its requests, earliest need
 * first, and what goes beyond them (B15). Every figure is `computeSalesTotals`,
 * the module the save stores from (B11).
 */

type LineState = {
  key: string;
  item_id: number;
  uom_id: number;
  qty: string;
  price: string;
  discount_type: DiscountType;
  discount_value: string;
  withholding_tax_id: number | null;
  note: string;
  request_line_ids: number[];
};

let seq = 0;
const newKey = () => `l${Date.now().toString(36)}${seq++}`;
const MODE_TEXT: Record<PriceMode, string> = { Exclude: "Exclude PPN", Include: "Include PPN" };
const qtyText = formatQty;
const discountOf = (l: { discount_type: DiscountType; discount_value: string }) =>
  Number(l.discount_value) > 0 ? { type: l.discount_type, value: Number(l.discount_value) } : { type: null, value: null };

export function PurchaseOrderForm({
  extraTabs,
  advanceBills,
  kind,
  mode,
  order,
  options,
  can,
}: {
  /** Tabs the page composes from other modules (§3.1). */
  extraTabs?: FormTab[];
  /** The Uang Muka bills of the order, which its plan rows link to (P388). */
  advanceBills?: PlanBill[];
  kind: PurchaseOrderKind;
  mode: "new" | "edit" | "view";
  order: PurchaseOrderView | null;
  options: PurchaseOrderOptions;
  can: PurchaseOrderAbilities;
}) {
  const router = useRouter();
  const toast = useToast();
  const k = PURCHASE_ORDER_KINDS[kind];
  const goods = kind === "goods";
  const editing = mode !== "view";
  const today = todayIso();

  const [header, setHeader] = useState<PurchaseOrderHeaderInput>(() =>
    order
      ? { ...order.header }
      : {
          item_type: k.itemType,
          order_date: today,
          currency_id: options.currencies[0]?.id ?? null,
          exchange_rate: "1",
          supplier_id: null,
          term_id: null,
          delivery_date: today,
          warehouse_id: null,
          quotation_no: "",
          price_mode: "Exclude",
          is_taxable: true,
          note: "",
        }
  );
  const [lines, setLines] = useState<LineState[]>(() =>
    (order?.lines ?? []).map((l) => ({
      key: newKey(),
      item_id: Number(l.item_id),
      uom_id: Number(l.uom_id),
      qty: String(l.qty),
      price: String(l.price),
      discount_type: (l.discount_type as DiscountType | null) ?? "Percent",
      discount_value: l.discount_value == null ? "" : String(l.discount_value),
      withholding_tax_id: l.withholding_tax_id ? Number(l.withholding_tax_id) : null,
      note: l.note ?? "",
      request_line_ids: l.request_line_ids,
    }))
  );
  const [draftPlans, setPlans] = useState<PlanRow[]>(() => order?.advancePlans ?? []);
  // A page re-rendered after Setujui brings the rows' bills; client state would keep the old rows.
  const plans = editing ? draftPlans : (order?.advancePlans ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);

  const supplier = options.suppliers.find((s) => s.id === header.supplier_id) ?? null;
  // The order's currency (MC3): its figures round to its own minor unit (MC5).
  const currencyLabel = options.currencies.find((c) => c.id === header.currency_id)?.label ?? BASE_CURRENCY_LABEL;
  const scale = taxScale(currencyLabel);
  const money = (n: number) => formatMoney(n, currencyLabel);
  const hasTaxId = Boolean(supplier?.taxId);
  const itemById = useMemo(() => new Map(options.items.map((i) => [i.id, i])), [options.items]);
  const srcById = useMemo(() => new Map(options.sources.map((s) => [s.id, s])), [options.sources]);
  const whtById = useMemo(() => new Map(options.withholdingTaxes.map((t) => [t.id, t])), [options.withholdingTaxes]);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof PurchaseOrderHeaderInput>(key: K, v: PurchaseOrderHeaderInput[K]) => {
    setHeader((h) => ({ ...h, [key]: v }));
    touch(key);
  };
  const pickSupplier = (id: number | null) => {
    const s = options.suppliers.find((x) => x.id === id) ?? null;
    setHeader((h) => ({
      ...h,
      // The supplier's Currency Default starts the order, until it has lines (MC3).
      ...(!lines.some((l) => l.item_id) && s?.defaultCurrencyId && s.defaultCurrencyId !== h.currency_id
        ? {
            currency_id: s.defaultCurrencyId,
            exchange_rate: isBaseCurrency(options.currencies.find((c) => c.id === s.defaultCurrencyId)?.label) ? "1" : "",
          }
        : {}),
      supplier_id: id,
      term_id: s?.defaultTermId ?? h.term_id,
      price_mode: s?.defaultPriceMode ?? h.price_mode,
      // Only a PKP issues a faktur pajak (B10).
      is_taxable: s ? s.isPkp && h.is_taxable : h.is_taxable,
    }));
    touch("supplier_id", "term_id", "price_mode", "is_taxable", "currency_id", "exchange_rate");
  };
  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines");
  };

  const leftOf = (id: number) => {
    const s = srcById.get(id);
    return s ? Math.max(0, s.qty - s.ordered) : 0;
  };
  const factorOf = (l: LineState) => itemById.get(l.item_id)?.uoms.find((u) => u.id === l.uom_id)?.factor ?? 1;

  /**
   * Applies the picker: a new request line joins the line of its item — the one
   * in the base unit, else its only one — or starts one; a base-unit quantity
   * grows by what it still needs (B9). An unticked one leaves its line, and a
   * line left with no request goes.
   */
  const applyPick = (ids: number[]) => {
    const picked = new Set(ids);
    let next = lines.map((l) => {
      const gone = l.request_line_ids.filter((id) => !picked.has(id));
      if (!gone.length) return l;
      const request_line_ids = l.request_line_ids.filter((id) => picked.has(id));
      // A quantity typed in another unit is the user's, never taken apart (P320).
      if (factorOf(l) !== 1) return { ...l, request_line_ids };
      const less = gone.reduce((s, id) => s + leftOf(id), 0);
      const qty = Number(l.qty) - less;
      return { ...l, request_line_ids, qty: qty > 0 ? String(+qty.toFixed(4)) : l.qty };
    });
    next = next.filter((l) => l.request_line_ids.length).map((l) => ({ ...l }));
    const have = new Set(next.flatMap((l) => l.request_line_ids));
    for (const id of ids) {
      if (have.has(id)) continue;
      const s = srcById.get(id)!;
      const base = itemById.get(s.itemId)?.uoms[0];
      const mine = next.filter((l) => l.item_id === s.itemId);
      const into = mine.find((l) => l.uom_id === base?.id) ?? (mine.length === 1 ? mine[0] : undefined);
      if (into) {
        into.request_line_ids = [...into.request_line_ids, id];
        if (into.uom_id === base?.id) into.qty = String(+(Number(into.qty) + leftOf(id)).toFixed(4));
      } else {
        next.push({
          key: newKey(),
          item_id: s.itemId,
          uom_id: base?.id ?? s.uomId,
          qty: String(leftOf(id)),
          price: "",
          discount_type: "Percent",
          discount_value: "",
          withholding_tax_id: null,
          note: "",
          request_line_ids: [id],
        });
      }
    }
    setLines(next.map((l) => ({ ...l })));
    setPicking(false);
    touch("_lines");
  };

  const priceMode: PriceMode = header.is_taxable ? (header.price_mode as PriceMode) : "Exclude";
  const rates = mode === "view" ? (order?.rates ?? null) : options.ppnRates;
  const rateOf = (l: LineState) => {
    const t = l.withholding_tax_id ? whtById.get(l.withholding_tax_id) : null;
    return t ? purchaseWithholdingRate(t.rate, hasTaxId) : null;
  };
  const totals = computeSalesTotals({
    lines: lines.map((l, i) => ({
      qty: Number(l.qty) || 0,
      price: Number(l.price) || 0,
      discountType: discountOf(l).type,
      discountValue: discountOf(l).value,
      // A stored order shows the rate it froze; a Draft the rate it would take.
      withholdingRate: mode === "view" ? (order?.lines[i]?.withholdingRate ?? null) : rateOf(l),
      withholdingKey: l.withholding_tax_id ? String(l.withholding_tax_id) : null,
    })),
    mode: priceMode,
    taxable: header.is_taxable,
    vatCollector: false,
    rates,
    scale,
  });
  // What the order is worth in base, as its save stores it (MC4).
  const rateNum = Number(header.exchange_rate) || 0;
  const baseOf = sumBase(totals.lines.map((l) => withBase({ dpp: l.dpp, ppn: l.ppn }, rateNum)), ["dpp", "ppn"] as const);

  // Every editable document is a Draft, so its next step is the Draft's (P309).
  const next = firstStep(availablePurchaseOrderActions("Draft", can), PURCHASE_ORDER_TRANSITIONS);

  async function onSave(step?: string) {
    setSaving(true);
    const payload: PurchaseOrderLineInput[] = lines.map((l) => ({
      item_id: l.item_id,
      uom_id: l.uom_id,
      qty: Number(l.qty) || 0,
      price: Number(l.price) || 0,
      discount_type: discountOf(l).type,
      discount_value: discountOf(l).value,
      withholding_tax_id: l.withholding_tax_id,
      note: l.note,
      request_line_ids: l.request_line_ids,
    }));
    const plan = plans.map((p) => ({ amount_type: p.amount_type, amount_value: p.amount_value, planned_date: p.planned_date, due_days: p.due_days, description: p.description, note: p.note }));
    const result = mode === "edit" ? await updatePurchaseOrderAction(order!.id, header, payload, plan) : await createPurchaseOrderAction(header, payload, plan);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? result.errors.advance_plans ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Purchase Order disimpan", `${result.orderNo} · Draft`, "ok");
    router.push(withStep(`${k.path}/${result.id}`, step));
  }

  const status = order?.status ?? "Draft";
  const backHref = order ? `${k.path}/${order.id}` : k.path;
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (t?: string) => <div className={`ro nil${t || editing ? "" : " opt"}`}>{t ?? "tidak diisi"}</div>;

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Supplier">
          <FormRow>
            <Field label="Supplier" span={6} required={editing} help={editing ? "Termin dan mode harga mengikuti supplier" : undefined} error={errors.supplier_id}>
              {editing ? (
                <Combobox value={header.supplier_id} options={options.suppliers} placeholder="Pilih Supplier…" invalid={Boolean(errors.supplier_id)} onChange={pickSupplier} />
              ) : (
                ro(
                  <>
                    <span className="lab">{order?.supplierLabel}</span>
                    <span>{order?.supplierName}</span>
                  </>
                )
              )}
            </Field>
            <Field label={supplier?.taxIdType === "NIK" ? "NIK Supplier" : "NPWP Supplier"} span={3}>
              {supplier?.taxId ? ro(<span className="mono">{formatTaxId(supplier.taxId)}</span>) : supplier ? nil("tidak ada") : nil("menunggu Supplier")}
            </Field>
            <Field label="Status Pajak" span={3}>
              {supplier ? (
                <div className="ro" style={{ flexWrap: "wrap", rowGap: 4 }}>
                  <span className="bdg t-slate">{supplier.isPkp ? "PKP" : "Non-PKP"}</span>
                  {!hasTaxId && <span className="bdg t-warn">Tanpa NPWP · PPh 2×</span>}
                </div>
              ) : (
                nil("menunggu Supplier")
              )}
            </Field>
          </FormRow>
        </FormSection>

        <FormSection title="Pesanan">
          <FormRow>
            <Field label="Tanggal PO" span={3} required={editing} error={errors.order_date}>
              {editing ? <DateInput value={header.order_date} invalid={Boolean(errors.order_date)} onChange={(v) => set("order_date", v)} /> : ro(formatDate(header.order_date))}
            </Field>
            <Field label="Tanggal Kirim Diharapkan" span={3} required={editing} error={errors.delivery_date}>
              {editing ? <DateInput value={header.delivery_date} invalid={Boolean(errors.delivery_date)} onChange={(v) => set("delivery_date", v)} /> : ro(formatDate(header.delivery_date))}
            </Field>
            <Field label="Termin Pembayaran" span={3} required={editing} error={errors.term_id}>
              {editing ? (
                <Combobox value={header.term_id} options={options.terms} placeholder="Pilih Termin Pembayaran…" invalid={Boolean(errors.term_id)} onChange={(v) => set("term_id", v)} />
              ) : (
                ro(
                  <>
                    <span className="lab">{order?.termLabel}</span>
                    <span>{order?.termName}</span>
                  </>
                )
              )}
            </Field>
            <Field label="No. Penawaran Supplier" span={3} help={editing ? "jika ada" : undefined}>
              {editing ? (
                <input className="inp idf" value={header.quotation_no} autoComplete="off" onChange={(e) => set("quotation_no", e.target.value)} />
              ) : header.quotation_no ? (
                ro(<span className="mono">{header.quotation_no}</span>)
              ) : (
                nil()
              )}
            </Field>
            {goods && (
              <Field label="Gudang Tujuan" span={6} help={editing ? "opsional" : undefined} error={errors.warehouse_id}>
                {editing ? (
                  <Combobox value={header.warehouse_id} options={options.warehouses} placeholder="Pilih Gudang…" onChange={(v) => set("warehouse_id", v)} />
                ) : order?.warehouseLabel ? (
                  ro(<span className="lab">{order.warehouseLabel}</span>)
                ) : (
                  nil()
                )}
              </Field>
            )}
          </FormRow>
        </FormSection>

        <FormSection title="Harga & Pajak">
          <FormRow>
            <CurrencyFields
              editing={editing}
              currencies={options.currencies}
              rates={options.exchangeRates}
              date={header.order_date}
              currencyId={header.currency_id ?? null}
              rate={String(header.exchange_rate ?? "1")}
              locked={lines.some((l) => l.item_id)}
              errors={errors}
              onChange={(currency_id, exchange_rate) => {
                setHeader((h) => ({ ...h, currency_id, exchange_rate }));
                touch("currency_id", "exchange_rate");
              }}
            />
            <Field label="PPN" span={3} help={editing ? "hanya supplier PKP" : undefined} error={errors.is_taxable}>
              {editing ? (
                <label className="chk sm">
                  <input
                    type="checkbox"
                    checked={header.is_taxable}
                    disabled={Boolean(supplier && !supplier.isPkp)}
                    onChange={(e) => set("is_taxable", e.target.checked)}
                  />
                  <span>
                    <span className="ct">Kena PPN</span>
                  </span>
                </label>
              ) : (
                ro(<span className={`bdg ${header.is_taxable ? "t-info" : "t-slate"}`}>{header.is_taxable ? "Kena PPN" : "Tidak Kena PPN"}</span>)
              )}
            </Field>
            {header.is_taxable && (
              <Field label="Mode Harga" span={3} required={editing} error={errors.price_mode}>
                {editing ? (
                  <Select
                    value={header.price_mode}
                    options={[
                      { value: "Exclude", label: MODE_TEXT.Exclude },
                      { value: "Include", label: MODE_TEXT.Include },
                    ]}
                    onChange={(v) => set("price_mode", v || "Exclude")}
                  />
                ) : (
                  ro(<span className="bdg t-slate">{MODE_TEXT[header.price_mode as PriceMode]}</span>)
                )}
              </Field>
            )}
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea className="ta" rows={2} value={header.note} placeholder="Keterangan tambahan (opsional)…" onChange={(e) => set("note", e.target.value)} />
              ) : header.note ? (
                <div className="ro multi">{header.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        {order?.statusReason && PURCHASE_ORDER_REASON_TEXT[order.status] && (
          <p className="fnote">
            <b>{PURCHASE_ORDER_REASON_TEXT[order.status]}:</b> {order.statusReason}
          </p>
        )}
      </FormBody>
    </div>
  );

  const whtOptions = [
    { value: "", label: "Tanpa PPh" },
    ...options.withholdingTaxes.filter((t) => t.active).map((t) => ({ value: String(t.id), label: t.label, hint: formatPct(purchaseWithholdingRate(t.rate, hasTaxId)) })),
  ];
  const lineErr = (i: number, f: string) => errors[`lines.${i}.${f}`];
  const addButton = (
    <button className="btn sm" onClick={() => setPicking(true)}>
      <Icon name="plus" size={14} /> Tambah dari PR
    </button>
  );

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="box" size={15} />
        </span>
        <div className="ct">
          <h3>{goods ? "Barang Dipesan" : "Jasa Dipesan"}</h3>
          <p>
            {header.is_taxable ? `Harga per satuan dalam ${MODE_TEXT[priceMode]}.` : "Harga per satuan, tanpa PPN."} Jenis PPh diisi bila kita memotong PPh supplier.
          </p>
        </div>
        {editing && addButton}
      </div>
      {editing && header.is_taxable && !rates && (
        <div className="nbox bad slim">
          <Icon name="warn" size={15} className="ni" />
          <div>
            <b>Tarif PPN belum diatur</b>
            <p>Isi Tarif PPN dan faktor DPP Nilai Lain di <Link className="drl" href="/settings/system-default">Pengaturan › System Default</Link>.</p>
          </div>
        </div>
      )}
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
            <Icon name="clip" size={18} />
          </div>
          <h4>Belum ada baris</h4>
          <p>Purchase Order dibuat dari Purchase Request yang Open.</p>
          {editing && <div className="cta">{addButton}</div>}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: editing ? 1040 : 900 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>{goods ? "Barang" : "Jasa"} · Purchase Request</th>
                <th style={{ width: editing ? 172 : 130 }}>Qty</th>
                <th className="num" style={{ width: 128 }}>Harga</th>
                <th style={{ width: editing ? 168 : 112 }}>Diskon</th>
                <th style={{ width: 120 }}>Jenis PPh</th>
                <th className="num" style={{ width: 128 }}>Jumlah</th>
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const item = itemById.get(l.item_id);
                const view = order?.lines[i];
                const r = totals.lines[i];
                const uoms = item?.uoms ?? [];
                const uom = uoms.find((u) => u.id === l.uom_id);
                const baseLabel = uoms[0]?.label ?? view?.baseUomLabel ?? "";
                const factor = editing ? factorOf(l) : (view?.uomFactor ?? 1);
                const wht = l.withholding_tax_id ? whtById.get(l.withholding_tax_id) : null;
                const lineError = lineErr(i, "item_id") ?? lineErr(i, "uom_id") ?? lineErr(i, "amount") ?? lineErr(i, "withholding_tax_id");
                // The share as the save will store it (Draft) or as stored.
                const share = editing
                  ? sharePurchaseOrderLine(
                      (Number(l.qty) || 0) * factorOf(l),
                      l.request_line_ids.map((id) => ({ id, neededDate: srcById.get(id)?.neededDate ?? "", left: leftOf(id) }))
                    )
                  : null;
                const refs = editing
                  ? l.request_line_ids.map((id) => ({ id, requestId: srcById.get(id)?.requestId ?? 0, no: srcById.get(id)?.requestNo ?? "", need: srcById.get(id)?.neededDate ?? "", qty: share!.shares.get(id) ?? 0 }))
                  : (view?.shares ?? []).map((s) => ({ id: s.requestLineId, requestId: s.requestId, no: s.requestNo, need: s.neededDate, qty: s.baseQty }));
                const excess = editing ? share!.excess : (view?.baseQty ?? 0) - refs.reduce((s, x) => s + x.qty, 0);
                return (
                  <tr key={l.key} className={lineError ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      <span className="idc">
                        <span className="lab">{item?.label ?? view?.itemLabel}</span>
                        <span className="nm">{item?.name ?? view?.itemName}</span>
                      </span>
                      <span className="fulltag" style={{ display: "block", whiteSpace: "normal" }}>
                        {refs.map((x, n) => (
                          <span key={x.id}>
                            {n > 0 && " · "}
                            {editing ? (
                              x.no
                            ) : (
                              <Link className="drl" href={`${PURCHASE_REQUEST_KINDS[kind].path}/${x.requestId}`}>
                                <span className="mono">{x.no}</span>
                              </Link>
                            )}{" "}
                            ({formatDate(x.need)}): {qtyText(x.qty)} {baseLabel}
                          </span>
                        ))}
                        {excess > 0.00005 && status !== "Closed" && ` · melebihi PR ${qtyText(+excess.toFixed(4))} ${baseLabel}`}
                      </span>
                      {lineError && <span className="overtag">{lineError}</span>}
                    </td>
                    <td>
                      {editing ? (
                        <div className="qcell">
                          <MoneyInput size="sm" decimals={4} value={l.qty} ariaLabel="Qty" onChange={(v) => setLine(l.key, { qty: v })} />
                          {uoms.length > 1 ? (
                            <Select
                              size="sm"
                              value={String(l.uom_id)}
                              options={uoms.map((u) => ({ value: String(u.id), label: u.label, hint: u.factor === 1 ? "satuan dasar" : `isi ${formatQty(u.factor)} ${uoms[0].label}` }))}
                              ariaLabel="Satuan"
                              // Another unit is another quantity and price: both are typed afresh (P320).
                              onChange={(v) => Number(v) !== l.uom_id && setLine(l.key, { uom_id: Number(v), qty: "", price: "" })}
                            />
                          ) : (
                            <span className="qu" title="Satuan lain dapat dipilih setelah ditambahkan di Konversi Satuan item">
                              {uom?.label ?? ""}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="qview">
                          <span className="mny">{qtyText(Number(l.qty))}</span>
                          <span className="lab">{view?.uomLabel}</span>
                        </span>
                      )}
                      {factor !== 1 && Number(l.qty) > 0 && (
                        <span className="fulltag" style={{ display: "block" }}>
                          = {qtyText(editing ? +(Number(l.qty) * factor).toFixed(4) : (view?.baseQty ?? 0))} {baseLabel}
                        </span>
                      )}
                      {!editing && (view?.received ?? 0) > 0 && <span className="fulltag">diterima {qtyText(view!.received)}</span>}
                    </td>
                    <td className="num">
                      {editing ? (
                        <MoneyInput size="sm" value={l.price} decimals={6} ariaLabel="Harga" onChange={(v) => setLine(l.key, { price: v })} />
                      ) : (
                        <span className="mny">{formatPrice(Number(l.price))}</span>
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <div className="dcell">
                          <span className="dtog" role="group" aria-label="Jenis diskon">
                            {(["Percent", "Amount"] as DiscountType[]).map((t) => (
                              <button
                                key={t}
                                type="button"
                                className={l.discount_type === t ? "on" : undefined}
                                onClick={() => l.discount_type !== t && setLine(l.key, { discount_type: t, discount_value: "" })}
                              >
                                {t === "Percent" ? "%" : "Nominal"}
                              </button>
                            ))}
                          </span>
                          {l.discount_type === "Percent" ? (
                            <PercentInput size="sm" value={l.discount_value} ariaLabel="Diskon persen" onChange={(v) => setLine(l.key, { discount_value: v })} />
                          ) : (
                            <MoneyInput size="sm" decimals={scale === 1 ? 0 : 2} value={l.discount_value} ariaLabel="Nilai diskon" onChange={(v) => setLine(l.key, { discount_value: v })} />
                          )}
                        </div>
                      ) : discountOf(l).type ? (
                        <span className="mny">{l.discount_type === "Percent" ? formatPct(Number(l.discount_value)) : money(Number(l.discount_value))}</span>
                      ) : (
                        <span className="dash">—</span>
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <Select
                          size="sm"
                          value={l.withholding_tax_id ? String(l.withholding_tax_id) : ""}
                          options={whtOptions}
                          ariaLabel="Jenis PPh"
                          onChange={(v) => setLine(l.key, { withholding_tax_id: v ? Number(v) : null })}
                        />
                      ) : wht || view?.withholdingLabel ? (
                        <span className="lab">
                          {wht?.label ?? view?.withholdingLabel} {view?.withholdingRate != null && <span className="nm">{formatPct(view.withholdingRate)}</span>}
                        </span>
                      ) : (
                        <span className="dash">—</span>
                      )}
                    </td>
                    <td className="num">
                      <span className="mny">{money(r?.amount ?? 0)}</span>
                      {(r?.discount ?? 0) > 0 && <span className="fulltag">diskon {money(r.discount)}</span>}
                    </td>
                    {editing && (
                      <td>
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
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="cardfoot multi">
        {totals.withholdingTotal > 0 && (
          <div className="impact">
            <div className="ttl">Estimasi Pembayaran</div>
            <div className="ir">
              <span>Total Purchase Order</span>
              <b>{money(totals.total)}</b>
            </div>
            {totals.withholdings.map((w) => (
              <div className="ir" key={w.key}>
                <span>
                  {whtById.get(Number(w.key))?.label ?? "PPh"} {formatPct(w.rate)} × DPP {money(w.dpp)}
                </span>
                <b>−{money(w.amount)}</b>
              </div>
            ))}
            <div className="ir tot">
              <span>Estimasi dibayar ke supplier</span>
              <b>{money(totals.total - totals.withholdingTotal)}</b>
            </div>
          </div>
        )}
        <div className="impact">
          <div className="ttl">Nilai Pesanan · {header.is_taxable ? MODE_TEXT[priceMode] : "Tidak Kena PPN"}</div>
          <div className="ir">
            <span>Subtotal</span>
            <b>{money(totals.gross)}</b>
          </div>
          {totals.discount > 0 && (
            <div className="ir">
              <span>Diskon</span>
              <b>−{money(totals.discount)}</b>
            </div>
          )}
          <div className="ir">
            <span>DPP</span>
            <b>{money(totals.dpp)}</b>
          </div>
          {header.is_taxable ? (
            <>
              <div className="ir">
                <span>DPP Nilai Lain ({rates ? `${rates.otherNum}/${rates.otherDen}` : "—"}, per baris)</span>
                <b>{money(totals.dppOther)}</b>
              </div>
              <div className="ir">
                <span>PPN {rates ? formatPct(rates.rate) : "—"} × DPP Nilai Lain</span>
                <b>{money(totals.ppn)}</b>
              </div>
            </>
          ) : (
            <div className="ir">
              <span>PPN</span>
              <b>Tidak Kena PPN</b>
            </div>
          )}
          {header.is_taxable && priceMode === "Include" && totals.gross - totals.discount !== totals.total && (
            <div className="ir est">
              <span>Pembulatan PPN (diserap DPP)</span>
              <b>−{money(totals.gross - totals.discount - totals.total)}</b>
            </div>
          )}
          <div className="ir tot">
            <span>Total Purchase Order</span>
            <b>{money(totals.total)}</b>
          </div>
          {scale !== 1 && rateNum > 0 && (
            <div className="ir est">
              <span>Setara {BASE_CURRENCY_LABEL} (kurs {String(header.exchange_rate)})</span>
              <b>{formatMoney(baseOf.base_dpp + baseOf.base_ppn, BASE_CURRENCY_LABEL)}</b>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Pembelian"
        trail={[{ label: k.name, href: k.path }]}
        icon="clip"
        number={order?.orderNo}
        placeholder={`${k.name} Baru`}
        status={status}
        statusLabel={{ text: PURCHASE_ORDER_STATUS_TEXT[status], tone: PURCHASE_ORDER_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <PurchaseOrderActions id={order!.id} basePath={k.path} subject={order!.orderNo} status={status} can={can} />
        )}
      </DocumentHeader>

      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[
              { key: "lines", label: kind === "goods" ? "Barang" : "Jasa", icon: "box", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard },
              ...(editing || plans.length
                ? [
                    {
                      key: "advance",
                      label: "Uang Muka",
                      icon: "wallet" as const,
                      count: plans.length,
                      bad: tabHasError(errors, "advance_plans"),
                      content: (
                        <PurchaseOrderAdvanceTab
                          plans={plans}
                          onChange={(p) => {
                            setPlans(p);
                            touch("advance_plans");
                          }}
                          editing={editing}
                          basis={{ mode: priceMode, taxable: header.is_taxable, vatCollector: false, dpp: totals.dpp, total: totals.total, withholdings: [] }}
                          rates={rates}
                          scale={scale}
                          currencyLabel={currencyLabel}
                          orderDate={header.order_date}
                          defaultDescription={`Uang muka ${order?.orderNo ?? "Purchase Order"}${header.quotation_no ? ` (Penawaran ${header.quotation_no})` : ""}`}
                          bills={new Map((advanceBills ?? []).map((b) => [b.id, b]))}
                          error={errors.advance_plans}
                        />
                      ),
                    },
                  ]
                : []),
              ...(extraTabs ?? []),
            ]}
          />
        </div>
      </div>
      {picking && (
        <PurchaseOrderRequestPicker sources={options.sources} current={lines.flatMap((l) => l.request_line_ids)} onApply={applyPick} onClose={() => setPicking(false)} />
      )}
    </>
  );
}
