"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Amount } from "@/components/ui/amount";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { MoneyInput, qtyDecimals } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { ReceiptNoteActions } from "./receipt-note-actions";
import { ReceiptNoteLinePicker, type PickerLine } from "@/components/inventory/receipt-note-line-picker";
import { Select } from "@/components/ui/select";
import { ReceiptLotDialog, type ReceiptLot } from "@/components/inventory/receipt-lot-dialog";
import { ReturnLotDialog, type ReturnLot } from "@/components/inventory/return-lot-dialog";
import { createReceiptNoteAction, updateReceiptNoteAction } from "@/app/actions/receipt-note";
import { RECEIPT_NOTE_STATUS_BADGE, RECEIPT_NOTE_STATUS_TEXT, RETURN_REDELIVERY, SALES_RETURN, cumulativeShare, lotBaseQtys, receivedBaseQty, type ReceiptNoteAbilities } from "@/lib/erp/receipt-note-workflow";
import { RECEIPT_NOTE_PURPOSES, RECEIPT_NOTE_PURPOSE_KEYS, type ReceiptNotePurposeKey } from "@/lib/erp/receipt-note-purposes";
import { ReceiptWeighDialog } from "@/components/inventory/receipt-weigh-dialog";
import { WEIGHING_RESULT_TEXT, weigh } from "@/lib/erp/receipt-weighting";
import type { ReceiptNoteHeaderInput, ReceiptNoteOptions, ReceiptNoteView, RedeliveryReceiptOptions, ReturnReceiptOptions, RnSourceLine, RrSourceTracking } from "@/lib/erp/receipt-note";
import { RETURN_OUTCOME_TEXT, type ReturnOutcome } from "@/lib/erp/return-decision-workflow";
import { PURCHASE_ORDER_KINDS, purchaseOrderKindOf } from "@/lib/erp/purchase-order-workflow";
import { formatDate, formatMoney, formatQty, todayIso } from "@/lib/format";
import { DocumentHeader } from "@/components/ui/document-header";
import { JournalReference } from "@/components/ui/journal-reference";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { RECEIPT_NOTE_TRANSITIONS, availableReceiptNoteActions } from "@/lib/erp/receipt-note-workflow";

/**
 * A Receipt Note of any purpose in all three modes (P125, P289, P373). What
 * differs between purposes is read from `receipt-note-purposes.ts`:
 *
 * - **Penerimaan Pembelian** — one Open Purchase Order, chosen once; lines picked
 *   from it (B18) in the PO's unit; a weighed item opens its Penimbangan (P321);
 *   a Kelola Stok line is split into **new** lots in a dialog (B19, P338), any
 *   other line is an expense; its value is the line's share of the PO's DPP (B20).
 * - **Penerimaan Retur Penjualan** — one Open Sales Return; its lines picked
 *   in the same dialog (RP3), each a base quantity of a return line typed on the
 *   line, never weighed (RP4); it comes back as **the lots that
 *   left** on the Delivery Note, each under the stock status the warehouse
 *   chooses, at the value it left at.
 * - **Penerimaan Retur Pembelian** (P423) — one Open Keputusan Retur Pembelian;
 *   what the supplier sends in place of returned goods comes in as new lots, the
 *   same goods sent back as the lots that left, at what waits for them.
 *
 * A new one starts on its Tujuan (RP1): choosing another reloads the page on
 * it, so only that purpose's sources are read. The value shown is provisional on a Draft and as stored once posted.
 */

type LineState = {
  key: string;
  source_doc_line_id: number;
  /** A weighed line's `qty` is the supplier's SJ; `scale` what it weighed (P321). */
  qty: string;
  scale: string;
  note: string;
  /** New lots, for a purchase. */
  lots: ReceiptLot[];
  /** Lots that left on the Delivery Note, for a return. */
  rlots: ReturnLot[];
};

let seq = 0;
const newKey = () => `k${Date.now().toString(36)}${seq++}`;
const money = (n: number) => formatMoney(n, "IDR");
const qtyText = formatQty;

/** A source whose goods come back, or in their place, in base units: a Sales Return, or a Keputusan Retur Pembelian. */
type BaseSourceLine = {
  id: number;
  itemLabel: string;
  itemName: string;
  uomLabel: string;
  qty: number;
  held: number;
  warehouseId: number | null;
  trackings: RrSourceTracking[];
  /** Only a decision's line: *Ganti Barang* comes in as new lots, at its share of what waits. */
  outcome?: ReturnOutcome;
  hasExpiry?: boolean;
  waiting?: { qty: number; value: number };
};
type BaseSource = { id: number; no: string; partner: { label: string; name: string }; href: string; about: string; lines: BaseSourceLine[] };

