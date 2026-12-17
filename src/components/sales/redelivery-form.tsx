"use client";

import { useState } from "react";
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
import { RedeliveryActions } from "@/components/sales/redelivery-actions";
import { createRedeliveryAction, updateRedeliveryAction } from "@/app/actions/sales-redelivery";
import {
  REDELIVERY_REASON_TEXT,
  REDELIVERY_STATUS_BADGE,
  REDELIVERY_STATUS_TEXT,
  REDELIVERY_TRANSITIONS,
  availableRedeliveryActions,
  type RedeliveryAbilities,
} from "@/lib/erp/sales-redelivery-workflow";
import type { RedeliveryHeaderInput, RedeliveryOptions, RedeliveryView } from "@/lib/erp/sales-redelivery";
import { formatDate, formatQty, todayIso } from "@/lib/format";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";

/**
 * A Pengajuan Pengiriman Kembali in all three modes (P402, SR27, SR28): goods
 * sent again in place of returned ones. A customer, where the goods go and
 * when, the return it answers as text only, and the items in their base unit.
 * No price, no tax, no lot — the Delivery Note picks the lots.
 */

export type RedeliveryMode = "new" | "edit" | "view";

type LineState = { key: string; item_id: number | null; qty: string };

let seq = 0;
const newKey = () => `l${Date.now().toString(36)}${seq++}`;

