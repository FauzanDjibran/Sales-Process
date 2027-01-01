"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { MoneyInput } from "@/components/ui/money-input";
import { SaveButtons, useInitialAction, withStep } from "@/components/ui/save-buttons";
import { useToast } from "@/components/ui/toast";
import { SpreadPlanFulfilment } from "@/components/production/spread-plan-fulfilment";
import { ErrorBox, WorkspaceCrumb, idc, qtyText, refs, ro } from "@/components/production/execution-parts";
import { addSpreadOrdersAction, cancelSpreadPlanAction, closeSpreadOrderAction, createSpreadPlanAction, releaseSpreadPlanAction, updateSpreadPlanAction } from "@/app/actions/production-spread-plan";
import type { SpreadOrderView, SpreadPlanOptions, SpreadPlanResult, SpreadPlanView } from "@/lib/erp/production-spread-plan";
import { MAX_DAYS, SPREAD_PLAN_PATH, SPREAD_PLAN_STATUS_BADGE, SPREAD_PLAN_STATUS_TEXT, dayName, daysOf, isLate, perItem, shortages, totalQty as total, type BoxQty, type SpreadPlanAbilities } from "@/lib/erp/production-spread-plan-shape";
import { LINE_TRANSFER_PATH, TRANSFER_STATUS_TEXT } from "@/lib/erp/production-transfer-shape";
import { formatDate, todayIso } from "@/lib/format";

/**
 * Planning Penyebaran (P437): the period's days down the table, each with its orders. An order is
 * one Line and its boxes; a box is one item and its quantity and becomes one No. Job. Read, made
 * and changed on the same form; `add` puts more orders on a released Planning, whose own are locked.
 */

type Mode = "new" | "edit" | "view" | "add";
type Order = { key: number; date: string; lineId: number | null; boxes: BoxQty[]; stored?: SpreadOrderView };
type Asking = { step: "release" | "cancel" | "add" } | { step: "close"; order: Order };