const salesReturns = (o: ReturnReceiptOptions): BaseSource[] =>
  o.returns.map((r) => ({ id: r.id, no: r.returnNo, partner: { label: r.customerLabel, name: r.customerName }, href: `/sales/return/${r.id}`, about: `PO Customer ${r.customerOrderNo}`, lines: r.lines }));

const supplierDecisions = (o: RedeliveryReceiptOptions): BaseSource[] =>
  o.decisions.map((d) => ({
    id: d.id,
    no: d.decisionNo,
    partner: { label: d.note.supplierLabel, name: d.note.supplierName },
    href: `/purchasing/return-decision/${d.id}`,
    about: d.note.returnNo,
    lines: d.lines.map((l) => ({
      id: l.id,
      itemLabel: l.from.itemLabel,
      itemName: `${l.from.itemName} · ${RETURN_OUTCOME_TEXT[l.outcome]}`,
      uomLabel: l.from.uomLabel,
      qty: l.qty,
      held: l.held,
      warehouseId: d.note.warehouseId,
      trackings: l.trackings,
      outcome: l.outcome,
      hasExpiry: l.from.hasExpiry,
      waiting: l.waiting,
    })),
  }));

const rrLeft = (l: BaseSourceLine) => Math.max(0, l.qty - l.held);
const blank = (id: number, qty: string): LineState => ({ key: newKey(), source_doc_line_id: id, qty, scale: "", note: "", lots: [], rlots: [] });

type Common = {
  mode: "new" | "edit" | "view";
  note: ReceiptNoteView | null;
  can: ReceiptNoteAbilities;
  /** The Stock Receipt its posting made for what weighed beyond tolerance (P321). */
  bonus?: { id: number; no: string } | null;
  /** For a posted note: the live Invoice Pembelian billing each line, by line id. */
  billing?: Record<number, { id: number; no: string }> | null;
  /** A source to start a new one on (`?source=`). */
  presetSourceId?: number | null;
};
type Props =
  | (Common & { purpose: "purchase_receipt"; options: ReceiptNoteOptions })
  | (Common & { purpose: typeof SALES_RETURN; options: ReturnReceiptOptions })
  | (Common & { purpose: typeof RETURN_REDELIVERY; options: RedeliveryReceiptOptions });

