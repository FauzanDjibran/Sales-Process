"use client";

import { useMemo, useState } from "react";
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
import { PurchaseReturnActions } from "@/components/purchasing/purchase-return-actions";
import { PurchaseReturnLinePicker } from "@/components/purchasing/purchase-return-line-picker";
import { createPurchaseReturnAction, updatePurchaseReturnAction } from "@/app/actions/purchase-return";
import {
  PURCHASE_RETURN_REASONS,
  PURCHASE_RETURN_REASON_TEXT,
  PURCHASE_RETURN_STATUS_BADGE,
  PURCHASE_RETURN_STATUS_TEXT,
  purchaseReturnReasonLabel,
  type PurchaseReturnAbilities,
} from "@/lib/erp/purchase-return-workflow";
import type { PurchaseReturnHeaderInput, PurchaseReturnOptions, PurchaseReturnView } from "@/lib/erp/purchase-return";
import { formatDate, todayIso, formatQty } from "@/lib/format";
import { FormTabs, tabHasError, type FormTab } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { PURCHASE_RETURN_TRANSITIONS, availablePurchaseReturnActions } from "@/lib/erp/purchase-return-workflow";

/**
 * A Purchase Return in all three modes: `new`, `edit` (Draft only) and `view`
 * (P383, `Sales-Return-Plan.md` §4).
 *
 * It starts from an approved Purchase Order with a posted stock Receipt Note,
 * chosen once and locked — choosing it reloads the page on `?po=`, so only that
 * order's receipts are read. Its lines are lines of those Receipt Notes, picked
 * in a dialog, each a quantity in the order line's unit never more than what
 * came in less what other returns hold. No lot (the Delivery Note picks it), no
 * price and no tax.
 */

export type PurchaseReturnMode = "new" | "edit" | "view";

type LineState = { key: string; receipt_note_line_id: number | null; qty: string };

let seq = 0;
const newKey = () => `l${Date.now().toString(36)}${seq++}`;
const qtyText = formatQty;

