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
import { ReceiptNoteLinePicker } from "@/components/inventory/receipt-note-line-picker";
import { ReceiptLotDialog, type ReceiptLot } from "@/components/inventory/receipt-lot-dialog";
import { createReceiptNoteAction, updateReceiptNoteAction } from "@/app/actions/receipt-note";
import { RECEIPT_NOTE_STATUS_BADGE, RECEIPT_NOTE_STATUS_TEXT, cumulativeShare, lotBaseQtys, receivedBaseQty, type ReceiptNoteAbilities } from "@/lib/erp/receipt-note-workflow";
import { ReceiptWeighDialog } from "@/components/inventory/receipt-weigh-dialog";
import { WEIGHING_RESULT_TEXT, weigh } from "@/lib/erp/receipt-weighting";
import type { ReceiptNoteHeaderInput, ReceiptNoteOptions, ReceiptNoteView, RnSourceLine } from "@/lib/erp/receipt-note";
import { PURCHASE_ORDER_KINDS, purchaseOrderKindOf } from "@/lib/erp/purchase-order-workflow";
import { formatDate, formatMoney, formatQty, todayIso } from "@/lib/format";
import { DocumentHeader } from "@/components/ui/document-header";
import { JournalReference } from "@/components/ui/journal-reference";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { RECEIPT_NOTE_TRANSITIONS, availableReceiptNoteActions } from "@/lib/erp/receipt-note-workflow";

/**
 * A Receipt Note in all three modes (P125): the Purchase Order first — chosen
 * once and locked — then where and when the goods came in, then the lines
 * picked from the order (B18). A line takes its quantity first; a Kelola Stok
 * line is then split into lots, in the PO's unit (P338), in a dialog (B19) — No. Stok, expiry, location
 * and each lot's share — a lot without a number being numbered at posting; any other line
 * is an expense. The value shown is the line's share of the PO line's DPP (B20):
 * provisional on a Draft, as stored once posted.
 */

type LotState = ReceiptLot;
/** `qty` of a weighed line is the supplier's SJ; `scale` what it weighed, empty until it is (P321). */
type LineState = { key: string; source_doc_line_id: number; qty: string; scale: string; note: string; lots: LotState[] };

let seq = 0;
const newKey = () => `k${Date.now().toString(36)}${seq++}`;
const money = (n: number) => formatMoney(n, "IDR");
const qtyText = formatQty;