export function ReceiptNoteForm(props: Props) {
  const { mode, note, can, bonus, billing = null, presetSourceId = null } = props;
  const purpose: ReceiptNotePurposeKey = props.purpose;
  const pp = RECEIPT_NOTE_PURPOSES[purpose];
  // Everything but a purchase comes from a source counted in base units.
  const isReturn = props.purpose !== "purchase_receipt";
  const orders = props.purpose === "purchase_receipt" ? props.options.orders : [];
  const returns = props.purpose === SALES_RETURN ? salesReturns(props.options) : props.purpose === RETURN_REDELIVERY ? supplierDecisions(props.options) : [];
  const statuses = props.purpose === "purchase_receipt" ? [] : props.options.statuses;
  const warehouses = props.options.warehouses;

  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const available = statuses.find((s) => s.label === "TERSEDIA")?.id ?? null;
  const returnById = new Map(returns.map((r) => [r.id, r]));
  /** Whether a line comes in as the lots that left on the source, rather than new ones. */
  const takesSourceLots = (id: number) => isReturn && !returns.some((r) => r.lines.some((l) => l.id === id && l.outcome === "Replacement"));
  const presetReturn = isReturn && presetSourceId ? returnById.get(presetSourceId) : undefined;
  const presetOrder = !isReturn && presetSourceId ? orders.find((o) => o.id === presetSourceId) : undefined;

  const [header, setHeader] = useState<ReceiptNoteHeaderInput>(() =>
    note
      ? { ...note.header }
      : {
          purpose,
          source_doc_id: presetReturn?.id ?? presetOrder?.id ?? null,
          rn_date: todayIso(),
          warehouse_id: presetReturn ? (presetReturn.lines[0]?.warehouseId ?? null) : presetOrder?.itemType === "Barang" ? (presetOrder.warehouseId ?? null) : null,
          supplier_dn_no: "",
          note: "",
        }
  );
  const [lines, setLines] = useState<LineState[]>(() =>
    note
      ? note.lines.map((l) => ({
          key: newKey(),
          source_doc_line_id: Number(l.source_doc_line_id),
          qty: String(l.qty),
          scale: l.weighing ? String(l.weighing.scale) : "",
          note: l.note,
          lots: takesSourceLots(Number(l.source_doc_line_id)) ? [] : (l.lots ?? []).map((p) => ({ key: newKey(), tracking_no: p.tracking_no, expiry_date: p.expiry_date, location_id: p.location_id ?? null, qty: String(p.qty) })),
          rlots: takesSourceLots(Number(l.source_doc_line_id))
            ? (l.lots ?? []).map((p) => ({
                key: newKey(),
                source_tracking_id: Number(p.source_tracking_id),
                qty: String(p.qty),
                location_id: p.location_id ?? null,
                stock_status_id: p.stock_status_id ?? null,
              }))
            : [],
        }))
      : []
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [lotsOf, setLotsOf] = useState<string | null>(null);
  const [weighOf, setWeighOf] = useState<string | null>(null);

  const status = note?.status ?? "Draft";
  const order = isReturn ? null : (orders.find((o) => o.id === header.source_doc_id) ?? null);
  const sr = isReturn && header.source_doc_id ? returnById.get(header.source_doc_id) : undefined;
  const poLine = useMemo(() => new Map((order?.lines ?? []).map((l) => [l.id, l])), [order]);
  const srLine = new Map((sr?.lines ?? []).map((l) => [l.id, l]));
  const hasSource = Boolean(order || sr);
  const goods = order ? order.itemType === "Barang" : true;
  // A warehouse that has locations puts each lot row in one of its locations.
  const warehouse = warehouses.find((w) => w.id === header.warehouse_id) ?? null;
  const located = goods && Boolean(warehouse?.useLocation);
  const locationLabel = new Map((warehouse?.locations ?? []).map((x) => [x.id, x.label]));
  const statusName = new Map(statuses.map((s) => [s.id, s.name]));

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof ReceiptNoteHeaderInput>(k: K, v: ReceiptNoteHeaderInput[K]) => {
    setHeader((h) => ({ ...h, [k]: v }));
    touch(k);
  };
  /** Another warehouse has other locations, so the lots' locations are cleared. */
  const pickWarehouse = (id: number | null) => {
    set("warehouse_id", id);
    setLines((ls) => ls.map((l) => ({ ...l, lots: l.lots.map((x) => ({ ...x, location_id: null })), rlots: l.rlots.map((x) => ({ ...x, location_id: null })) })));
  };
  const pickSource = (id: number | null) => {
    if (isReturn) {
      const r = id ? returnById.get(id) : undefined;
      setHeader((h) => ({ ...h, source_doc_id: id, warehouse_id: r?.lines[0]?.warehouseId ?? h.warehouse_id }));
      setLines([]);
    } else {
      const o = orders.find((x) => x.id === id);
      setHeader((h) => ({ ...h, source_doc_id: id, warehouse_id: o?.itemType === "Barang" ? (o.warehouseId ?? null) : null }));
      setLines([]);
    }
    touch("source_doc_id", "warehouse_id", "_lines");
  };
  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines");
  };
  const leftOf = (id: number) => {
    if (isReturn) {
      const l = srLine.get(id);
      return l ? rrLeft(l) : 0;
    }
    const l = poLine.get(id);
    return l ? Math.max(0, l.qty - l.held) : 0;
  };
  const applyPick = (ids: number[]) => {
    const keep = lines.filter((l) => ids.includes(l.source_doc_line_id));
    const have = new Set(keep.map((l) => l.source_doc_line_id));
    const added = ids.filter((id) => !have.has(id)).map((id) => blank(id, String(+leftOf(id).toFixed(6))));
    setLines([...keep, ...added]);
    setPicking(false);
    touch("_lines");
  };

  /** The Timbangan a line is weighed by: its own once stored, else the item's. */
  const ruleOf = (l: LineState, i: number) => {
    if (!pp.weighs) return null;
    const p = poLine.get(l.source_doc_line_id);
    if (mode === "view" && note?.lines[i]?.weighing) return note.lines[i].weighing!.rule;
    return p?.isStock && status !== "Posted" ? p.weighting : null;
  };
  const weighed = (l: LineState, p: RnSourceLine) =>
    p.isStock && p.weighting && Number(l.scale) > 0 && Number(l.qty) > 0
      ? weigh({ sj: Number(l.qty), sjBase: receivedBaseQty(Number(l.qty), p), factor: p.uomFactor, scale: Number(l.scale), rule: p.weighting })
      : null;
  /** What a purchase line being edited receives, as the save will store it. */
  const received = (l: LineState, p: RnSourceLine) => {
    const w = weighed(l, p);
    return w ? { qty: w.received, base: w.receivedBase } : { qty: Number(l.qty) || 0, base: receivedBaseQty(Number(l.qty) || 0, p) };
  };
  /** New quantity or weight: one lot follows what is received; a weighing is redone when the SJ changes. */
  const setQty = (l: LineState, p: RnSourceLine | undefined, qty: string, scale: string) => {
    if (isReturn) {
      setLine(l.key, { qty, rlots: l.rlots.length === 1 ? [{ ...l.rlots[0], qty }] : l.rlots, lots: l.lots.length === 1 ? [{ ...l.lots[0], qty }] : l.lots });
      return;
    }
    const got = p ? received({ ...l, qty, scale }, p).qty : 0;
    setLine(l.key, { qty, scale, lots: l.lots.length === 1 ? [{ ...l.lots[0], qty: String(got) }] : l.lots });
  };

  /** What a line is in base units: as stored, or as the save will store it (P320). A return is in base units. */
  const baseOf = (l: LineState, i: number) => {
    if (mode === "view") return note?.lines[i]?.baseQty ?? 0;
    if (isReturn) return Number(l.qty) || 0;
    const p = poLine.get(l.source_doc_line_id);
    return p ? received(l, p).base : 0;
  };
  /** What a line receives in its own unit: as stored, or as the save will store it. */
  const qtyOf = (l: LineState, i: number) => {
    if (mode === "view") return note?.lines[i]?.received ?? Number(l.qty);
    if (isReturn) return Number(l.qty) || 0;
    const p = poLine.get(l.source_doc_line_id);
    return p ? received(l, p).qty : 0;
  };
  const lineInfo = (l: LineState) => {
    const p = poLine.get(l.source_doc_line_id);
    const r = srLine.get(l.source_doc_line_id);
    return { p, r, itemLabel: p?.itemLabel ?? r?.itemLabel, itemName: p?.itemName ?? r?.itemName, uomLabel: p?.uomLabel ?? r?.uomLabel ?? "" };
  };

  /** A line's lots in one phrase: how many, and how much of the line they hold. */
  const lotSummary = (l: LineState, i: number, uom: string) => {
    const fromSource = takesSourceLots(l.source_doc_line_id);
    const rows: { qty: string }[] = fromSource ? l.rlots : l.lots;
    if (!rows.length) return "Belum diisi";
    const held = +rows.reduce((s, x) => s + (Number(x.qty) || 0), 0).toFixed(6);
    const names = fromSource
      ? [...new Set(l.rlots.map((x) => srLine.get(l.source_doc_line_id)?.trackings.find((t) => t.id === x.source_tracking_id)?.trackingNo ?? ""))].join(", ")
      : l.lots.map((x) => x.tracking_no.trim() || "otomatis").join(", ");
    return `${rows.length} lot · ${qtyText(held)} / ${qtyText(qtyOf(l, i))} ${uom} · ${names}`;
  };

  /** A line's value: as stored once posted; on a Draft, its share of the PO's DPP or of what its lots left at. */
  const valueOf = (l: LineState, i: number) => {
    if (mode === "view" && status === "Posted") return note?.lines[i]?.value ?? 0;
    if (isReturn) {
      const r = srLine.get(l.source_doc_line_id);
      // What waits for the decision's goods, by its share (P423).
      if (r?.waiting) return r.waiting.qty > 0 ? Math.round((r.waiting.value * Math.min(Number(l.qty) || 0, r.waiting.qty)) / r.waiting.qty) : 0;
      return l.rlots.reduce((s, x) => {
        const t = r?.trackings.find((y) => y.id === x.source_tracking_id);
        return s + (t ? cumulativeShare(t.cost, t.baseQty, Math.max(0, t.baseQty - t.room), Math.min(Number(x.qty) || 0, t.room)) : 0);
      }, 0);
    }
    if (mode === "view") return note?.lines[i]?.value ?? 0;
    const p = poLine.get(l.source_doc_line_id);
    return p ? cumulativeShare(p.baseDpp, p.qty, p.received, Math.min(received(l, p).qty, Math.max(0, p.qty - p.received))) : 0;
  };
  const total = lines.reduce((s, l, i) => s + valueOf(l, i), 0);

  // Every editable document is a Draft, so its next step is the Draft's (P309).
  const next = firstStep(availableReceiptNoteActions("Draft", can), RECEIPT_NOTE_TRANSITIONS);

  async function onSave(step?: string) {
    setSaving(true);
    const payload = lines.map((l) => ({
      source_doc_line_id: l.source_doc_line_id,
      qty: l.qty,
      qty_weighting: l.scale,
      note: l.note,
      lots: takesSourceLots(l.source_doc_line_id)
        ? l.rlots.map((p) => ({ tracking_no: "", expiry_date: "", source_tracking_id: p.source_tracking_id, qty: p.qty, location_id: p.location_id, stock_status_id: p.stock_status_id }))
        : l.lots.map((p) => ({ tracking_no: p.tracking_no, expiry_date: p.expiry_date, location_id: p.location_id, qty: p.qty })),
    }));
    const result = mode === "edit" ? await updateReceiptNoteAction(note!.id, { ...header, purpose }, payload) : await createReceiptNoteAction({ ...header, purpose }, payload);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Receipt Note disimpan", `${result.rnNo} · Draft`, "ok");
    router.push(withStep(`/inventory/receipt-note/${result.id}`, step));
  }

  const ro = (n: React.ReactNode) => <div className="ro">{n}</div>;
  const nil = (t?: string) => <div className={`ro nil${t || editing ? "" : " opt"}`}>{t ?? "tidak diisi"}</div>;
  const sourceOptions = isReturn
    ? returns.map((r) => ({ id: r.id, label: r.no, name: r.partner.name, active: true }))
    : orders.map((o) => ({ id: o.id, label: o.orderNo, name: `${o.supplierLabel} · ${o.supplierName}`, active: true }));
  const sourceLink = isReturn
    ? sr && { href: sr.href, no: sr.no }
    : order && { href: `${PURCHASE_ORDER_KINDS[purchaseOrderKindOf(order.itemType)].path}/${order.id}`, no: order.orderNo };
  const partner = isReturn ? sr?.partner : order && { label: order.supplierLabel, name: order.supplierName };
  const waiting = `menunggu ${pp.sourceNoun}`;
  const pickerLines: PickerLine[] = order
    ? order.lines.map((l) => ({ ...l, base: l.uomFactor !== 1 ? { qty: l.baseQty, uomLabel: l.baseUomLabel } : undefined }))
    : (sr?.lines ?? []);

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Sumber">
          <FormRow>
            <Field label="Tujuan" span={3} required={mode === "new"} locked={mode === "edit"}>
              {mode === "new" ? (
                <Select
                  value={purpose}
                  options={RECEIPT_NOTE_PURPOSE_KEYS.map((k) => ({ value: k, label: RECEIPT_NOTE_PURPOSES[k].label }))}
                  onChange={(v) => v && v !== purpose && router.push(`/inventory/receipt-note/new?purpose=${v}`)}
                />
              ) : (
                ro(pp.label)
              )}
            </Field>
            <Field label="No. Referensi" span={3} required={mode === "new"} locked={mode === "edit"} help={mode === "new" ? pp.sourceHelp : undefined} error={errors.source_doc_id}>
              {mode === "new" ? (
                <Combobox
                  value={header.source_doc_id}
                  options={sourceOptions}
                  placeholder={`Pilih ${pp.sourceNoun}…`}
                  emptyText={pp.sourceEmpty}
                  invalid={Boolean(errors.source_doc_id)}
                  onChange={pickSource}
                />
              ) : sourceLink ? (
                ro(
                  <>
                    <Link className="drl" href={sourceLink.href}>
                      <span className="mono">{sourceLink.no}</span>
                    </Link>
                    <span className="rx">{sr ? `${pp.sourceNoun} · ${sr.about}` : pp.sourceNoun}</span>
                  </>
                )
              ) : (
                nil()
              )}
            </Field>
            <Field label="Partner" span={3}>
              {partner ? ro(<><span className="lab">{partner.label}</span><span>{partner.name}</span></>) : nil(waiting)}
            </Field>
            <Field label="Jenis" span={3}>
              {order ? ro(<span className="bdg t-slate">{order.itemType}</span>) : sr ? ro(<span className="bdg t-slate">Barang</span>) : nil("—")}
            </Field>
          </FormRow>
        </FormSection>
        <FormSection title="Penerimaan">
          <FormRow>
            <Field label="Tanggal Terima" span={3} required={editing} error={errors.rn_date}>
              {editing ? <DateInput value={header.rn_date} invalid={Boolean(errors.rn_date)} onChange={(v) => set("rn_date", v)} /> : ro(formatDate(header.rn_date))}
            </Field>
            {goods && (
              <Field label="Gudang" span={3} required={editing} help={editing && isReturn ? "mulai dari gudang pengiriman" : undefined} error={errors.warehouse_id}>
                {editing ? (
                  <Combobox
                    value={header.warehouse_id}
                    options={warehouses.map((w) => ({ id: w.id, label: w.label, name: w.name, active: w.active }))}
                    placeholder="Pilih Gudang…"
                    invalid={Boolean(errors.warehouse_id)}
                    onChange={pickWarehouse}
                  />
                ) : warehouse ? (
                  ro(<><span className="lab">{warehouse.label}</span><span>{warehouse.name}</span></>)
                ) : (
                  nil()
                )}
              </Field>
            )}
            <Field label="No. Surat Jalan Partner" span={3} help={editing ? "jika ada" : undefined}>
              {editing ? (
                <input className="inp idf" value={header.supplier_dn_no} autoComplete="off" onChange={(e) => set("supplier_dn_no", e.target.value)} />
              ) : header.supplier_dn_no ? (
                ro(<span className="mono">{header.supplier_dn_no}</span>)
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
                  placeholder={isReturn ? "Kondisi barang saat diterima…" : "Keterangan tambahan (opsional)…"}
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
        {bonus && (
          <FormSection title="Bonus">
            <FormRow>
              <Field label="Stock Receipt" span={4} help="bernilai 0">
                {ro(
                  <Link className="drl" href={`/inventory/stock-receipt/${bonus.id}`}>
                    <span className="mono">{bonus.no}</span>
                  </Link>
                )}
              </Field>
            </FormRow>
          </FormSection>
        )}
        <JournalReference id={note?.journalId} no={note?.journalNo} />
        <p className="fnote">
          {note?.cancelReason ? (
            <>
              <b>Dibatalkan:</b> {note.cancelReason}
            </>
          ) : status === "Posted" ? (
            "Barang sudah masuk stok atau dibebankan. Receipt Note yang diposting tidak dapat diubah atau dibatalkan."
          ) : (
            pp.draftNote
          )}
        </p>
      </FormBody>
    </div>
  );

  const addButton = hasSource && (
    <button className="btn sm" onClick={() => setPicking(true)}>
      <Icon name="plus" size={14} /> {pp.pickLabel}
    </button>
  );

  /** A posted or stored line's lots, read. */
  const lotsRead = (l: LineState, i: number, uom: string, baseUom: string) => {
    if (takesSourceLots(l.source_doc_line_id)) {
      const tracks = new Map((srLine.get(l.source_doc_line_id)?.trackings ?? []).map((t) => [t.id, t]));
      return l.rlots.map((p, j) => {
        const lotValue = status === "Posted" ? note?.lines[i]?.lotValues[j] : undefined;
        return (
          <div key={p.key} className="idc">
            <span className="lab">{tracks.get(p.source_tracking_id)?.trackingNo}</span>
            <span className="nm">
              {qtyText(Number(p.qty))} {uom} · {statusName.get(p.stock_status_id ?? 0) ?? "Tersedia"}
              {p.location_id ? ` · ${locationLabel.get(p.location_id) ?? ""}` : ""}
              {lotValue != null && (
                <>
                  {" · "}
                  <Amount value={lotValue} />
                </>
              )}
            </span>
          </div>
        );
      });
    }
    const base = lotBaseQtys(qtyOf(l, i), baseOf(l, i), l.lots.map((x) => Number(x.qty)));
    return (
      <span className="fulltag" style={{ whiteSpace: "normal" }}>
        {l.lots
          .map(
            (lot, j) =>
              `${lot.tracking_no || "(otomatis)"}${lot.expiry_date ? ` · exp ${formatDate(lot.expiry_date)}` : ""}${lot.location_id ? ` · ${locationLabel.get(lot.location_id) ?? "lokasi?"}` : ""}: ${qtyText(Number(lot.qty))} ${uom}${uom !== baseUom ? ` (= ${qtyText(base[j])} ${baseUom})` : ""}`
          )
          .join(" · ")}
      </span>
    );
  };

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="box" size={15} />
        </span>
        <div className="ct">
          <h3>{pp.linesTitle}</h3>
          <p>
            {pp.linesHelp}
            {located ? " Tiap lot di satu lokasi gudang." : ""}
          </p>
        </div>
        {editing && addButton}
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
          <h4>Belum ada baris</h4>
          <p>{hasSource ? `Pilih baris ${pp.sourceNoun} yang diterima.` : `Pilih ${pp.sourceNoun} dulu…`}</p>
          {editing && addButton && <div className="cta">{addButton}</div>}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: billing ? 1100 : 950 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>{isReturn ? "Barang" : "Barang / Jasa"}</th>
                <th style={{ width: 210 }}>Qty</th>
                <th style={{ width: 360 }}>Lot</th>
                <th className="num" style={{ width: 140 }}>Nilai</th>
                {billing && <th style={{ width: 150 }}>Ditagih</th>}
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const { p, itemLabel, itemName, uomLabel } = lineInfo(l);
                const baseUom = p?.baseUomLabel ?? uomLabel;
                const err = errors[`lines.${i}.source_doc_line_id`] ?? errors[`lines.${i}.qty`] ?? errors[`lines.${i}.lots`];
                const rule = ruleOf(l, i);
                const stored = note?.lines[i]?.weighing;
                const w = !rule ? null : editing ? (p ? weighed(l, p) : null) : stored ? { result: stored.result, received: note!.lines[i].received, bonus: stored.bonus } : null;
                const stock = isReturn || (p?.isStock ?? note?.lines[i]?.isStock ?? false);
                return (
                  <tr key={l.key} className={err ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      <span className="idc">
                        <span className="lab">{itemLabel}</span>
                        <span className="nm">{itemName}</span>
                      </span>
                      {err && <span className="overtag">{err}</span>}
                    </td>
                    <td>
                      {rule && p ? (
                        // A weighed line is never typed here: its quantity opens the Penimbangan.
                        <>
                          <div className="qcell">
                            <button
                              type="button"
                              className={`inp sm wgh-f${errors[`lines.${i}.qty`] ? " bad" : ""}`}
                              aria-label={`Qty Terima ${p.itemName} — buka Penimbangan`}
                              aria-haspopup="dialog"
                              disabled={!editing && !w}
                              onClick={() => setWeighOf(l.key)}
                            >
                              <Icon name="scale" size={14} />
                              {w ? <span className="mny">{qtyText(w.received)}</span> : <span className="wait">{editing ? "Timbang…" : "Belum ditimbang"}</span>}
                            </button>
                            <span className="qu">{p.uomLabel}</span>
                          </div>
                          {w && (
                            <span className="fulltag" style={{ display: "block", whiteSpace: "normal" }}>
                              SJ {qtyText(Number(l.qty))} {p.uomLabel} · {qtyText(Number(l.scale))} Kg · {WEIGHING_RESULT_TEXT[w.result]}
                              {w.bonus > 0 && ` · Bonus ${qtyText(w.bonus)} ${p.baseUomLabel}`}
                            </span>
                          )}
                        </>
                      ) : editing ? (
                        <div className="qcell">
                          <MoneyInput
                            size="sm"
                            decimals={isReturn ? 4 : qtyDecimals(l.qty)}
                            value={l.qty}
                            ariaLabel={`Qty ${itemLabel ?? ""}`}
                            // One lot follows the line: the common case needs no second visit to the dialog.
                            onChange={(v) => setQty(l, p, v, "")}
                          />
                          <span className="qu">{uomLabel}</span>
                        </div>
                      ) : (
                        <span className="qview">
                          <span className="mny">{qtyText(qtyOf(l, i))}</span>
                          <span className="lab">{uomLabel}</span>
                        </span>
                      )}
                      {pp.unit === "order" && p && p.uomFactor !== 1 && Number(l.qty) > 0 && (!rule || w) && (
                        <span className="fulltag" style={{ display: "block" }}>
                          = {qtyText(baseOf(l, i))} {p.baseUomLabel}
                        </span>
                      )}
                      {editing && hasSource && <span className="fulltag">sisa {qtyText(leftOf(l.source_doc_line_id))}</span>}
                    </td>
                    <td>
                      {!stock ? (
                        <span className="dash">{goods ? "dibebankan" : "jasa — dibebankan"}</span>
                      ) : editing ? (
                        <div className="qcell" style={{ gap: 8 }}>
                          <span className="fulltag" style={{ whiteSpace: "normal" }}>{lotSummary(l, i, uomLabel)}</span>
                          <button className="btn sm" disabled={Boolean(rule) && !w} title={rule && !w ? "Timbang dulu…" : undefined} onClick={() => setLotsOf(l.key)}>
                            <Icon name="pen" size={13} /> Atur Lot
                          </button>
                        </div>
                      ) : (
                        lotsRead(l, i, uomLabel, baseUom)
                      )}
                    </td>
                    <td className="num">
                      <Amount value={valueOf(l, i)} />
                    </td>
                    {billing && (
                      <td>
                        {billing[note!.lines[i]?.id] ? (
                          <Link className="lab" href={`/finance/invoice/purchase/${billing[note!.lines[i].id].id}`}>
                            {billing[note!.lines[i].id].no}
                          </Link>
                        ) : (
                          <span className="dash">Belum ditagih</span>
                        )}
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
      <div className="cardfoot multi">
        <div className="impact">
          <div className="ttl">{pp.valueTitle}</div>
          <div className="ir tot">
            <span>{status === "Posted" ? "Nilai diposting" : "Perkiraan nilai"}</span>
            <b>{money(status === "Posted" ? (note?.value ?? 0) : total)}</b>
          </div>
        </div>
      </div>
    </div>
  );

  const lotDialog = (() => {
    const l = lotsOf ? lines.find((x) => x.key === lotsOf) : undefined;
    if (!l) return null;
    const close = () => setLotsOf(null);
    const r = srLine.get(l.source_doc_line_id);
    if (takesSourceLots(l.source_doc_line_id)) {
      if (!r) return null;
      return (
        <ReturnLotDialog
          itemLabel={r.itemLabel}
          uomLabel={r.uomLabel}
          lineQty={Number(l.qty) || 0}
          trackings={r.trackings}
          locations={located ? warehouse!.locations : null}
          defaultStatusId={available}
          statuses={r.outcome ? statuses : null}
          lots={l.rlots}
          onApply={(rlots) => {
            setLine(l.key, { rlots });
            close();
          }}
          onClose={close}
        />
      );
    }
    const p = poLine.get(l.source_doc_line_id) ?? (r && { ...r, baseUomLabel: r.uomLabel, hasExpiry: Boolean(r.hasExpiry) });
    if (!p) return null;
    const i = lines.indexOf(l);
    return (
      <ReceiptLotDialog
        itemLabel={p.itemLabel}
        uomLabel={p.uomLabel}
        baseUomLabel={p.baseUomLabel}
        lineQty={qtyOf(l, i)}
        lineBaseQty={baseOf(l, i)}
        hasExpiry={p.hasExpiry}
        locations={located ? warehouse!.locations : null}
        lots={l.lots}
        onApply={(lots) => {
          setLine(l.key, { lots });
          close();
        }}
        onClose={close}
      />
    );
  })();

  return (
    <>
      <DocumentHeader
        module="Persediaan"
        trail={[{ label: "Receipt Note", href: "/inventory/receipt-note" }]}
        icon="box"
        number={note?.rnNo}
        placeholder={pp.placeholder}
        status={status}
        statusLabel={{ text: RECEIPT_NOTE_STATUS_TEXT[status], tone: RECEIPT_NOTE_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={note ? `/inventory/receipt-note/${note.id}` : "/inventory/receipt-note"} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <ReceiptNoteActions id={note!.id} subject={note!.rnNo} status={status} can={can} purpose={purpose} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[
              { key: "lines", label: isReturn ? "Barang" : "Barang / Jasa", icon: "box", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard },
            ]}
          />
        </div>
      </div>
      {lotDialog}
      {weighOf &&
        (() => {
          const i = lines.findIndex((x) => x.key === weighOf);
          const l = lines[i];
          const p = l ? poLine.get(l.source_doc_line_id) : undefined;
          const rule = l ? ruleOf(l, i) : null;
          if (!l || !p || !rule) return null;
          return (
            <ReceiptWeighDialog
              line={p}
              rule={rule}
              left={leftOf(p.id)}
              sj={l.qty}
              scale={l.scale}
              editing={editing}
              onApply={(sj, scale) => {
                setQty(l, p, sj, scale);
                setWeighOf(null);
              }}
              onClose={() => setWeighOf(null)}
            />
          );
        })()}
      {picking && (order || sr) && (
        <ReceiptNoteLinePicker
          lines={pickerLines}
          current={lines.map((l) => l.source_doc_line_id)}
          orderNo={order?.orderNo ?? sr!.no}
          sourceNoun={pp.sourceNoun}
          qtyLabel={purpose === RETURN_REDELIVERY ? "Diputuskan" : isReturn ? "Qty Retur" : "Qty PO"}
          onApply={applyPick}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}