export function PurchaseReturnForm({
  extraTabs,
  mode,
  ret,
  options,
  billing,
  can,
}: {
  /** Tabs the page composes from other modules (§3.1). */
  extraTabs?: FormTab[];
  mode: PurchaseReturnMode;
  ret: PurchaseReturnView | null;
  options: PurchaseReturnOptions;
  /** Which Invoice Pembelian billed each Receipt Note line — composed by the page from the invoice module. */
  billing: Record<number, { no: string }>;
  can: PurchaseReturnAbilities;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const source = options.source;

  const [header, setHeader] = useState<PurchaseReturnHeaderInput>(() =>
    ret
      ? { ...ret.header }
      : {
          purchase_order_id: source?.id ?? null,
          return_date: todayIso(),
          reason: "",
          reason_note: "",
          supplier_return_no: "",
          note: "",
        }
  );
  const [lines, setLines] = useState<LineState[]>(() =>
    (ret?.lines ?? []).map((l) => ({ key: newKey(), receipt_note_line_id: Number(l.receipt_note_line_id), qty: String(l.qty) }))
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const rnLineById = useMemo(() => new Map((source?.lines ?? []).map((l) => [l.id, l])), [source]);
  const shipped = useMemo(() => new Map((ret?.lines ?? []).map((l) => [Number(l.receipt_note_line_id), l.shipped])), [ret]);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof PurchaseReturnHeaderInput>(k: K, v: PurchaseReturnHeaderInput[K]) => {
    setHeader((x) => ({ ...x, [k]: v }));
    touch(k);
  };
  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines");
  };
  /** The picker's ticks become the lines: kept ones keep their quantity, new ones start blank. */
  const applyPicked = (ids: number[]) => {
    setLines((ls) =>
      ids.map((id) => ls.find((l) => l.receipt_note_line_id === id) ?? { key: newKey(), receipt_note_line_id: id, qty: "" })
    );
    touch("_lines");
    setPickerOpen(false);
  };

  // Every editable document is a Draft, so its next step is the Draft's (P309).
  const next = firstStep(availablePurchaseReturnActions("Draft", can), PURCHASE_RETURN_TRANSITIONS);

  async function onSave(step?: string) {
    setSaving(true);
    // Every line was picked on purpose, so a blank quantity is sent and refused on its row.
    const sent = lines;
    const payload = sent.map((l) => ({ receipt_note_line_id: l.receipt_note_line_id, qty: l.qty, note: "" }));
    const result =
      mode === "edit" ? await updatePurchaseReturnAction(ret!.id, header, payload) : await createPurchaseReturnAction(header, payload);
    setSaving(false);
    if (!result.ok) {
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
    toast("Purchase Return disimpan", `${result.returnNo} · Draft`, "ok");
    router.push(withStep(`/purchasing/return/${result.id}`, step));
  }

  const status = ret?.status ?? "Draft";
  const backHref = ret ? `/purchasing/return/${ret.id}` : "/purchasing/return";
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (text?: string) => <div className={`ro nil${text || editing ? "" : " opt"}`}>{text ?? "tidak diisi"}</div>;
  const lineErr = (key: string, f: string) => errors[`lines.${key}.${f}`];
  const showShipped = status === "Open" || status === "Closed";

  // ======================================================= header card
  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Sumber">
          <FormRow>
            <Field
              label="Purchase Order"
              span={4}
              required={mode === "new"}
              locked={mode === "edit"}
              help={mode === "new" ? "yang punya Receipt Note posted" : undefined}
              error={errors.purchase_order_id}
            >
              {mode === "new" ? (
                <Combobox
                  value={header.purchase_order_id}
                  options={options.orders.map((o) => ({ id: o.id, label: o.orderNo, name: o.supplierName, active: true }))}
                  placeholder="Pilih Purchase Order…"
                  emptyText="Belum ada Purchase Order dengan barang stok yang diterima dan diposting."
                  invalid={Boolean(errors.purchase_order_id)}
                  onChange={(id) => router.replace(id ? `/purchasing/return/new?po=${id}` : "/purchasing/return/new")}
                />
              ) : source ? (
                ro(
                  <>
                    <Link className="drl" href={`/purchasing/order/goods/${source.id}`}>
                      <span className="mono">{source.orderNo}</span>
                    </Link>
                    <span className="rx">Purchase Order</span>
                  </>
                )
              ) : (
                nil()
              )}
            </Field>
            <Field label="Partner" span={5}>
              {source ? (
                ro(
                  <>
                    <span className="lab">{source.supplierLabel}</span>
                    <span>{source.supplierName}</span>
                  </>
                )
              ) : (
                nil("menunggu Purchase Order")
              )}
            </Field>
            <Field label="Jenis" span={3}>
              {source ? ro(<span className="bdg t-slate">Barang</span>) : nil("—")}
            </Field>
          </FormRow>
        </FormSection>
        <FormSection title="Retur">
          <FormRow>
            <Field label="Tanggal Retur" span={3} required={editing} error={errors.return_date}>
              {editing ? (
                <DateInput value={header.return_date} invalid={Boolean(errors.return_date)} onChange={(v) => set("return_date", v)} />
              ) : (
                ro(formatDate(header.return_date))
              )}
            </Field>
            <Field label="Alasan" span={3} required={editing} error={errors.reason}>
              {editing ? (
                <Select
                  value={header.reason}
                  options={PURCHASE_RETURN_REASONS.map((r) => ({ value: r.key, label: r.label }))}
                  placeholder="Pilih Alasan…"
                  invalid={Boolean(errors.reason)}
                  onChange={(v) => set("reason", v)}
                />
              ) : (
                ro(purchaseReturnReasonLabel(header.reason))
              )}
            </Field>
            <Field
              label="Keterangan Alasan"
              span={6}
              required={editing && header.reason === "other"}
              help={editing && header.reason !== "other" ? "jika perlu" : undefined}
              error={errors.reason_note}
            >
              {editing ? (
                <input
                  className={`inp${errors.reason_note ? " bad" : ""}`}
                  value={header.reason_note}
                  placeholder="Mis. kemasan penyok saat diterima…"
                  autoComplete="off"
                  onChange={(e) => set("reason_note", e.target.value)}
                />
              ) : header.reason_note ? (
                ro(header.reason_note)
              ) : (
                nil()
              )}
            </Field>
            <Field label="No. Retur Supplier" span={4} help={editing ? "nomor RMA dari supplier, jika ada" : undefined}>
              {editing ? (
                <input
                  className="inp idf"
                  value={header.supplier_return_no}
                  placeholder="Nomor RMA / retur…"
                  autoComplete="off"
                  onChange={(e) => set("supplier_return_no", e.target.value)}
                />
              ) : header.supplier_return_no ? (
                ro(<span className="mono">{header.supplier_return_no}</span>)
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
                  placeholder="Catatan untuk gudang…"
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
        {ret?.statusReason && PURCHASE_RETURN_REASON_TEXT[status] && (
          <p className="fnote">
            <b>{PURCHASE_RETURN_REASON_TEXT[status]}:</b> {ret.statusReason}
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
          <h3>Barang Diretur</h3>
          <p>
            {editing
              ? "Pilih barang dari Receipt Note yang sudah diposting lewat Tambah Item, lalu isi Qty yang dikembalikan."
              : "Jumlah per barang dalam satuan Purchase Order."}{" "}
            Lot dipilih gudang di Delivery Note.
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
          <h4>{source ? "Belum ada barang" : "Pilih Purchase Order dulu…"}</h4>
          <p>
            {source
              ? "Pilih barang Receipt Note yang dikembalikan ke supplier."
              : "Barang yang dapat diretur mengikuti Receipt Note stok yang sudah diposting pada Purchase Order."}
          </p>
          {editing && source && addButton(true)}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th style={{ width: 210 }}>Receipt Note</th>
                <th>Barang</th>
                <th style={{ width: editing ? 220 : 150 }}>Qty</th>
                {showShipped && <th style={{ width: 130 }}>Dikirim</th>}
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const dn = l.receipt_note_line_id ? rnLineById.get(l.receipt_note_line_id) : undefined;
                const left = dn ? dn.qty - dn.held : 0;
                const typed = Number(l.qty) || 0;
                const over = Boolean(dn && typed > left + 1e-9);
                const lineError = lineErr(l.key, "receipt_note_line_id") ?? lineErr(l.key, "qty");
                return (
                  <tr key={l.key} className={lineError || over ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      {dn && (
                        <span className="idc">
                          <Link className="lab" href={`/inventory/receipt-note/${dn.receiptNoteId}`}>
                            {dn.rnNo}
                          </Link>
                          <span className="nm">
                            terima {formatDate(dn.rnDate)}
                            {billing[dn.id] ? ` · ditagih ${billing[dn.id].no}` : ""}
                          </span>
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="idc">
                        <span className="lab">{dn?.itemLabel}</span>
                        <span className="nm">{dn?.itemName}</span>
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
                              ariaLabel={`Qty ${dn?.itemLabel ?? ""}`}
                              onChange={(v) => setLine(l.key, { qty: v })}
                            />
                            <span className="qu">{dn?.uomLabel}</span>
                          </div>
                          {dn && (
                            <span className="fulltag">
                              maks. {qtyText(left)} {dn.uomLabel}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="qview">
                          <span className="mny">{qtyText(Number(l.qty))}</span>
                          <span className="lab">{dn?.uomLabel}</span>
                        </span>
                      )}
                    </td>
                    {showShipped && (
                      <td>
                        <span className="qview">
                          <span className="mny">{qtyText(shipped.get(Number(l.receipt_note_line_id)) ?? 0)}</span>
                          <span className="lab">{dn?.uomLabel}</span>
                        </span>
                      </td>
                    )}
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
        <PurchaseReturnLinePicker
          lines={source.lines}
          current={lines.flatMap((l) => (l.receipt_note_line_id ? [l.receipt_note_line_id] : []))}
          orderNo={source.orderNo}
          billing={billing}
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
        module="Pembelian"
        trail={[{ label: "Purchase Return", href: "/purchasing/return" }]}
        icon="box"
        number={ret?.returnNo}
        placeholder="Purchase Return Baru"
        status={status}
        statusLabel={{ text: PURCHASE_RETURN_STATUS_TEXT[status], tone: PURCHASE_RETURN_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <PurchaseReturnActions id={ret!.id} subject={ret!.returnNo} status={status} can={can} />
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