export function SpreadPlanForm({ mode, plan, options, can }: { mode: Mode; plan: SpreadPlanView | null; options: SpreadPlanOptions; can: SpreadPlanAbilities }) {
  const router = useRouter();
  const toast = useToast();
  const headerOpen = mode === "new" || mode === "edit";
  const editing = mode !== "view";
  const [unitId, setUnitId] = useState<number | null>(plan?.unitId ?? (options.units.length === 1 ? options.units[0].id : null));
  const [from, setFrom] = useState(plan?.dateFrom ?? "");
  const [to, setTo] = useState(plan?.dateTo ?? "");
  const [note, setNote] = useState(plan?.note ?? "");
  // What this form may change; a stored order of a released Planning is never among them.
  const [draft, setDraft] = useState<Order[]>(() => (mode === "edit" ? plan!.orders.map((o, i) => ({ key: i + 1, date: o.date, lineId: o.lineId, boxes: o.boxes })) : []));
  const locked: Order[] = mode === "view" || mode === "add" ? plan!.orders.map((o) => ({ key: -o.id, date: o.date, lineId: o.lineId, boxes: o.boxes, stored: o })) : [];
  const [open, setOpen] = useState<number | null>(null);
  const [item, setItem] = useState<number | null>(null);
  const [qty, setQty] = useState("");
  const qtyBox = useRef<HTMLDivElement>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const mayRelease = plan?.status === "Draft" && mode === "view" && can.release;
  const initial = useInitialAction(mayRelease ? (["release"] as const) : []);
  const [asking, setAsking] = useState<Asking | null>(initial ? { step: initial } : null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");

  const items = new Map(options.items.map((i) => [i.id, i]));
  const line = (id: number | null) => options.lines.find((l) => l.id === id);
  const unit = options.units.find((u) => u.id === unitId);
  const all = [...locked, ...draft];
  const cur = all.find((o) => o.key === open);
  // A day whose order fell out of a changed period stays in view, so it can be moved or removed.
  const days = [...new Set([...daysOf(from, to), ...all.map((o) => o.date)])].sort();
  const released = plan?.status === "Released";
  const back = plan ? `${SPREAD_PLAN_PATH}/${plan.id}` : SPREAD_PLAN_PATH;
  const uom = (id: number) => items.get(id)?.uom ?? "";
  /** One figure per unit of measure: quantities of two units are never added. */
  const totalText = (boxes: BoxQty[]) =>
    [...new Set(boxes.map((b) => uom(b.itemId)))].map((u) => `${qtyText(total(boxes.filter((b) => uom(b.itemId) === u)))} ${u}`).join(" · ");
  const errorOf = (o: Order, field: string) => {
    const i = draft.indexOf(o);
    return i < 0 ? undefined : (errors[`orders.${i}.${field}`] ?? Object.entries(errors).find(([k]) => k.startsWith(`orders.${i}.${field}.`))?.[1]);
  };

  function touch() {
    setDirty(true);
    setErrors({});
  }
  const change = (key: number, patch: (o: Order) => Partial<Order>) => {
    setDraft((d) => d.map((o) => (o.key === key ? { ...o, ...patch(o) } : o)));
    touch();
  };
  function addOrder(date: string) {
    const usable = options.lines.filter((l) => l.toUnit);
    setDraft((d) => [...d, { key: Math.max(0, ...d.map((o) => o.key)) + 1, date, lineId: usable.length === 1 ? usable[0].id : null, boxes: [] }]);
    touch();
  }
  function addBox() {
    if (!cur || !item || !(Number(qty) > 0)) return;
    change(cur.key, (o) => ({ boxes: [...o.boxes, { itemId: item, qty: Number(qty) }] }));
    setQty("");
    qtyBox.current?.querySelector("input")?.focus();
  }

  const ordersInput = () => draft.map((o) => ({ order_date: o.date, to_line_id: o.lineId, boxes: o.boxes.map((b) => ({ item_id: b.itemId, qty: b.qty })) }));

  function refuse(result: Extract<SpreadPlanResult, { ok: false }>) {
    setErrors(result.errors);
    toast(result.errors._form ? "Tidak dapat diproses" : "Belum bisa disimpan", result.errors._form ?? Object.values(result.errors)[0], "err");
  }

  async function save(next?: string) {
    setBusy(true);
    const input = { from_unit_id: unitId, date_from: from, date_to: to, note, orders: ordersInput() };
    const result = mode === "edit" ? await updateSpreadPlanAction(plan!.id, input) : await createSpreadPlanAction(input);
    setBusy(false);
    if (!result.ok) return refuse(result);
    toast("Planning Penyebaran disimpan", result.no, "ok");
    router.push(withStep(`${SPREAD_PLAN_PATH}/${result.id}`, next));
  }

  async function confirm() {
    if (!asking || !plan) return;
    const needsReason = asking.step === "cancel" || asking.step === "close";
    if (needsReason && !reason.trim()) return setReasonError("Alasan wajib diisi.");
    setBusy(true);
    const result =
      asking.step === "close"
        ? await closeSpreadOrderAction(asking.order.stored!.id, reason)
        : asking.step === "release"
          ? await releaseSpreadPlanAction(plan.id)
          : asking.step === "cancel"
            ? await cancelSpreadPlanAction(plan.id, reason)
            : await addSpreadOrdersAction(plan.id, ordersInput());
    setBusy(false);
    setAsking(null);
    if (!result.ok) return refuse(result);
    toast({ release: "Planning dirilis", cancel: "Planning dibatalkan", add: "Perintah ditambahkan", close: "Perintah ditutup" }[asking.step], result.no, "ok");
    if (asking.step === "add") router.push(back);
  }
  const ask = (a: Asking) => {
    setReason("");
    setReasonError("");
    setAsking(a);
  };

  const words = asking && {
    release: {
      title: "Rilis Planning Penyebaran",
      body: `${plan?.orders.length} perintah terkunci dan muncul di Penyebaran. Sesudah ini perintah hanya bisa ditutup atau ditambah, tidak diubah. Belum ada barang yang bergerak.`,
      yes: "Ya, Rilis",
    },
    cancel: { title: "Batalkan Planning Penyebaran", body: "Draft ditandai Dibatalkan dan tidak dapat dipakai lagi. Status ini final.", yes: "Ya, Batalkan" },
    add: { title: "Tambah perintah", body: `${draft.length} perintah langsung berlaku dan terkunci di planning yang sudah dirilis.`, yes: "Ya, Tambah" },
    close: { title: "Tutup perintah", body: "Perintah ini tidak akan dikirim dan tidak lagi memakai hitungan stok. Perintah lain tidak berubah. Penutupan bersifat final.", yes: "Ya, Tutup" },
  }[asking.step];
  const danger = asking?.step === "cancel" || asking?.step === "close";

  const standing = all.filter((o) => !o.stored?.closedReason && !o.stored?.sent);
  const asked = perItem(standing.flatMap((o) => o.boxes));
  const supply = options.supply.find((s) => s.unitId === unitId);
  const stock = perItem(supply?.stock ?? []);
  const others = perItem(supply?.ordered ?? []);

  const status = (o: Order) => {
    const s = o.stored!;
    if (s.closedReason)
      return (
        <>
          <span className="bdg s-mute">Ditutup</span>
          <div className="uw-hint">{s.closedReason}</div>
        </>
      );
    if (s.sent)
      return (
        <>
          <span className="bdg s-ok">{s.sent.status === "Received" ? TRANSFER_STATUS_TEXT.Received : "Dikirim"}</span> {isLate(s, todayIso()) && <span className="bdg t-warn">Terlambat</span>}
          <div className="uw-hint">
            <Link href={`${LINE_TRANSFER_PATH}/${s.sent.id}`} onClick={(e) => e.stopPropagation()}>
              {s.sent.no}
            </Link>{" "}
            {formatDate(s.sent.date)}
          </div>
        </>
      );
    return (
      <>
        <span className={`bdg ${s.short.length ? "s-warn" : "s-ok"}`}>{s.short.length ? "Stok belum cukup" : "Siap"}</span>
        {isLate(s, todayIso()) && <span className="bdg t-warn">Terlambat</span>}
        {s.short.map((x) => (
          <div key={x.itemId} className="uw-hint">
            kurang {qtyText(x.qty)} {uom(x.itemId)} {items.get(x.itemId)?.label}
          </div>
        ))}
      </>
    );
  };

  const orderRow = (o: Order, date: React.ReactNode) => {
    const mine = !o.stored;
    const problem = errorOf(o, "order_date") ?? errorOf(o, "to_line_id") ?? errorOf(o, "boxes");
    return (
      <tr key={o.key} className={problem ? "overrow" : undefined} onClick={() => setOpen(o.key)} style={{ cursor: "pointer" }}>
        <td>{date}</td>
        <td onClick={(e) => mine && e.stopPropagation()}>
          {mine ? (
            <Combobox size="sm" value={o.lineId} options={refs(options.lines.filter((l) => l.toUnit || l.id === o.lineId))} placeholder="Pilih Line…" emptyText="Belum ada line Lanjutan dengan routing aktif." onChange={(v) => change(o.key, () => ({ lineId: v }))} />
          ) : (
            idc(line(o.lineId)?.label ?? "", line(o.lineId)?.name ?? "")
          )}
        </td>
        <td>{line(o.lineId)?.toUnit ? <span className="lab">{line(o.lineId)!.toUnit}</span> : <span className="dash">—</span>}</td>
        <td>
          {o.boxes.length ? (
            [...perItem(o.boxes).keys()].map((id) => (
              <div key={id}>
                {items.get(id)?.name} <span className="uw-hint">{o.boxes.filter((b) => b.itemId === id).map((b) => qtyText(b.qty)).join(" · ")}</span>
              </div>
            ))
          ) : (
            <span className="dash">Klik untuk mengisi kotak</span>
          )}
          <ErrorBox text={problem} />
        </td>
        <td className="num">{o.boxes.length}</td>
        <td className="num">{o.boxes.length ? totalText(o.boxes) : <span className="dash">—</span>}</td>
        {released && <td style={{ whiteSpace: "normal" }}>{o.stored ? status(o) : <span className="bdg t-warn">Baru</span>}</td>}
        <td onClick={(e) => e.stopPropagation()}>
          {mine ? (
            <button
              type="button"
              className="iact del"
              title="Hapus perintah"
              onClick={() => {
                setDraft((d) => d.filter((x) => x.key !== o.key));
                touch();
              }}
            >
              <Icon name="trash" size={14} />
            </button>
          ) : (
            mode === "view" && released && can.close && !o.stored!.closedReason && !o.stored!.sent && (
              <button type="button" className="btn sm" onClick={() => ask({ step: "close", order: o })}>
                Tutup
              </button>
            )
          )}
        </td>
      </tr>
    );
  };

  return (
    <>
      <div className="ph">
        <WorkspaceCrumb path={SPREAD_PLAN_PATH} noun="Planning Penyebaran" no={plan?.no ?? null} />
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="cal" size={16} />
            </span>
            {plan ? (
              <>
                <span className="docno">{plan.no}</span>
                <span className={`bdg ${SPREAD_PLAN_STATUS_BADGE[plan.status]}`}>{SPREAD_PLAN_STATUS_TEXT[plan.status]}</span>
              </>
            ) : (
              "Planning Penyebaran Baru"
            )}
            {mode === "edit" && <span className="bdg t-warn">Mode Ubah</span>}
            {mode === "add" && <span className="bdg t-warn">Tambah Perintah</span>}
          </h1>
          <div className="ph-act">
            {!editing ? (
              <>
                {plan!.status === "Draft" && can.edit && (
                  <>
                    <button className="btn danger" disabled={busy} onClick={() => ask({ step: "cancel" })}>
                      <Icon name="block" size={15} /> Batalkan
                    </button>
                    <Link className="btn" href={`${SPREAD_PLAN_PATH}/${plan!.id}/edit`}>
                      <Icon name="pen" size={15} /> Ubah
                    </Link>
                  </>
                )}
                {mayRelease && (
                  <button className="btn primary" disabled={busy} onClick={() => ask({ step: "release" })}>
                    <Icon name="send" size={15} /> Rilis
                  </button>
                )}
                {released && can.release && (
                  <Link className="btn" href={`${SPREAD_PLAN_PATH}/${plan!.id}/add`}>
                    <Icon name="plus" size={15} /> Tambah Perintah
                  </Link>
                )}
              </>
            ) : (
              <>
                {dirty && (
                  <span className="ph-dirty">
                    <span className="pulse" /> Belum disimpan
                  </span>
                )}
                <CancelButton href={back} dirty={dirty} disabled={busy} />
                {mode === "add" ? (
                  <button className="btn primary" disabled={busy || !draft.length} onClick={() => ask({ step: "add" })}>
                    <Icon name="plus" size={15} /> Tambahkan
                  </button>
                ) : (
                  <SaveButtons saving={busy} onSave={save} next={can.release ? { key: "release", label: "Rilis" } : null} />
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <FormBody>
          <FormSection title="Periode">
            <FormRow>
              <Field label="Dari" span={3} required error={errors.date_from}>
                {headerOpen ? (
                  <DateInput
                    value={from}
                    invalid={Boolean(errors.date_from)}
                    onChange={(v) => {
                      setFrom(v);
                      touch();
                    }}
                  />
                ) : (
                  ro(formatDate(from))
                )}
              </Field>
              <Field label="Sampai" span={3} required error={errors.date_to} help={headerOpen ? `paling lama ${MAX_DAYS} hari` : undefined}>
                {headerOpen ? (
                  <DateInput
                    value={to}
                    invalid={Boolean(errors.date_to)}
                    onChange={(v) => {
                      setTo(v);
                      touch();
                    }}
                  />
                ) : (
                  ro(formatDate(to))
                )}
              </Field>
              <Field label="Unit Asal" span={6} required error={errors.from_unit_id}>
                {headerOpen ? (
                  <Combobox
                    value={unitId}
                    options={refs(options.units)}
                    placeholder="Pilih Unit…"
                    emptyText="Belum ada unit terakhir line Persiapan yang ditugaskan."
                    invalid={Boolean(errors.from_unit_id)}
                    onChange={(v) => {
                      setUnitId(v);
                      touch();
                    }}
                  />
                ) : (
                  ro(
                    <>
                      <span className="lab">{unit?.label}</span> {unit?.name}
                    </>
                  )
                )}
              </Field>
              <Field label="Catatan" span={12}>
                {headerOpen ? (
                  <textarea
                    className="ta"
                    rows={2}
                    value={note}
                    placeholder="Keterangan tambahan…"
                    onChange={(e) => {
                      setNote(e.target.value);
                      touch();
                    }}
                  />
                ) : note ? (
                  <div className="ro multi">{note}</div>
                ) : (
                  <div className="ro multi nil opt">tidak diisi</div>
                )}
              </Field>
              {plan?.statusReason && (
                <Field label="Alasan Dibatalkan" span={12}>
                  <div className="ro multi">{plan.statusReason}</div>
                </Field>
              )}
            </FormRow>
          </FormSection>
        </FormBody>
      </div>

      <FormTabs
        tabs={[
          {
            key: "orders",
            label: "Perintah",
            icon: "cal",
            count: all.length,
            bad: tabHasError(errors, "_orders", "orders."),
            content: (
              <div className="card">
                <div className="card-h">
                  <span className="ci">
                    <Icon name="cal" size={15} />
                  </span>
                  <div className="ct">
                    <h3>Perintah per Tanggal</h3>
                    <p>Satu perintah menjadi satu partai; satu kotak menjadi satu No. Job.</p>
                  </div>
                </div>
                <ErrorBox text={errors._orders} />
                {days.length ? (
                  <div className="tw">
                    <table className="grid ltab" style={{ minWidth: released ? 1000 : 880 }}>
                      <thead>
                        <tr>
                          <th style={{ width: 164 }}>Tanggal</th>
                          <th style={{ width: editing ? 184 : 130 }}>Line Tujuan</th>
                          <th style={{ width: 96 }}>Unit Tujuan</th>
                          <th>Barang dan Kotak</th>
                          <th className="num" style={{ width: 58 }}>Kotak</th>
                          <th className="num" style={{ width: 96 }}>Total</th>
                          {released && <th style={{ width: 176 }}>Status</th>}
                          <th style={{ width: mode === "view" && released ? 74 : 44 }} />
                        </tr>
                      </thead>
                      <tbody>
                        {days.flatMap((d) => {
                          const rows = all.filter((o) => o.date === d);
                          const head = (
                            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span>
                                {dayName(d)} {formatDate(d)}
                              </span>
                              {editing && (
                                <button
                                  type="button"
                                  className="iact" style={{ marginLeft: "auto" }}
                                  title={`Tambah perintah ${formatDate(d)}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    addOrder(d);
                                  }}
                                >
                                  <Icon name="plus" size={14} />
                                </button>
                              )}
                            </span>
                          );
                          return rows.length
                            ? rows.map((o, i) => orderRow(o, i ? null : head))
                            : [
                                <tr key={d}>
                                  <td>{head}</td>
                                  <td colSpan={released ? 7 : 6}>
                                    <span className="dash">kosong</span>
                                  </td>
                                </tr>,
                              ];
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty sm">
                    <h4>Isi periode dulu…</h4>
                    <p>Tiap tanggal di periode itu akan tampil di sini.</p>
                  </div>
                )}
              </div>
            ),
          },
          mode === "view" && released && {
            key: "fulfilment",
            label: "Pemenuhan",
            icon: "check",
            content: <SpreadPlanFulfilment plan={plan!} options={options} canEdit={can.edit} />,
          },
          plan?.status !== "Cancelled" && {
            key: "recap",
            label: "Rekap per Barang",
            icon: "layers",
            count: asked.size,
            content: (
              <div className="card">
                <div className="card-h">
                  <span className="ci">
                    <Icon name="layers" size={15} />
                  </span>
                  <div className="ct">
                    <h3>Rekap per Barang</h3>
                    <p>Perintah yang belum dikirim, dibandingkan dengan Stand By {unit?.label ?? "unit asal"} saat ini, sesudah perintah lain yang sudah dirilis.</p>
                  </div>
                </div>
                {asked.size ? (
                  <div className="tw">
                    <table className="grid ltab" style={{ minWidth: 720 }}>
                      <thead>
                        <tr>
                          <th>Barang</th>
                          <th className="num" style={{ width: 130 }}>Diminta</th>
                          <th className="num" style={{ width: 130 }}>Stok</th>
                          <th className="num" style={{ width: 130 }}>Perintah Lain</th>
                          <th className="num" style={{ width: 130 }}>Kurang</th>
                          <th style={{ width: 70 }}>Satuan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...asked].map(([id, n]) => {
                          const has = stock.get(id) ?? 0;
                          const other = others.get(id) ?? 0;
                          const short = shortages(new Map([[id, has]]), [{ id: 0, boxes: [{ itemId: id, qty: other }] }, { id: 1, boxes: [{ itemId: id, qty: n }] }]).get(1)?.[0]?.qty ?? 0;
                          const cell = (v: number) => (v ? qtyText(v) : <span className="dash">—</span>);
                          return (
                            <tr key={id}>
                              <td>{idc(items.get(id)?.label ?? "", items.get(id)?.name ?? "")}</td>
                              <td className="num">{qtyText(n)}</td>
                              <td className="num">{cell(has)}</td>
                              <td className="num">{cell(other)}</td>
                              <td className="num">{short ? <b>{qtyText(short)}</b> : <span className="dash">—</span>}</td>
                              <td>{uom(id)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty sm">
                    <h4>Belum ada barang</h4>
                  </div>
                )}
              </div>
            ),
          },
        ]}
      />

      <Dialog
        open={cur != null}
        icon="box"
        title={cur ? `${dayName(cur.date)} ${formatDate(cur.date)}${cur.lineId ? ` · ${line(cur.lineId)?.name}` : ""}` : ""}
        subtitle={cur ? `${cur.boxes.length} kotak${cur.boxes.length ? ` · ${totalText(cur.boxes)}` : ""}` : undefined}
        width={680}
        onClose={() => setOpen(null)}
        foot={
          <button className="btn primary" onClick={() => setOpen(null)}>
            <Icon name="check" size={14} /> Selesai
          </button>
        }
      >
        {cur && (
          <>
            {!cur.stored && (
              <form
                className="toolbar"
                onSubmit={(e) => {
                  e.preventDefault();
                  addBox();
                }}
              >
                <div style={{ width: 320 }}>
                  <Combobox
                    size="sm"
                    value={item}
                    options={options.items}
                    placeholder="Pilih barang…"
                    emptyText="Belum ada Barang aktif."
                    onChange={(v) => {
                      setItem(v);
                      setTimeout(() => qtyBox.current?.querySelector("input")?.focus(), 0);
                    }}
                  />
                </div>
                <div style={{ width: 140 }} ref={qtyBox}>
                  <MoneyInput size="sm" decimals={4} value={qty} ariaLabel="Qty kotak" onChange={setQty} />
                </div>
                <button type="submit" className="btn sm primary" disabled={!item || !(Number(qty) > 0)}>
                  <Icon name="plus" size={14} /> Tambah Kotak
                </button>
              </form>
            )}
            {cur.boxes.length ? (
              <div className="tw">
                <table className="grid ltab" style={{ minWidth: 460 }}>
                  <thead>
                    <tr>
                      <th style={{ width: 60 }}>Kotak</th>
                      <th>Barang</th>
                      <th className="num" style={{ width: 130 }}>Qty</th>
                      {!cur.stored && <th style={{ width: 40 }} />}
                    </tr>
                  </thead>
                  <tbody>
                    {cur.boxes.map((b, k) => (
                      <tr key={k}>
                        <td className="no">{k + 1}</td>
                        <td>{idc(items.get(b.itemId)?.label ?? "", items.get(b.itemId)?.name ?? "")}</td>
                        <td className="num">
                          {qtyText(b.qty)} {uom(b.itemId)}
                        </td>
                        {!cur.stored && (
                          <td>
                            <button type="button" className="iact del" title="Hapus kotak" onClick={() => change(cur.key, (o) => ({ boxes: o.boxes.filter((_, i) => i !== k) }))}>
                              <Icon name="trash" size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty sm">
                <h4>Belum ada kotak</h4>
              </div>
            )}
          </>
        )}
      </Dialog>

      {asking && words && (
        <ConfirmDialog
          open
          icon={danger ? "block" : asking.step === "add" ? "plus" : "send"}
          tone={danger ? "danger" : "brand"}
          title={words.title}
          subject={asking.step === "close" ? `${dayName(asking.order.date)} ${formatDate(asking.order.date)} · ${line(asking.order.lineId)?.name ?? ""}` : plan?.no}
          body={words.body}
          confirmLabel={words.yes}
          confirmTone={danger ? "solid-danger" : "primary"}
          busy={busy}
          onConfirm={confirm}
          onCancel={() => setAsking(null)}
        >
          {danger && (
            <Field label="Alasan" span={12} required error={reasonError}>
              <textarea
                className={`ta${reasonError ? " bad" : ""}`}
                rows={2}
                value={reason}
                autoFocus
                placeholder="Mengapa…"
                onChange={(e) => {
                  setReason(e.target.value);
                  setReasonError("");
                }}
              />
            </Field>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