export function RedeliveryForm({
  mode,
  doc,
  options,
  can,
}: {
  mode: RedeliveryMode;
  doc: RedeliveryView | null;
  options: RedeliveryOptions;
  can: RedeliveryAbilities;
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";

  const [header, setHeader] = useState<RedeliveryHeaderInput>(() =>
    doc ? { ...doc.header } : { customer_id: null, redelivery_date: todayIso(), ship_date: todayIso(), address_id: null, return_ref: "", note: "" }
  );
  const [lines, setLines] = useState<LineState[]>(() => (doc?.lines ?? []).map((l) => ({ key: newKey(), item_id: Number(l.item_id), qty: String(l.qty) })));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const customer = options.customers.find((c) => c.id === header.customer_id);
  const itemById = new Map(options.items.map((i) => [i.id, i]));
  const delivered = new Map((doc?.lines ?? []).map((l) => [Number(l.item_id), l.delivered]));
  const address = customer?.addresses.find((a) => a.id === header.address_id);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const set = <K extends keyof RedeliveryHeaderInput>(k: K, v: RedeliveryHeaderInput[K]) => {
    setHeader((x) => ({ ...x, [k]: v }));
    touch(k);
  };
  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines");
  };

  const next = firstStep(availableRedeliveryActions("Draft", can), REDELIVERY_TRANSITIONS);

  async function onSave(step?: string) {
    setSaving(true);
    const sent = lines;
    const payload = sent.map((l) => ({ item_id: l.item_id, qty: l.qty, note: "" }));
    const result = mode === "edit" ? await updateRedeliveryAction(doc!.id, header, payload) : await createRedeliveryAction(header, payload);
    setSaving(false);
    if (!result.ok) {
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.errors)) {
        const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        if (m) mapped[`lines.${sent[Number(m[1])]?.key}.${m[2]}`] = v;
        else mapped[k] = v;
      }
      setErrors(mapped);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Pengajuan disimpan", `${result.redeliveryNo} · Draft`, "ok");
    router.push(withStep(`/sales/redelivery/${result.id}`, step));
  }

  const status = doc?.status ?? "Draft";
  const backHref = doc ? `/sales/redelivery/${doc.id}` : "/sales/redelivery";
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (t?: string) => <div className={`ro nil${t || editing ? "" : " opt"}`}>{t ?? "tidak diisi"}</div>;
  const lineErr = (key: string, f: string) => errors[`lines.${key}.${f}`];
  const showDelivered = status === "Open" || status === "Closed";
  const taken = new Set(lines.map((l) => l.item_id));

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Customer">
          <FormRow>
            <Field label="Customer" span={5} required={editing} error={errors.customer_id}>
              {editing ? (
                <Combobox
                  value={header.customer_id}
                  options={options.customers.map((c) => ({ id: c.id, label: c.label, name: c.name, active: true }))}
                  placeholder="Pilih Customer…"
                  invalid={Boolean(errors.customer_id)}
                  onChange={(id) => {
                    const c = options.customers.find((x) => x.id === id);
                    setHeader((x) => ({ ...x, customer_id: id, address_id: c?.addresses[0]?.id ?? null }));
                    touch("customer_id", "address_id");
                  }}
                />
              ) : customer ? (
                ro(
                  <>
                    <span className="lab">{customer.label}</span>
                    <span>{customer.name}</span>
                  </>
                )
              ) : (
                nil()
              )}
            </Field>
            <Field label="Referensi Retur" span={4} help={editing ? "Sales Return atau Receipt Note yang diganti, hanya catatan" : undefined}>
              {editing ? (
                <input className="inp idf" value={header.return_ref} placeholder="Mis. SR/2026/12/0003…" autoComplete="off" onChange={(e) => set("return_ref", e.target.value)} />
              ) : header.return_ref ? (
                ro(<span className="mono">{header.return_ref}</span>)
              ) : (
                nil()
              )}
            </Field>
            <Field label="Alamat Kirim" span={12} required={editing} error={errors.address_id}>
              {editing ? (
                <Select
                  value={header.address_id ? String(header.address_id) : ""}
                  options={(customer?.addresses ?? []).map((a) => ({ value: String(a.id), label: a.text }))}
                  placeholder="Pilih Alamat…"
                  waitingFor={customer ? null : "Pilih Customer dulu…"}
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
          </FormRow>
        </FormSection>
        <FormSection title="Pengiriman">
          <FormRow>
            <Field label="Tanggal" span={3} required={editing} error={errors.redelivery_date}>
              {editing ? (
                <DateInput value={header.redelivery_date} invalid={Boolean(errors.redelivery_date)} onChange={(v) => set("redelivery_date", v)} />
              ) : (
                ro(formatDate(header.redelivery_date))
              )}
            </Field>
            <Field label="Tanggal Kirim" span={3} required={editing} error={errors.ship_date}>
              {editing ? (
                <DateInput value={header.ship_date} invalid={Boolean(errors.ship_date)} onChange={(v) => set("ship_date", v)} />
              ) : (
                ro(formatDate(header.ship_date))
              )}
            </Field>
            <Field label="Catatan" span={12}>
              {editing ? (
                <textarea className="ta" rows={2} value={header.note} placeholder="Catatan untuk gudang…" onChange={(e) => set("note", e.target.value)} />
              ) : header.note ? (
                <div className="ro multi">{header.note}</div>
              ) : (
                <div className="ro multi nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        {doc?.statusReason && REDELIVERY_REASON_TEXT[status] && (
          <p className="fnote">
            <b>{REDELIVERY_REASON_TEXT[status]}:</b> {doc.statusReason}
          </p>
        )}
      </FormBody>
    </div>
  );

  const addButton = (cta?: boolean) => (
    <button
      className={`btn sm primary${cta ? " cta" : ""}`}
      onClick={() => {
        setLines((ls) => [...ls, { key: newKey(), item_id: null, qty: "" }]);
        touch("_lines");
      }}
    >
      <Icon name="plus" size={14} /> Tambah Barang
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
          <p>Jumlah per barang dalam satuan dasar. Lot dipilih gudang di Delivery Note.</p>
        </div>
        {editing && lines.length > 0 && addButton()}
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
          <h4>Belum ada barang</h4>
          <p>Barang yang dapat dikirim: Barang aktif yang dapat dijual dan Kelola Stok.</p>
          {editing && addButton(true)}
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 700 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Barang</th>
                <th style={{ width: editing ? 220 : 150 }}>Qty</th>
                {showDelivered && <th style={{ width: 130 }}>Terkirim</th>}
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const item = l.item_id ? itemById.get(l.item_id) : undefined;
                const lineError = lineErr(l.key, "item_id") ?? lineErr(l.key, "qty");
                return (
                  <tr key={l.key} className={lineError ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      {editing ? (
                        <Combobox
                          size="sm"
                          value={l.item_id}
                          options={options.items
                            .filter((o) => o.id === l.item_id || !taken.has(o.id))
                            .map((o) => ({ id: o.id, label: o.label, name: o.name, active: true }))}
                          placeholder="Pilih Barang…"
                          invalid={Boolean(lineErr(l.key, "item_id"))}
                          onChange={(id) => setLine(l.key, { item_id: id })}
                        />
                      ) : (
                        <span className="idc">
                          <span className="lab">{item?.label}</span>
                          <span className="nm">{item?.name}</span>
                        </span>
                      )}
                      {lineError && <span className="overtag">{lineError}</span>}
                    </td>
                    <td>
                      {editing ? (
                        <div className="qcell">
                          <MoneyInput size="sm" decimals={4} value={l.qty} ariaLabel={`Qty ${item?.label ?? ""}`} onChange={(v) => setLine(l.key, { qty: v })} />
                          <span className="qu">{item?.uomLabel}</span>
                        </div>
                      ) : (
                        <span className="qview">
                          <span className="mny">{formatQty(Number(l.qty))}</span>
                          <span className="lab">{item?.uomLabel}</span>
                        </span>
                      )}
                    </td>
                    {showDelivered && (
                      <td>
                        <span className="qview">
                          <span className="mny">{formatQty(delivered.get(Number(l.item_id)) ?? 0)}</span>
                          <span className="lab">{item?.uomLabel}</span>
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
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Penjualan"
        trail={[{ label: "Pengajuan Pengiriman Kembali", href: "/sales/redelivery" }]}
        icon="truck"
        number={doc?.redeliveryNo}
        placeholder="Pengajuan Pengiriman Kembali Baru"
        status={status}
        statusLabel={{ text: REDELIVERY_STATUS_TEXT[status], tone: REDELIVERY_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} onSave={onSave} next={next} />
          </>
        ) : (
          <RedeliveryActions id={doc!.id} subject={doc!.redeliveryNo} status={status} can={can} />
        )}
      </DocumentHeader>

      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs tabs={[{ key: "lines", label: "Barang", icon: "box", count: lines.length, bad: tabHasError(errors, "_lines", "lines.", "line."), content: linesCard }]} />
        </div>
      </div>
    </>
  );
}
