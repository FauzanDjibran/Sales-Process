"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { SalesOrderActions } from "@/components/sales/sales-order-actions";
import { SalesOrderLinePicker } from "@/components/sales/sales-order-line-picker";
import { ADVANCE_STANDING, SalesOrderSourcePicker } from "@/components/sales/sales-order-source-picker";
import type { AdvanceStanding } from "@/lib/erp/ar-advance";
import { createSalesOrderAction, updateSalesOrderAction } from "@/app/actions/sales-order";
import {
  SALES_ORDER_REASON_TEXT,
  SALES_ORDER_STATUS_BADGE,
  SALES_ORDER_STATUS_TEXT,
  type SalesOrderAbilities,
} from "@/lib/erp/sales-order-workflow";
import type { SalesOrderHeaderInput, SalesOrderOptions, SalesOrderView } from "@/lib/erp/sales-order";
import { formatDate, formatNumber, todayIso } from "@/lib/format";
import { DocumentHeader } from "@/components/ui/document-header";
import { FormTabs, tabHasError, type FormTab } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { SALES_ORDER_TRANSITIONS, availableSalesOrderActions } from "@/lib/erp/sales-order-workflow";

/**
 * A Sales Order in all three modes: `new`, `edit` (Draft only) and `view`
 * (P79).
 *
 * It starts from an Open PO Customer, chosen once and locked: the customer,
 * the PO and the items come from it, and its address is where the goods go
 * unless another of the customer's addresses is picked. Each line takes a
 * quantity of one of the PO Customer's lines, in that line's unit, never
 * more than what other Sales Orders have left of it. No price and no tax:
 * those stay on the PO Customer, which every financial document is drawn
 * from.
 */

export type SalesOrderMode = "new" | "edit" | "view";

type LineState = { key: string; customer_order_line_id: number | null; qty: string };

let seq = 0;
const newKey = () => `l${Date.now().toString(36)}${seq++}`;
const qtyText = (n: number) => formatNumber(n, n % 1 ? 2 : 0);


