"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/components/ui/toast";
import { DocumentHeader } from "@/components/ui/document-header";
import { FormTabs, tabHasError, type FormTab } from "@/components/ui/form-tabs";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { PermitTypePicker } from "@/components/sales/permit-type-picker";
import { EstimatePicker } from "@/components/sales/permit-estimate-picker";
import { PermitRealizationActions } from "@/components/sales/permit-realization-actions";
import { createPermitRealizationAction, updatePermitRealizationAction } from "@/app/actions/permit-realization";
import { computePermitTotals, ppnChain } from "@/lib/erp/sales-tax";
import type { PermitTypeOption } from "@/lib/erp/permit-request";
import type { PermitRealizationSourceOption, PermitRealizationView } from "@/lib/erp/permit-realization";
import {
  PERMIT_REALIZATION_STATUS_BADGE,
  PERMIT_REALIZATION_STATUS_TEXT,
  PERMIT_REALIZATION_TRANSITIONS,
  availablePermitRealizationActions,
  type PermitRealizationAbilities,
} from "@/lib/erp/permit-realization-workflow";
import { formatDate, formatMoney, formatPct, todayIso } from "@/lib/format";

/**
 * The Realisasi Perizinan, in three modes: `new`, `edit` (Draft) and `view`
 * (P397 RZ6–RZ10). Its Pengajuan is chosen once; the page reloads on `?pz=`.
 * Lines are picked from the Pengajuan's estimate (*Pilih dari Pengajuan*) or
 * added as *Tambahan* at estimate 0; the figures are `computePermitTotals` in
 * the Pengajuan's price mode, the function the save stores from.
 */

export type PermitRealizationFormMode = "new" | "edit" | "view";

type LineState = {
  key: string;
  request_line_id: number | null;
  permit_type_id: number;
  label: string;
  name: string;
  description: string;
  estimate: number;
  realized: string;
};

let seq = 0;
const newKey = () => `r${Date.now().toString(36)}${seq++}`;
const money = (n: number) => formatMoney(n, "IDR");
const signed = (n: number) => (n > 0 ? `+${money(n)}` : n < 0 ? `−${money(-n)}` : money(0));

