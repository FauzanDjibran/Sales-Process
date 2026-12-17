"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { JournalReference } from "@/components/ui/journal-reference";
import { DELIVERY_NOTE_PURPOSES, type DeliveryNotePurpose } from "@/lib/erp/delivery-note-purposes";
import type { DeliveryNoteHeaderInput } from "@/lib/erp/delivery-note";
import { formatDate } from "@/lib/format";

/**
 * The header card every Delivery Note purpose shares (P106, P373 mirrored): the
 * same words — Tujuan, the source, No. Referensi, Partner — and the same
 * places; only what the purpose's source is, and so what fills them, differs.
 */
export type DnSourceView = {
  id: number;
  no: string;
  href: string;
  /** The agreement behind it: a PO Customer or a Purchase Order. */
  referenceNo: string;
  /** Empty when the reference is only text (a redelivery's return, P402). */
  referenceHref: string;
  partnerLabel: string;
  partnerName: string;
  warehouseLabel: string;
  warehouseName?: string;
  addressText: string;
};

export function DeliveryNoteHeaderCard({
  mode,
  purpose,
  header,
  set,
  errors,
  source,
  sourceOptions,
  onPickSource,
  note,
  fnote,
  warehousePicker,
}: {
  mode: "new" | "edit" | "view";
  purpose: DeliveryNotePurpose;
  header: DeliveryNoteHeaderInput;
  set: <K extends keyof DeliveryNoteHeaderInput>(k: K, v: DeliveryNoteHeaderInput[K]) => void;
  errors: Record<string, string>;
  source: DnSourceView | undefined;
  /** What the new document may start from. */
  sourceOptions: { id: number; label: string; name: string }[];
  onPickSource: (id: number | null) => void;
  note: { journalId: number | null; journalNo: string | null } | null;
  fnote: React.ReactNode;
  /** A purpose whose source names no warehouse picks it here (`return_redelivery`). */
  warehousePicker?: React.ReactNode;
}) {
  const router = useRouter();
  const editing = mode !== "view";
  const wait = `menunggu ${purpose.sourceNoun}`;
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (text?: string) => <div className={`ro nil${text || editing ? "" : " opt"}`}>{text ?? "tidak diisi"}</div>;
  return (
    <div className="card">
      <FormBody>
        <FormSection title="Sumber">
          <FormRow>
            <Field label="Tujuan" span={4} required={mode === "new"} locked={mode === "edit"} help={mode === "new" ? "menentukan sumber dan jurnalnya" : undefined}>
              {mode === "new" ? (
                <Combobox
                  value={DELIVERY_NOTE_PURPOSES.findIndex((p) => p.key === purpose.key) + 1}
                  options={DELIVERY_NOTE_PURPOSES.map((p, i) => ({ id: i + 1, label: p.name, name: "", active: true }))}
                  placeholder="Pilih Tujuan…"
                  onChange={(id) => {
                    const p = id ? DELIVERY_NOTE_PURPOSES[id - 1] : null;
                    if (p && p.key !== purpose.key) router.push(`/inventory/delivery-note/new?purpose=${p.key}`);
                  }}
                />
              ) : (
                ro(purpose.name)
              )}
            </Field>
            <Field label={purpose.sourceNoun} span={4} required={mode === "new"} locked={mode === "edit"} help={mode === "new" ? "yang sudah disetujui atau diterbitkan" : undefined} error={errors.source_doc_id}>
              {mode === "new" ? (
                <Combobox
                  value={header.source_doc_id}
                  options={sourceOptions.map((o) => ({ id: o.id, label: o.label, name: o.name, active: true }))}
                  placeholder={`Pilih ${purpose.sourceNoun}…`}
                  emptyText={`Belum ada ${purpose.sourceNoun} yang siap dikirim.`}
                  invalid={Boolean(errors.source_doc_id)}
                  onChange={onPickSource}
                />
              ) : source ? (
                ro(<Link className="drl" href={source.href}><span className="mono">{source.no}</span></Link>)
              ) : (
                nil()
              )}
            </Field>
            <Field label="No. Referensi" span={4}>
              {source ? (source.referenceHref ? ro(<Link className="drl" href={source.referenceHref}><span className="mono">{source.referenceNo}</span></Link>) : source.referenceNo ? ro(<span className="mono">{source.referenceNo}</span>) : nil()) : nil(wait)}
            </Field>
            <Field label="Partner" span={12}>
              {source ? ro(<><span className="lab">{source.partnerLabel}</span><span>{source.partnerName}</span></>) : nil(wait)}
            </Field>
          </FormRow>
        </FormSection>
        <FormSection title="Pengiriman">
          <FormRow>
            <Field label="Tanggal Kirim" span={3} required={editing} help={editing ? "hari barang keluar" : undefined} error={errors.dn_date}>
              {editing ? <DateInput value={header.dn_date} invalid={Boolean(errors.dn_date)} onChange={(v) => set("dn_date", v)} /> : ro(formatDate(header.dn_date))}
            </Field>
            <Field label="Gudang" span={3} required={Boolean(warehousePicker) && editing} help={editing && !warehousePicker ? `dari ${purpose.sourceNoun}` : undefined} error={errors.warehouse_id}>
              {warehousePicker && editing ? warehousePicker : source?.warehouseLabel ? ro(<><span className="lab">{source.warehouseLabel}</span>{source.warehouseName && <span>{source.warehouseName}</span>}</>) : nil(wait)}
            </Field>
            <Field label="No. Kendaraan" span={3}>
              {editing ? <input className="inp" value={header.vehicle_no} placeholder="B 1234 XYZ" onChange={(e) => set("vehicle_no", e.target.value)} /> : header.vehicle_no ? ro(<span className="mono">{header.vehicle_no}</span>) : nil()}
            </Field>
            <Field label="Pengemudi" span={3}>
              {editing ? <input className="inp" value={header.driver_name} placeholder="Nama pengemudi" onChange={(e) => set("driver_name", e.target.value)} /> : header.driver_name ? ro(header.driver_name) : nil()}
            </Field>
            <Field label="Alamat Kirim" span={12} help={editing ? `dari ${purpose.sourceNoun}` : undefined}>
              {source?.addressText ? <div className="ro multi">{source.addressText}</div> : nil(wait)}
            </Field>
            <Field label="Catatan" span={12}>
              {editing ? <textarea className="ta" rows={2} value={header.note} placeholder="Catatan pada surat jalan…" onChange={(e) => set("note", e.target.value)} /> : header.note ? <div className="ro multi">{header.note}</div> : <div className="ro multi nil opt">tidak diisi</div>}
            </Field>
          </FormRow>
        </FormSection>
        <JournalReference id={note?.journalId} no={note?.journalNo} />
        {fnote}
      </FormBody>
    </div>
  );
}
