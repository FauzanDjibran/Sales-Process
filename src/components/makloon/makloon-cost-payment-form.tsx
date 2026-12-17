"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { DocumentHeader } from "@/components/ui/document-header";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { JournalReference } from "@/components/ui/journal-reference";
import { MoneyInput } from "@/components/ui/money-input";
import { SaveButtons, firstStep, withStep } from "@/components/ui/save-buttons";
import { useToast } from "@/components/ui/toast";
import { MakloonDocActions } from "@/components/makloon/makloon-doc-actions";
import { saveMakloonCostPaymentAction } from "@/app/actions/makloon-documents";
import type { MakloonCostPaymentHeaderInput, MakloonCostPaymentOptions, MakloonCostPaymentView } from "@/lib/erp/makloon-cost-payment";
import { MAKLOON_DOC, MAKLOON_DOC_STATUS_BADGE, MAKLOON_DOC_STATUS_TEXT, availableMakloonDocActions, type MakloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";
import { formatDate, formatMoney, todayIso } from "@/lib/format";

/**
 * Pengeluaran Biaya in its three modes (Makloon-Plan.md step 4): production
 * costs paid straight from a rupiah Kas & Bank, with no Partner (M14). The
 * total box states costs, bank charge and what leaves the bank; while Draft
 * the *Dampak Transaksi* card shows the Kas & Bank before and after (P243).
 */

type Line = { key: string; cost_type_id: number | null; description: string; amount: string };

let seq = 0;
const newKey = () => `c${Date.now().toString(36)}${seq++}`;
const rupiah = (v: string) => Math.round(Number(String(v).replace(",", ".")) || 0);
const money = (v: number) => formatMoney(v, "IDR");
const BASE = MAKLOON_DOC["cost-payment"].base;

export function MakloonCostPaymentForm({ mode, doc, options, can }: { mode: "new" | "edit" | "view"; doc: MakloonCostPaymentView | null; options: MakloonCostPaymentOptions; can: MakloonDocAbilities }) {
  const router = useRouter();
  const toast = useToast();
  const editing = mode !== "view";
  const blank = (): Line => ({ key: newKey(), cost_type_id: null, description: "", amount: "" });
  const [header, setHeader] = useState<MakloonCostPaymentHeaderInput>(
    () => doc?.header ?? { payment_date: todayIso(), cash_bank_id: options.cashBanks.filter((c) => c.active).length === 1 ? options.cashBanks.find((c) => c.active)!.id : null, payee_name: "", reference_no: "", note: "", fee_amount: "" }
  );
  const [lines, setLines] = useState<Line[]>(() =>
    doc ? doc.lines.map((l) => ({ key: newKey(), cost_type_id: l.cost_type_id, description: l.description, amount: String(l.amount) })) : [blank()]
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = doc?.status ?? "Draft";
  const typeById = new Map(options.costTypes.map((t) => [t.id, t]));
  const cashBank = options.cashBanks.find((c) => c.id === header.cash_bank_id);

  const touch = (...names: string[]) => {
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const n of names) delete next[n];
      return next;
    });
  };
  const setHead = <K extends keyof MakloonCostPaymentHeaderInput>(k: K, v: MakloonCostPaymentHeaderInput[K]) => {
    setHeader((h) => ({ ...h, [k]: v }));
    touch(k);
  };
  const setLine = (key: string, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touch("_lines", ...Object.keys(patch).map((f) => `lines.${key}.${f}`));
  };

  const next = firstStep(availableMakloonDocActions("cost-payment", "Draft", can), MAKLOON_DOC["cost-payment"].transitions);

  async function onSave(step?: string) {
    setBusy(true);
    const payload = lines.map(({ cost_type_id, description, amount }) => ({ cost_type_id, description, amount }));
    const result = await saveMakloonCostPaymentAction(mode === "edit" ? doc!.id : null, header, payload);
    setBusy(false);
    if (!result.ok) {
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.errors)) {
        const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
        mapped[m ? `lines.${lines[Number(m[1])]?.key}.${m[2]}` : k] = v;
      }
      setErrors(mapped);
      toast(result.errors._form ? "Tidak diizinkan" : "Belum bisa disimpan", result.errors._form ?? result.errors._lines ?? "Periksa kembali isian.", "err");
      return;
    }
    setDirty(false);
    toast("Pengeluaran Biaya disimpan", `${result.no} · Draft`, "ok");
    router.push(withStep(`${BASE}/${result.id}`, step));
  }

  const ro = (node: React.ReactNode) => <div className="ro">{node}</div>;
  const optional = (v: string, mono?: boolean) => (v ? ro(mono ? <span className="mono">{v}</span> : v) : <div className="ro nil opt">tidak diisi</div>);
  const costs = lines.reduce((s, l) => s + rupiah(l.amount), 0);
  const fee = rupiah(String(header.fee_amount ?? ""));
  const out = costs + fee;
  const bad = (l: Line, f: string) => Boolean(errors[`lines.${l.key}.${f}`]);

  const headerCard = (
    <div className="card">
      <FormBody>
        <FormSection title="Pengeluaran">
          <FormRow>
            <Field label="Kas & Bank" span={4} required={editing} help={editing ? "sumber dana, rupiah" : undefined} error={errors.cash_bank_id}>
              {editing ? (
                <Combobox
                  value={header.cash_bank_id}
                  options={options.cashBanks.filter((c) => c.active || c.id === header.cash_bank_id)}
                  placeholder="Pilih Kas & Bank…"
                  emptyText="Belum ada Kas & Bank rupiah."
                  invalid={Boolean(errors.cash_bank_id)}
                  onChange={(v) => setHead("cash_bank_id", v)}
                />
              ) : cashBank ? (
                ro(
                  <>
                    <span className="lab">{cashBank.label}</span>
                    <span>{cashBank.name}</span>
                  </>
                )
              ) : (
                <div className="ro nil">tidak diisi</div>
              )}
            </Field>
            <Field label="Tanggal Bayar" span={4} required={editing} help={editing ? "biaya diakui di bulan ini" : undefined} error={errors.payment_date}>
              {editing ? <DateInput value={header.payment_date} invalid={Boolean(errors.payment_date)} onChange={(v) => setHead("payment_date", v)} /> : ro(formatDate(header.payment_date))}
            </Field>
            <Field label="Dibayar Kepada" span={4} help={editing ? "tanpa Partner" : undefined}>
              {editing ? <input className="inp" value={header.payee_name} placeholder="mis. Bengkel Teknik Jaya" onChange={(e) => setHead("payee_name", e.target.value)} /> : optional(header.payee_name)}
            </Field>
            <Field label="Referensi Bank" span={6} help={editing ? "nomor di mutasi rekening atau kuitansi" : undefined}>
              {editing ? <input className="inp idf" value={header.reference_no} placeholder="mis. TRF 0930-551203" autoComplete="off" onChange={(e) => setHead("reference_no", e.target.value)} /> : optional(header.reference_no, true)}
            </Field>
            {(editing || header.note) && (
              <Field label="Catatan" span={6}>
                {editing ? (
                  <textarea className="ta" rows={2} value={header.note} placeholder="Catatan internal…" onChange={(e) => setHead("note", e.target.value)} />
                ) : (
                  <div className="ro multi">{header.note}</div>
                )}
              </Field>
            )}
          </FormRow>
        </FormSection>
        <JournalReference id={doc?.journalId} no={doc?.journalNo} />
        {doc?.reason ? (
          <p className="fnote">
            <b>{MAKLOON_DOC_STATUS_TEXT[status]}:</b> {doc.reason}
          </p>
        ) : (
          !editing && (
            <p className="fnote">
              {status === "Draft" ? "Draft belum membentuk journal dan belum keluar dari Buku Kas & Bank." : "Diposting: dana keluar tercatat di Buku Kas & Bank, dan biaya masuk BOP Makloon bulan ini."}
            </p>
          )
        )}
      </FormBody>
    </div>
  );

  const linesCard = (
    <div className="card">
      <div className="card-h">
        <span className="ci">
          <Icon name="coin" size={15} />
        </span>
        <div className="ct">
          <h3>Biaya</h3>
          <p>Setiap baris mendebit account Jenis Biaya Makloon-nya dan mengkredit Kas & Bank; tanpa tagihan dan tanpa hutang.</p>
        </div>
        {editing && (
          <button
            className="btn sm primary"
            onClick={() => {
              setLines((ls) => [...ls, blank()]);
              touch("_lines");
            }}
          >
            <Icon name="plus" size={14} /> Tambah Biaya
          </button>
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
      {lines.length ? (
        <div className="tw">
          <table className="grid ltab" style={{ minWidth: 880 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th>Jenis Biaya</th>
                <th style={{ width: 230 }}>Account</th>
                <th className="num" style={{ width: 170 }}>
                  Jumlah
                </th>
                <th style={{ width: 220 }}>Keterangan</th>
                {editing && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const type = l.cost_type_id ? typeById.get(l.cost_type_id) : undefined;
                // A posted line shows the account it booked to; otherwise its Jenis Biaya's.
                const posted = doc?.lines[i];
                const acc = posted?.accountLabel ? { label: posted.accountLabel, name: posted.accountName } : type ? { label: type.accountLabel, name: type.accountName } : null;
                const err = ["cost_type_id", "amount"].map((f) => errors[`lines.${l.key}.${f}`]).find(Boolean);
                return (
                  <tr key={l.key} className={err ? "overrow" : undefined}>
                    <td className="no">{i + 1}</td>
                    <td>
                      {editing ? (
                        <Combobox
                          size="sm"
                          value={l.cost_type_id}
                          options={options.costTypes.filter((t) => t.active || t.id === l.cost_type_id)}
                          placeholder="Pilih Jenis Biaya…"
                          emptyText="Belum ada Jenis Biaya Makloon. Buat di Makloon › Master."
                          invalid={bad(l, "cost_type_id")}
                          onChange={(v) => setLine(l.key, { cost_type_id: v })}
                        />
                      ) : (
                        <span className="idc">
                          <span className="lab">{type?.label}</span>
                          <span className="nm">{type?.name}</span>
                        </span>
                      )}
                      {err && <span className="overtag">{err}</span>}
                    </td>
                    <td>
                      {acc ? (
                        <span className="idc">
                          <span className="lab">{acc.label}</span>
                          <span className="nm">{acc.name}</span>
                        </span>
                      ) : (
                        <span className="dash">—</span>
                      )}
                    </td>
                    <td className="num">
                      {editing ? (
                        <MoneyInput size="sm" decimals={0} value={l.amount} invalid={bad(l, "amount")} ariaLabel={`Jumlah baris ${i + 1}`} onChange={(v) => setLine(l.key, { amount: v })} />
                      ) : (
                        <span className="mny">{money(rupiah(l.amount))}</span>
                      )}
                    </td>
                    <td>
                      {editing ? (
                        <input className="inp sm" value={l.description} placeholder="opsional" aria-label={`Keterangan baris ${i + 1}`} onChange={(e) => setLine(l.key, { description: e.target.value })} />
                      ) : (
                        l.description || <span className="dash">—</span>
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
            <tfoot>
              <tr>
                <td colSpan={3} style={{ textAlign: "right" }}>
                  <b>Total</b>
                </td>
                <td className="num">
                  <span className="mny">
                    <b>{money(costs)}</b>
                  </span>
                </td>
                <td colSpan={editing ? 2 : 1} />
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <div className="empty sm">
          <h4>Belum ada biaya</h4>
          <p>Tekan Tambah Biaya untuk biaya yang dibayar saat ini juga.</p>
        </div>
      )}
    </div>
  );

  const showImpact = status === "Draft" && cashBank && lines.length > 0;
  const totals = lines.length > 0 && (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="cardfoot">
        <div className="impact">
          <div className="ttl">Pengeluaran Biaya</div>
          <div className="ir">
            <span>Biaya</span>
            <b>{money(costs)}</b>
          </div>
          <div className="ir">
            <span>Biaya bank (ditanggung perusahaan)</span>
            {editing ? (
              <span style={{ width: 160 }}>
                <MoneyInput size="sm" decimals={0} value={String(header.fee_amount ?? "")} invalid={Boolean(errors.fee_amount)} ariaLabel="Biaya Bank" onChange={(v) => setHead("fee_amount", v)} />
              </span>
            ) : (
              <b>+{money(fee)}</b>
            )}
          </div>
          {errors.fee_amount && <p className="fnote">{errors.fee_amount}</p>}
          {/* While the Dampak Transaksi card shows it, the box does not repeat it (P243). */}
          {!showImpact && (
            <div className="ir tot">
              <span>Dana keluar dari bank</span>
              <b>{money(out)}</b>
            </div>
          )}
        </div>
      </div>
    </div>
  );
  const after = cashBank ? cashBank.balance - out : 0;
  const impactCard = showImpact && cashBank && (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="card-h" style={{ borderBottom: 0 }}>
        <span className="ci">
          <Icon name="send" size={15} />
        </span>
        <div className="ct">
          <h3>
            Dampak Transaksi (Pengeluaran): <span className="lab">{cashBank.label}</span>
          </h3>
          <p>{cashBank.name}</p>
          <p>(1 entri Buku Kas & Bank)</p>
        </div>
        <span className="txsum">
          <span>
            <i>Saldo Saat Ini</i>
            <b>{money(cashBank.balance)}</b>
          </span>
          <span>
            <i>Dana Keluar dari Bank</i>
            <b>{money(out)}</b>
          </span>
          <span className={after < 0 ? "k neg" : "k"}>
            <i>{after < 0 ? "Kekurangan" : "Saldo Setelah Posting"}</i>
            <b>{money(Math.abs(after))}</b>
          </span>
        </span>
      </div>
    </div>
  );

  return (
    <>
      <DocumentHeader
        module="Makloon"
        trail={[{ label: "Pengeluaran Biaya", href: BASE }]}
        icon="send"
        number={doc?.no}
        placeholder="Pengeluaran Biaya Baru"
        status={status}
        statusLabel={{ text: MAKLOON_DOC_STATUS_TEXT[status], tone: MAKLOON_DOC_STATUS_BADGE[status] }}
        editing={mode === "edit"}
        dirty={editing && dirty}
      >
        {editing ? (
          <>
            <CancelButton href={doc ? `${BASE}/${doc.id}` : BASE} dirty={dirty} disabled={busy} />
            <SaveButtons saving={busy} onSave={onSave} next={next} />
          </>
        ) : (
          <MakloonDocActions kind="cost-payment" id={doc!.id} subject={doc!.no} status={status} can={can} />
        )}
      </DocumentHeader>
      <div className="fgrid solo">
        <div>
          {headerCard}
          <FormTabs
            tabs={[{ key: "lines", label: "Biaya", icon: "coin", count: lines.length, bad: tabHasError(errors, "_lines", "lines."), content: linesCard }]}
            foot={
              <>
                {totals}
                {impactCard}
              </>
            }
          />
        </div>
      </div>
    </>
  );
}