export function PermitRealizationForm({
  mode,
  realization,
  sources,
  permitTypes,
  can,
  selectedId = null,
  extraTabs,
}: {
  mode: PermitRealizationFormMode;
  /** The Pengajuan chosen on a new Realisasi (`?pz=`). */
  selectedId?: number | null;
  realization: PermitRealizationView | null;
  /** Open Pengajuan to choose from (new), or the document's own. */
  sources: PermitRealizationSourceOption[];
  permitTypes: PermitTypeOption[];
  can: PermitRealizationAbilities;
  extraTabs?: FormTab[];
}) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const requestId = realization?.input.permit_request_id ?? selectedId;
  const source = sources.find((s) => s.id === requestId) ?? null;

  const [date, setDate] = useState(realization?.input.realization_date ?? todayIso());
  const [note, setNote] = useState(realization?.input.note ?? "");
  const [lines, setLines] = useState<LineState[]>(() =>
    (realization?.lines ?? []).map((l) => ({
      key: newKey(),
      request_line_id: l.requestLineId,
      permit_type_id: l.permitTypeId,
      label: l.permitLabel,
      name: l.permitName,
      description: l.description,
      estimate: l.estimatePrice,
      realized: String(l.realizedPrice),
    }))
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<"estimate" | "extra" | null>(null);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines");
  };

  const rates = source?.rates ?? null;
  const taxable = source?.isTaxable ?? true;
  const priceMode = source?.priceMode ?? "Exclude";
  const totals = useMemo(
    () =>
      computePermitTotals({
        prices: lines.map((l) => Number(l.realized) || 0),
        mode: priceMode,
        taxable,
        rates,
        withholdingRate: source?.withholdingRate ?? null,
      }),
    [lines, priceMode, taxable, rates, source?.withholdingRate]
  );

  /** A Tambahan's standard price in the Pengajuan's price mode: Include adds its PPN by the chain. */
  const standardPrice = (t: PermitTypeOption): number | null => {
    if (t.standardEstimate == null) return null;
    if (!taxable || priceMode === "Exclude" || !rates) return t.standardEstimate;
    return t.standardEstimate + ppnChain(t.standardEstimate, rates).ppn;
  };

  const onLines = new Set(lines.map((l) => l.request_line_id).filter(Boolean));
  const onTypes = new Set(lines.map((l) => l.permit_type_id));
  // A Jenis already on the Pengajuan, on another live Realisasi, or on this one cannot be a Tambahan (QRZ3).
  const typesTaken = source ? [...new Set([...source.lines.map((l) => l.permitTypeId), ...source.takenTypes, ...onTypes])] : [];

  const addEstimateLines = (ids: number[]) => {
    if (!source) return;
    setLines((ls) => [
      ...ls,
      ...source.lines
        .filter((l) => ids.includes(l.id))
        .map((l) => ({
          key: newKey(),
          request_line_id: l.id,
          permit_type_id: l.permitTypeId,
          label: l.permitLabel,
          name: l.permitName,
          description: l.description,
          estimate: l.estimatePrice,
          realized: String(l.estimatePrice),
        })),
    ]);
    setPicker(null);
    touch("_lines");
  };
  const addExtraLines = (ids: number[]) => {
    setLines((ls) => [
      ...ls,
      ...ids.map((id) => {
        const t = permitTypes.find((x) => x.id === id)!;
        const price = standardPrice(t);
        return {
          key: newKey(),
          request_line_id: null,
          permit_type_id: id,
          label: t.label,
          name: t.name,
          description: t.description || t.name,
          estimate: 0,
          realized: price != null ? String(price) : "",
        };
      }),
    ]);
    setPicker(null);
    touch("_lines");
  };

  const next = firstStep(availablePermitRealizationActions("Draft", can), PERMIT_REALIZATION_TRANSITIONS);

  async function onSave(step?: string) {
    setSaving(true);
    const input = {
      permit_request_id: requestId,
      realization_date: date,
      note,
      lines: lines.map((l) => ({
        request_line_id: l.request_line_id,
        permit_type_id: l.permit_type_id,
        description: l.description,
        realized_price: l.realized === "" ? null : Number(l.realized),
      })),
    };
    const result = realization ? await updatePermitRealizationAction(realization.id, input) : await createPermitRealizationAction(input);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Realisasi Perizinan disimpan", result.realizationNo, "ok");
    router.push(withStep(`/sales/permit-realization/${result.id}`, step));
  }

  const status = realization?.status ?? "Draft";
  const backHref = realization ? `/sales/permit-realization/${realization.id}` : "/sales/permit-realization";
  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const nil = (text: string) => <div className="ro nil">{text}</div>;

  // ======================================================= header card
  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Pengajuan">
          <FormRow>
            <Field label="Pengajuan Perizinan" span={4} required={mode === "new"} error={errors.permit_request_id}>
              {mode === "new" && !dirty ? (
                <Combobox
                  value={requestId}
                  options={sources.map((s) => ({ id: s.id, label: s.requestNo, name: `${s.customerLabel} · ${s.productName}`, active: true }))}
                  placeholder="Pilih Pengajuan…"
                  emptyText="Belum ada Pengajuan Perizinan berstatus Open"
                  invalid={Boolean(errors.permit_request_id)}
                  onChange={(id) => router.replace(id ? `/sales/permit-realization/new?pz=${id}` : "/sales/permit-realization/new")}
                />
              ) : source ? (
                ro(
                  <Link className="drl" href={`/sales/permit/${source.id}`}>
                    <span className="mono">{source.requestNo}</span>
                  </Link>
                )
              ) : (
                nil("Pilih Pengajuan dulu…")
              )}
            </Field>
            <Field label="Customer" span={4}>
              {source ? (
                ro(
                  <>
                    <span className="lab">{source.customerLabel}</span>
                    <span>{source.customerName}</span>
                  </>
                )
              ) : (
                nil("menunggu Pengajuan")
              )}
            </Field>
            <Field label="Produk yang Didaftarkan" span={4}>
              {source ? ro(source.productName) : nil("menunggu Pengajuan")}
            </Field>
            <Field label="Harga & Pajak" span={12}>
              {source ? (
                ro(
                  <>
                    <span className="bdg t-slate">{taxable ? "Kena PPN" : "Tidak Kena PPN"}</span>{" "}
                    {taxable && <span className="bdg t-slate">{priceMode === "Include" ? "Include PPN" : "Exclude PPN"}</span>}
                  </>
                )
              ) : (
                nil("menunggu Pengajuan")
              )}
            </Field>
          </FormRow>
        </FormSection>
        <FormSection title="Realisasi">
          <FormRow>
            <Field label="Tanggal Realisasi" span={4} required={editing} error={errors.realization_date}>
              {editing ? (
                <DateInput
                  value={date}
                  invalid={Boolean(errors.realization_date)}
                  onChange={(v) => {
                    setDate(v);
                    touch("realization_date");
                  }}
                />
              ) : (
                ro(formatDate(date))
              )}
            </Field>
            <Field label="Catatan" span={8}>
              {editing ? (
                <input
                  className="inp"
                  value={note}
                  placeholder="mis. siapa yang dibayar"
                  onChange={(e) => {
                    setNote(e.target.value);
                    setDirty(true);
                  }}
                />
              ) : note ? (
                ro(note)
              ) : (
                <div className="ro nil opt">tidak diisi</div>
              )}
            </Field>
          </FormRow>
        </FormSection>
        {realization?.statusReason && status === "Cancelled" && (
          <p className="fnote">
            <b>Dibatalkan:</b> {realization.statusReason}
          </p>
        )}
      </FormBody>
    </div>
  );

  // ======================================================== lines card
  const lineErr = (i: number, f: string) => errors[`lines.${i}.${f}`];
  const free = source ? source.lines.filter((l) => !source.takenLines[l.id] && !onLines.has(l.id)) : [];
  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="check" size={15} />
        </span>
        <div className="ct">
          <h3>Perizinan Direalisasi</h3>
          <p>Harga dalam {taxable ? (priceMode === "Include" ? "Include PPN" : "Exclude PPN") : "rupiah, tanpa PPN"}.</p>
        </div>
        {editing && (
          <>
            <button className="btn sm" disabled={!source} onClick={() => setPicker("extra")}>
              <Icon name="plus" size={14} /> Tambahan
            </button>
            <button className="btn sm" disabled={!source || !free.length} onClick={() => setPicker("estimate")}>
              <Icon name="plus" size={14} /> Pilih dari Pengajuan
            </button>
          </>
        )}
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
            <Icon name="check" size={18} />
          </div>
          <h4>{source ? "Belum ada perizinan" : "Pilih Pengajuan terlebih dahulu"}</h4>
          <p>{source ? "Pilih perizinan yang sudah dikerjakan dari Pengajuan, atau tambahkan uji baru sebagai Tambahan." : "Realisasi dibuat dari satu Pengajuan Perizinan berstatus Open."}</p>
        </div>
      ) : (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 860 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th style={{ width: 230 }}>Perizinan</th>
                <th>Uraian</th>
                <th className="num" style={{ width: 140 }}>
                  Estimasi
                </th>
                <th className="num" style={{ width: 150 }}>
                  Realisasi
                </th>
                <th className="num" style={{ width: 124 }}>
                  Selisih
                </th>
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const err = lineErr(i, "permit_type_id") ?? lineErr(i, "realized_price");
                return (
                  <tr key={l.key} className={err ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      <span className="idc">
                        <span className="lab">{l.label}</span>
                        <span className="nm">
                          {l.name}
                          {!l.request_line_id && (
                            <span className="bdg t-warn" style={{ marginLeft: 6 }}>
                              Tambahan
                            </span>
                          )}
                        </span>
                      </span>
                      {err && <span className="overtag">{err}</span>}
                    </td>
                    <td>
                      {editing ? (
                        <input className="inp sm" value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} />
                      ) : (
                        <span>{l.description}</span>
                      )}
                    </td>
                    <td className="num">
                      <span className="mny">{money(l.estimate)}</span>
                    </td>
                    <td className="num">
                      {editing ? (
                        <MoneyInput size="sm" value={l.realized} ariaLabel="Harga realisasi" onChange={(v) => setLine(l.key, { realized: v })} />
                      ) : (
                        <span className="mny">{money(Number(l.realized) || 0)}</span>
                      )}
                    </td>
                    <td className="num">
                      <span className="mny">{signed((Number(l.realized) || 0) - l.estimate)}</span>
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
        <div className="impact">
          <div className="ttl">Realisasi · {taxable ? (priceMode === "Include" ? "Include PPN" : "Exclude PPN") : "Tidak Kena PPN"}</div>
          <div className="ir">
            <span>Harga perizinan</span>
            <b>{money(totals.amount)}</b>
          </div>
          <div className="ir">
            <span>DPP — biaya yang dibayar</span>
            <b>{money(totals.dpp)}</b>
          </div>
          {taxable ? (
            <>
              <div className="ir">
                <span>DPP Nilai Lain ({rates ? `${rates.otherNum}/${rates.otherDen}` : "—"})</span>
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
          <div className="ir tot">
            <span>Total Realisasi</span>
            <b>{money(totals.total)}</b>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Penjualan"
        trail={[{ label: "Realisasi Perizinan", href: "/sales/permit-realization" }]}
        icon="check"
        number={realization?.realizationNo}
        placeholder="Realisasi Perizinan Baru"
        status={status}
        statusLabel={{ text: PERMIT_REALIZATION_STATUS_TEXT[status], tone: PERMIT_REALIZATION_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={backHref} dirty={dirty} disabled={saving} />
            <SaveButtons saving={saving} disabled={saving || !source} onSave={onSave} next={next} />
          </>
        ) : (
          <PermitRealizationActions id={realization!.id} subject={realization!.realizationNo} status={status} can={can} />
        )}
      </DocumentHeader>

      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[
              { key: "lines", label: "Perizinan", icon: "check", count: lines.length, bad: tabHasError(errors, "_lines", "lines."), content: linesCard },
              ...(extraTabs ?? []),
            ]}
          />
        </div>
      </div>

      {picker === "extra" && (
        <PermitTypePicker types={permitTypes} taken={typesTaken} realization priceOf={standardPrice} onApply={addExtraLines} onClose={() => setPicker(null)} />
      )}
      {picker === "estimate" && source && (
        <EstimatePicker source={source} onLines={onLines} onApply={addEstimateLines} onClose={() => setPicker(null)} />
      )}
    </>
  );
}