export function SalesOrderForm({
  extraTabs,
  mode,
  order,
  options,
  can,
  presetCustomerOrderId = null,
  advanceStanding = {},
}: {
  /** Tabs the page composes from other modules (§3.1). */
  extraTabs?: FormTab[];
  mode: SalesOrderMode;
  order: SalesOrderView | null;
  options: SalesOrderOptions;
  can: SalesOrderAbilities;
  /** `?co=<id>` — a new Sales Order started from a PO Customer's page. */
  presetCustomerOrderId?: number | null;
  /** Where each offered PO Customer's Uang Muka stands — composed by the page from Finance (§3.1). */
  advanceStanding?: Record<number, AdvanceStanding>;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const orderById = useMemo(() => new Map(options.orders.map((o) => [o.id, o])), [options.orders]);

  const [header, setHeader] = useState<SalesOrderHeaderInput>(() => {
    if (order) return { ...order.header };
    const preset = presetCustomerOrderId ? orderById.get(presetCustomerOrderId) : undefined;
    return {
      customer_order_id: preset?.id ?? null,
      order_date: todayIso(),
      delivery_date: "",
      address_id: preset?.addressId ?? null,
      note: "",
    };
  });
  const [lines, setLines] = useState<LineState[]>(() =>
    order
      ? order.lines.map((l) => ({
          key: newKey(),
          customer_order_line_id: Number(l.customer_order_line_id),
          qty: String(l.qty),
        }))
      : []
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const source = header.customer_order_id ? orderById.get(header.customer_order_id) : undefined;
  const coLineById = useMemo(() => new Map((source?.lines ?? []).map((l) => [l.id, l])), [source]);
  const address = source?.addresses.find((a) => a.id === header.address_id);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof SalesOrderHeaderInput>(k: K, v: SalesOrderHeaderInput[K]) => {
    setHeader((x) => ({ ...x, [k]: v }));
    touch(k);
  };
  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines");
  };
  const [sourceOpen, setSourceOpen] = useState(false);
  const pickOrder = (id: number | null) => {
    setSourceOpen(false);
    if (id === header.customer_order_id) return;
    const o = id ? orderById.get(id) : undefined;
    setHeader((x) => ({ ...x, customer_order_id: id, address_id: o?.addressId ?? null }));
    setLines([]);
    touch("customer_order_id", "address_id", "_lines");
  };

  /** The picker's ticks become the lines: kept ones keep their quantity, new ones start blank. */
  const [pickerOpen, setPickerOpen] = useState(false);
  const applyPicked = (ids: number[]) => {
    setLines((ls) =>
      ids.map(
        (id) => ls.find((l) => l.customer_order_line_id === id) ?? { key: newKey(), customer_order_line_id: id, qty: "" }
      )
    );
    touch("_lines");
    setPickerOpen(false);
  };

  // Every editable document is a Draft, so its next step is the Draft's (P309).
  const next = firstStep(availableSalesOrderActions("Draft", can), SALES_ORDER_TRANSITIONS);

  async function onSave(step?: string) {
    setSaving(true);
    // Every line was picked on purpose (P81), so a blank quantity is sent and
    // refused on its row rather than quietly dropped.
    const sent = lines;
    const payload = sent.map((l) => ({ customer_order_line_id: l.customer_order_line_id, qty: l.qty, note: "" }));
    const result =
      mode === "edit" ? await updateSalesOrderAction(order!.id, header, payload) : await createSalesOrderAction(header, payload);
    setSaving(false);
    if (!result.ok) {
      // Line errors come back by position in what was sent; shown by row.
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.errors)) {
        const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        if (m) mapped[`lines.${sent[Number(m[1])]?.key}.${m[2]}`] = v;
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
    toast("Sales Order disimpan", `${result.orderNo} · Draft`, "ok");
    router.push(withStep(`/sales/order/${result.id}`, step));
  }

  const status = order?.status ?? "Draft";
  const backHref = order ? `/sales/order/${order.id}` : "/sales/order";
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (text?: string) => <div className={`ro nil${text || editing ? "" : " opt"}`}>{text ?? "tidak diisi"}</div>;
  const waitOrder = source ? null : "Pilih PO Customer dulu…";
  const lineErr = (key: string, f: string) => errors[`lines.${key}.${f}`];

  // ======================================================= header card
  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="PO Customer">
          <FormRow>
            <Field
              label="PO Customer"
              span={4}
              required={mode === "new"}
              locked={mode === "edit"}
              help={mode === "new" ? "hanya PO Customer berstatus Open" : undefined}
              error={errors.customer_order_id}
            >
              {mode === "new" ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <button type="button" className="btn" onClick={() => setSourceOpen(true)}>
                    {source ? <span className="mono">{source.orderNo}</span> : "Pilih PO Customer…"}
                  </button>
                  {source ? (
                    <span className={`bdg ${ADVANCE_STANDING[advanceStanding[source.id] ?? "none"].tone}`}>
                      {ADVANCE_STANDING[advanceStanding[source.id] ?? "none"].text}
                    </span>
                  ) : null}
                  {sourceOpen && (
                    <SalesOrderSourcePicker
                      orders={options.orders.filter((o) => o.status === "Open")}
                      standing={advanceStanding}
                      onPick={pickOrder}
                      onClose={() => setSourceOpen(false)}
                    />
                  )}
                </div>
              ) : source ? (
                ro(
                  <Link className="drl" href={`/sales/customer-order/${source.id}`}>
                    <span className="mono">{source.orderNo}</span>
                  </Link>
                )
              ) : (
                nil()
              )}
            </Field>
            <Field label="Customer" span={5}>
              {source ? (
                ro(
                  <>
                    <span className="lab">{source.customerLabel}</span>
                    <span>{source.customerName}</span>
                  </>
                )
              ) : (
                nil("menunggu PO Customer")
              )}
            </Field>
            <Field label="No. Referensi Customer" span={3}>
              {source?.poNo ? ro(<span className="mono">{source.poNo}</span>) : nil()}
            </Field>
          </FormRow>
        </FormSection>
        <FormSection title="Pengiriman">
          <FormRow>
            <Field label="Tanggal SO" span={3} required={editing} error={errors.order_date}>
              {editing ? (
                <DateInput value={header.order_date} invalid={Boolean(errors.order_date)} onChange={(v) => set("order_date", v)} />
              ) : (
                ro(formatDate(header.order_date))
              )}
            </Field>
            <Field
              label="Tanggal Kirim"
              span={3}
              required={editing}
              help={editing ? "yang direncanakan PPIC" : undefined}
              error={errors.delivery_date}
            >
              {editing ? (
                <DateInput
                  value={header.delivery_date}
                  invalid={Boolean(errors.delivery_date)}
                  onChange={(v) => set("delivery_date", v)}
                />
              ) : (
                ro(formatDate(header.delivery_date))
              )}
            </Field>
            <Field
              label="Alamat Kirim"
              span={6}
              required={editing}
              help={editing ? "mulai dari alamat PO Customer" : undefined}
              error={errors.address_id}
            >
              {editing ? (
                <Select
                  value={header.address_id ? String(header.address_id) : ""}
                  options={(source?.addresses ?? []).map((a) => ({
                    value: String(a.id),
                    label: a.text,
                    hint: a.id === source?.addressId ? "alamat PO Customer" : undefined,
                  }))}
                  placeholder="Pilih Alamat…"
                  waitingFor={waitOrder}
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
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea
                  className="ta"
                  rows={2}
                  value={header.note}
                  placeholder="Catatan untuk PPIC…"
                  onChange={(e) => set("note", e.target.value)}
                />
              ) : header.note ? (
                <div className="ro multi">{header.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        {order?.statusReason && SALES_ORDER_REASON_TEXT[status] && (
          <p className="fnote">
            <b>{SALES_ORDER_REASON_TEXT[status]}:</b> {order.statusReason}
          </p>
        )}
      </FormBody>
    </div>
  );

  // ======================================================== lines card
  const addButton = (cta?: boolean) => (
    <button className={`btn sm primary${cta ? " cta" : ""}`} onClick={() => setPickerOpen(true)}>
      <Icon name="plus" size={14} /> Tambah Item
    </button>
  );
  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="box" size={15} />
        </span>
        <div className="ct">
          <h3>Barang Dikirim</h3>
          <p>
            {editing
              ? "Pilih barang dari PO Customer lewat Tambah Item, lalu isi Qty yang dikirim pada tanggal ini."
              : "Jumlah per barang dari PO Customer, dalam satuannya."}{" "}
            Harga dan pajak tetap di PO Customer.
          </p>
        </div>
        {editing && source && lines.length > 0 && addButton()}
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
          <h4>{source ? "Belum ada barang" : "Pilih PO Customer dulu…"}</h4>
          <p>
            {source
              ? "Pilih barang PO Customer yang dikirim di Sales Order ini."
              : "Barang yang dapat dikirim mengikuti baris PO Customer."}
          </p>
          {editing && source && addButton(true)}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 560 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                <th style={{ width: editing ? 220 : 160 }}>Qty</th>
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const co = l.customer_order_line_id ? coLineById.get(l.customer_order_line_id) : undefined;
                const left = co ? co.qty - co.held : 0;
                const typed = Number(l.qty) || 0;
                const over = Boolean(co && typed > left + 1e-9);
                const lineError = lineErr(l.key, "customer_order_line_id") ?? lineErr(l.key, "qty");
                return (
                  <tr key={l.key} className={lineError || over ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      <span className="idc">
                        <span className="lab">{co?.itemLabel}</span>
                        <span className="nm">{co?.itemName}</span>
                      </span>
                      {lineError && <span className="overtag">{lineError}</span>}
                    </td>
                    <td>
                      {editing ? (
                        <>
                          <div className="qcell">
                            <MoneyInput
                              size="sm"
                              decimals={4}
                              value={l.qty}
                              over={over}
                              ariaLabel={`Qty ${co?.itemLabel ?? ""}`}
                              onChange={(v) => setLine(l.key, { qty: v })}
                            />
                            <span className="qu">{co?.uomLabel}</span>
                          </div>
                          {co && (
                            <span className="fulltag">
                              maks. {qtyText(left)} {co.uomLabel}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="qview">
                          <span className="mny">{qtyText(Number(l.qty))}</span>
                          <span className="lab">{co?.uomLabel}</span>
                        </span>
                      )}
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
      {pickerOpen && source && (
        <SalesOrderLinePicker
          lines={source.lines}
          current={lines.flatMap((l) => (l.customer_order_line_id ? [l.customer_order_line_id] : []))}
          orderNo={source.orderNo}
          onApply={applyPicked}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );

  // ============================================================ page
  return (
    <>
      <DocumentHeader
        module="Penjualan"
        trail={[{ label: "Sales Order", href: "/sales/order" }]}
        icon="cal"
        number={order?.orderNo}
        placeholder="Sales Order Baru"
        status={status}
        statusLabel={{ text: SALES_ORDER_STATUS_TEXT[status], tone: SALES_ORDER_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <SalesOrderActions id={order!.id} subject={order!.orderNo} status={status} can={can} />
        )}
      </DocumentHeader>

      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[
              { key: "lines", label: "Barang", icon: "box", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard },
              ...(extraTabs ?? []),
            ]}
          />
        </div>
      </div>
    </>
  );
}