export function ReceiptNoteForm({
  mode,
  note,
  options,
  can,
  bonus,
  billing = null,
}: {
  mode: "new" | "edit" | "view";
  note: ReceiptNoteView | null;
  options: ReceiptNoteOptions;
  can: ReceiptNoteAbilities;
  /** The Stock Receipt its posting made for what weighed beyond tolerance (P321). */
  bonus?: { id: number; no: string } | null;
  /** For a posted note: the live Invoice Pembelian billing each line, by line id. */
  billing?: Record<number, { id: number; no: string }> | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const [header, setHeader] = useState<ReceiptNoteHeaderInput>(() =>
    note ? { ...note.header } : { source_doc_id: null, rn_date: todayIso(), warehouse_id: null, supplier_dn_no: "", note: "" }
  );
  const [lines, setLines] = useState<LineState[]>(() =>
    (note?.lines ?? []).map((l) => ({
      key: newKey(),
      source_doc_line_id: Number(l.source_doc_line_id),
      qty: String(l.qty),
      scale: l.weighing ? String(l.weighing.scale) : "",
      note: l.note,
      lots: (l.lots ?? []).map((p) => ({ key: newKey(), tracking_no: p.tracking_no, expiry_date: p.expiry_date, location_id: p.location_id ?? null, qty: String(p.qty) })),
    }))
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [lotsOf, setLotsOf] = useState<string | null>(null);
  const [weighOf, setWeighOf] = useState<string | null>(null);

  const status = note?.status ?? "Draft";
  const order = options.orders.find((o) => o.id === header.source_doc_id) ?? null;
  const poLine = useMemo(() => new Map((order?.lines ?? []).map((l) => [l.id, l])), [order]);
  const goods = order ? order.itemType === "Barang" : true;
  // A warehouse that has locations puts each lot row in one of its locations.
  const warehouse = options.warehouses.find((w) => w.id === header.warehouse_id) ?? null;
  const located = goods && Boolean(warehouse?.useLocation);
  const locationLabel = new Map((warehouse?.locations ?? []).map((x) => [x.id, x.label]));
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
    setLines((ls) => ls.map((l) => ({ ...l, lots: l.lots.map((x) => ({ ...x, location_id: null })) })));
  };
  const pickOrder = (id: number | null) => {
    const o = options.orders.find((x) => x.id === id);
    setHeader((h) => ({ ...h, source_doc_id: id, warehouse_id: o?.itemType === "Barang" ? (o.warehouseId ?? null) : null }));
    setLines([]);
    touch("source_doc_id", "warehouse_id", "_lines");
  };
  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines");
  };
  const leftOf = (id: number) => {
    const l = poLine.get(id);
    return l ? Math.max(0, l.qty - l.held) : 0;
  };
  const applyPick = (ids: number[]) => {
    const keep = lines.filter((l) => ids.includes(l.source_doc_line_id));
    const have = new Set(keep.map((l) => l.source_doc_line_id));
    const added = ids
      .filter((id) => !have.has(id))
      .map((id) => {
        const left = String(+leftOf(id).toFixed(6));
        // The lots are split in the dialog once the quantity is known.
        return { key: newKey(), source_doc_line_id: id, qty: left, scale: "", note: "", lots: [] as LotState[] };
      });
    setLines([...keep, ...added]);
    setPicking(false);
    touch("_lines");
  };

  /** The Timbangan a line is weighed by: its own once stored, else the item's. */
  const ruleOf = (l: LineState, i: number) => {
    const p = poLine.get(l.source_doc_line_id);
    if (mode === "view" && note?.lines[i]?.weighing) return note.lines[i].weighing!.rule;
    return p?.isStock && status !== "Posted" ? p.weighting : null;
  };
  const weighed = (l: LineState, p: RnSourceLine) =>
    p.isStock && p.weighting && Number(l.scale) > 0 && Number(l.qty) > 0
      ? weigh({ sj: Number(l.qty), sjBase: receivedBaseQty(Number(l.qty), p), factor: p.uomFactor, scale: Number(l.scale), rule: p.weighting })
      : null;
  /** What a line being edited receives, as the save will store it. */
  const received = (l: LineState, p: RnSourceLine) => {
    const w = weighed(l, p);
    return w ? { qty: w.received, base: w.receivedBase } : { qty: Number(l.qty) || 0, base: receivedBaseQty(Number(l.qty) || 0, p) };
  };
  /** New quantity or weight: one lot follows what is received; a weighing is redone when the SJ changes. */
  const setQty = (l: LineState, p: RnSourceLine | undefined, qty: string, scale: string) => {
    const got = p ? received({ ...l, qty, scale }, p).qty : 0;
    setLine(l.key, { qty, scale, lots: l.lots.length === 1 ? [{ ...l.lots[0], qty: String(got) }] : l.lots });
  };

  /** What a line is in base units: as stored, or as the save will store it (P320). */
  const baseOf = (l: LineState, i: number) => {
    if (mode === "view") return note?.lines[i]?.baseQty ?? 0;
    const p = poLine.get(l.source_doc_line_id);
    return p ? received(l, p).base : 0;
  };

  /** What a line receives in the PO's unit: as stored, or as the save will store it. */
  const qtyOf = (l: LineState, i: number) => {
    if (mode === "view") return note?.lines[i]?.received ?? 0;
    const p = poLine.get(l.source_doc_line_id);
    return p ? received(l, p).qty : 0;
  };

  /** A line's lots in one phrase: how many, and how much of the line they hold. */
  const lotSummary = (l: LineState, i: number, uom: string) => {
    if (!l.lots.length) return "Belum diisi";
    const held = +l.lots.reduce((s, x) => s + (Number(x.qty) || 0), 0).toFixed(6);
    const names = l.lots.map((x) => x.tracking_no.trim() || "otomatis").join(", ");
    return `${l.lots.length} lot · ${qtyText(held)} / ${qtyText(qtyOf(l, i))} ${uom} · ${names}`;
  };

  const valueOf = (l: LineState, i: number) => {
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
      lots: l.lots.map((p) => ({ tracking_no: p.tracking_no, expiry_date: p.expiry_date, location_id: p.location_id, qty: p.qty })),
    }));
    const result = mode === "edit" ? await updateReceiptNoteAction(note!.id, header, payload) : await createReceiptNoteAction(header, payload);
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
  const orderOptions = options.orders.map((o) => ({ id: o.id, label: o.orderNo, name: `${o.supplierLabel} · ${o.supplierName}`, active: true }));

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Sumber">
          <FormRow>
            <Field label="Purchase Order" span={4} required={mode === "new"} help={mode === "new" ? "Purchase Order yang Open" : undefined} error={errors.source_doc_id}>
              {mode === "new" ? (
                <Combobox
                  value={header.source_doc_id}
                  options={orderOptions}
                  placeholder="Pilih Purchase Order…"
                  emptyText="Belum ada Purchase Order Open yang masih bisa diterima"
                  invalid={Boolean(errors.source_doc_id)}
                  onChange={pickOrder}
                />
              ) : (
                ro(
                  <Link className="drl" href={`${PURCHASE_ORDER_KINDS[purchaseOrderKindOf(order?.itemType ?? "Barang")].path}/${header.source_doc_id}`}>
                    <span className="mono">{order?.orderNo}</span>
                  </Link>
                )
              )}
            </Field>
            <Field label="Supplier" span={5}>
              {order ? ro(<><span className="lab">{order.supplierLabel}</span><span>{order.supplierName}</span></>) : nil("menunggu Purchase Order")}
            </Field>
            <Field label="Jenis" span={3}>
              {order ? ro(<span className="bdg t-slate">{order.itemType}</span>) : nil("—")}
            </Field>
          </FormRow>
        </FormSection>
        <FormSection title="Penerimaan">
          <FormRow>
            <Field label="Tanggal Terima" span={3} required={editing} error={errors.rn_date}>
              {editing ? <DateInput value={header.rn_date} invalid={Boolean(errors.rn_date)} onChange={(v) => set("rn_date", v)} /> : ro(formatDate(header.rn_date))}
            </Field>
            {goods && (
              <Field label="Gudang" span={3} required={editing} error={errors.warehouse_id}>
                {editing ? (
                  <Combobox value={header.warehouse_id} options={options.warehouses} placeholder="Pilih Gudang…" invalid={Boolean(errors.warehouse_id)} onChange={pickWarehouse} />
                ) : (
                  ro(<span className="lab">{options.warehouses.find((w) => w.id === header.warehouse_id)?.label ?? "—"}</span>)
                )}
              </Field>
            )}
            <Field label="No. Surat Jalan Supplier" span={3} help={editing ? "jika ada" : undefined}>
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
                <textarea className="ta" rows={2} value={header.note} placeholder="Keterangan tambahan (opsional)…" onChange={(e) => set("note", e.target.value)} />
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
            "Posting membawa barang masuk stok per lot senilai DPP Purchase Order dan mencatat Barang Diterima Belum Ditagih."
          )}
        </p>
      </FormBody>
    </div>
  );

  const addButton = order && (
    <button className="btn sm" onClick={() => setPicking(true)}>
      <Icon name="plus" size={14} /> Pilih dari PO
    </button>
  );

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="box" size={15} />
        </span>
        <div className="ct">
          <h3>Diterima</h3>
          <p>
            Barang Kelola Stok masuk per lot (Lot kosong diberi nomor saat posting){located ? ", tiap lot di satu lokasi gudang" : ""}; barang lain dan jasa
            dibebankan.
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
          <p>{order ? "Pilih baris Purchase Order yang diterima." : "Pilih Purchase Order dulu…"}</p>
          {editing && addButton && <div className="cta">{addButton}</div>}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: billing ? 1100 : 950 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang / Jasa</th>
                <th style={{ width: 210 }}>Qty</th>
                <th style={{ width: 360 }}>Lot</th>
                <th className="num" style={{ width: 140 }}>Nilai</th>
                {billing && <th style={{ width: 150 }}>Ditagih</th>}
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const p = poLine.get(l.source_doc_line_id);
                const err = errors[`lines.${i}.source_doc_line_id`] ?? errors[`lines.${i}.qty`] ?? errors[`lines.${i}.lots`];
                const rule = ruleOf(l, i);
                const stored = note?.lines[i]?.weighing;
                const w = !rule ? null : editing ? (p ? weighed(l, p) : null) : stored ? { result: stored.result, received: note!.lines[i].received, bonus: stored.bonus } : null;
                const stock = p?.isStock ?? note?.lines[i]?.isStock ?? false;
                return (
                  <tr key={l.key} className={err ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      <span className="idc">
                        <span className="lab">{p?.itemLabel}</span>
                        <span className="nm">{p?.itemName}</span>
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
                            decimals={qtyDecimals(l.qty)}
                            value={l.qty}
                            ariaLabel="Qty"
                            // One lot follows the line: the common case needs no second visit to the dialog.
                            onChange={(v) => setQty(l, p, v, "")}
                          />
                          <span className="qu">{p?.uomLabel}</span>
                        </div>
                      ) : (
                        <span className="qview">
                          <span className="mny">{qtyText(note?.lines[i]?.received ?? Number(l.qty))}</span>
                          <span className="lab">{p?.uomLabel}</span>
                        </span>
                      )}
                      {p && p.uomFactor !== 1 && Number(l.qty) > 0 && (!rule || w) && (
                        <span className="fulltag" style={{ display: "block" }}>
                          = {qtyText(baseOf(l, i))} {p.baseUomLabel}
                        </span>
                      )}
                      {editing && p && <span className="fulltag">sisa {qtyText(leftOf(p.id))}</span>}
                    </td>
                    <td>
                      {!stock ? (
                        <span className="dash">{goods ? "dibebankan" : "jasa — dibebankan"}</span>
                      ) : editing ? (
                        <div className="qcell" style={{ gap: 8 }}>
                          <span className="fulltag" style={{ whiteSpace: "normal" }}>{lotSummary(l, i, p?.uomLabel ?? "")}</span>
                          <button className="btn sm" disabled={Boolean(rule) && !w} title={rule && !w ? "Timbang dulu…" : undefined} onClick={() => setLotsOf(l.key)}>
                            <Icon name="pen" size={13} /> Atur Lot
                          </button>
                        </div>
                      ) : (
                        <span className="fulltag" style={{ whiteSpace: "normal" }}>
                          {(() => {
                            const base = lotBaseQtys(qtyOf(l, i), baseOf(l, i), l.lots.map((x) => Number(x.qty)));
                            return l.lots
                              .map(
                                (lot, j) =>
                                  `${lot.tracking_no || "(otomatis)"}${lot.expiry_date ? ` · exp ${formatDate(lot.expiry_date)}` : ""}${lot.location_id ? ` · ${locationLabel.get(lot.location_id) ?? "lokasi?"}` : ""}: ${qtyText(Number(lot.qty))} ${p?.uomLabel ?? ""}${p && p.uomLabel !== p.baseUomLabel ? ` (= ${qtyText(base[j])} ${p.baseUomLabel})` : ""}`
                              )
                              .join(" · ");
                          })()}
                        </span>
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
                        <button className="iact del" title="Hapus baris" onClick={() => { setLines((ls) => ls.filter((x) => x.key !== l.key)); touch("_lines"); }}>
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
          <div className="ttl">Nilai Penerimaan · DPP Purchase Order</div>
          <div className="ir tot">
            <span>{status === "Posted" ? "Nilai diposting" : "Perkiraan nilai"}</span>
            <b>{money(status === "Posted" ? (note?.value ?? 0) : total)}</b>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Persediaan"
        trail={[{ label: "Receipt Note", href: "/inventory/receipt-note" }]}
        icon="box"
        number={note?.rnNo}
        placeholder="Receipt Note Baru"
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
          <ReceiptNoteActions id={note!.id} subject={note!.rnNo} status={status} can={can} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[
              { key: "lines", label: "Barang / Jasa", icon: "box", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard },
            ]}
          />
        </div>
      </div>
      {lotsOf &&
        (() => {
          const l = lines.find((x) => x.key === lotsOf);
          const p = l ? poLine.get(l.source_doc_line_id) : undefined;
          if (!l || !p) return null;
          return (
            <ReceiptLotDialog
              itemLabel={p.itemLabel}
              uomLabel={p.uomLabel}
              baseUomLabel={p.baseUomLabel}
              lineQty={qtyOf(l, lines.indexOf(l))}
              lineBaseQty={baseOf(l, lines.indexOf(l))}
              hasExpiry={p.hasExpiry}
              locations={located ? warehouse!.locations : null}
              lots={l.lots}
              onApply={(lots) => {
                setLine(l.key, { lots });
                setLotsOf(null);
              }}
              onClose={() => setLotsOf(null)}
            />
          );
        })()}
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
      {picking && order && (
        <ReceiptNoteLinePicker lines={order.lines} current={lines.map((l) => l.source_doc_line_id)} orderNo={order.orderNo} onApply={applyPick} onClose={() => setPicking(false)} />
      )}
    </>
  );
}
