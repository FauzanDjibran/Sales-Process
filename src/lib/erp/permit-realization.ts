import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber, taxSeriesPrefix } from "./document-number";
import { computePermitTotals, type PermitTotals } from "./sales-tax";
import { lockPermitRequest, permitRealizationSources, type PermitRealizationSource } from "./permit-request";
import {
  PERMIT_REALIZATION_TRANSITIONS,
  permitRealizationIsEditable,
  permitRealizationTransitionAllowed,
  type PermitRealizationAction,
  type PermitRealizationStatus,
} from "./permit-realization-workflow";

/**
 * The Realisasi Perizinan module (P397 RZ6–RZ11): its tables are
 * `sal_permit_realization` and `sal_permit_realization_line`, and nothing else
 * names them. It reads its Pengajuan only through `permit-request.ts`.
 *
 * A Realisasi records what was actually done of one Open Pengajuan: estimate
 * lines realised whole, each by one live Realisasi, and *Tambahan* lines for a
 * Jenis Perizinan the Pengajuan did not estimate (estimate 0). A Jenis appears
 * once per Pengajuan, so there is no retest (QRZ3). It names no third party and
 * posts nothing; its DPP is the cost Biaya Perizinan pays and what Invoice
 * Perizinan bills.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type PermitRealizationLineInput = {
  /** The Pengajuan line it realises; null for a Tambahan line. */
  request_line_id: number | null;
  permit_type_id: number | null;
  description: string;
  realized_price: number | null;
};

export type PermitRealizationInput = {
  permit_request_id: number | null;
  realization_date: string;
  note: string;
  lines: PermitRealizationLineInput[];
};

export type PermitRealizationResult =
  | { ok: true; id: number; realizationNo: string }
  | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
const LIVE: PermitRealizationStatus[] = ["Draft", "Issued"];

// ------------------------------------------------------------------ taken

/**
 * What the live Realisasi of each Pengajuan already hold: the Pengajuan lines
 * realised and the Jenis Perizinan used, with the Realisasi number holding each.
 */
async function takenBy(db: Db, requestIds: number[], exceptId: number | null) {
  const rows = await db.salPermitRealizationLine.findMany({
    where: {
      realization: { permit_request_id: { in: requestIds }, status: { in: LIVE }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    },
    select: { request_line_id: true, permit_type_id: true, realization: { select: { permit_request_id: true, realization_no: true } } },
  });
  const lines = new Map<number, string>();
  const types = new Map<string, string>();
  for (const r of rows) {
    if (r.request_line_id) lines.set(r.request_line_id, r.realization.realization_no);
    types.set(`${r.realization.permit_request_id}:${r.permit_type_id}`, r.realization.realization_no);
  }
  return { lines, types };
}

// ---------------------------------------------------------------- options

export type PermitRealizationSourceOption = PermitRealizationSource & {
  /** Pengajuan line id → the live Realisasi number holding it. */
  takenLines: Record<number, string>;
  /** Jenis Perizinan ids already on a live Realisasi of this Pengajuan, as a Tambahan or an estimate line. */
  takenTypes: number[];
};

/** Open Pengajuan with what their other live Realisasi hold; or, when editing, the document's own. */
export async function permitRealizationOptions(current: { id: number; requestId: number } | null = null): Promise<PermitRealizationSourceOption[]> {
  const sources = await permitRealizationSources(current ? { ids: [current.requestId] } : { openOnly: true });
  const taken = await takenBy(prisma, sources.map((s) => s.id), current?.id ?? null);
  return sources.map((s) => ({
    ...s,
    takenLines: Object.fromEntries(s.lines.filter((l) => taken.lines.has(l.id)).map((l) => [l.id, taken.lines.get(l.id)!])),
    takenTypes: [...taken.types.keys()].filter((k) => k.startsWith(`${s.id}:`)).map((k) => Number(k.split(":")[1])),
  }));
}

// ------------------------------------------------------------- validation

type CheckedLine = {
  line_no: number;
  request_line_id: number | null;
  permit_type_id: number;
  description: string;
  estimate_price: number;
  realized_price: number;
};

type Checked =
  | {
      ok: true;
      source: PermitRealizationSource;
      header: { permit_request_id: number; realization_date: Date; note: string | null };
      lines: CheckedLine[];
      totals: PermitTotals;
    }
  | { ok: false; errors: Record<string, string> };

/**
 * Every rule a Realisasi must meet to be saved or issued: an Open Pengajuan,
 * a date not before it, at least one line, each estimate line of the
 * Pengajuan once and not held by another live Realisasi, each Tambahan a Jenis
 * the Pengajuan does not carry and no live Realisasi uses, a realised price
 * above 0 in whole rupiah. The figures are `computePermitTotals` in the
 * Pengajuan's price mode and PPN snapshot (RZ9).
 */
export async function checkPermitRealization(input: PermitRealizationInput, selfId: number | null, db: Db = prisma): Promise<Checked> {
  const errors: Record<string, string> = {};
  const requestId = Number(input.permit_request_id) || null;
  const [source] = requestId ? await permitRealizationSources({ ids: [requestId] }, db) : [];
  if (!requestId) errors.permit_request_id = "Pilih Pengajuan Perizinan.";
  else if (!source) errors.permit_request_id = "Pengajuan Perizinan tidak ditemukan.";
  else if (source.status !== "Open") errors.permit_request_id = "Pengajuan Perizinan harus berstatus Open.";

  const date = String(input.realization_date ?? "").trim();
  if (!DAY.test(date)) errors.realization_date = "Tanggal Realisasi wajib diisi.";
  else if (source && date < source.requestDate) errors.realization_date = "Tidak boleh sebelum tanggal Pengajuan.";

  const lines = Array.isArray(input.lines) ? input.lines : [];
  if (!lines.length) errors._lines = "Tambahkan setidaknya satu perizinan.";
  const checked: CheckedLine[] = [];
  if (source) {
    const taken = await takenBy(db, [source.id], selfId);
    const byLine = new Map(source.lines.map((l) => [l.id, l]));
    const estimatedTypes = new Set(source.lines.map((l) => l.permitTypeId));
    const typeIds = lines.filter((l) => !l.request_line_id && l.permit_type_id).map((l) => Number(l.permit_type_id));
    const types = new Map(
      (await db.refPermitType.findMany({ where: { id: { in: typeIds } } })).map((t) => [t.id, t])
    );
    const seenTypes = new Set<number>();
    lines.forEach((l, i) => {
      let permitTypeId: number;
      let description: string;
      let estimate = 0;
      const requestLineId = Number(l.request_line_id) || null;
      if (requestLineId) {
        const own = byLine.get(requestLineId);
        if (!own) return void (errors[lineKey(i, "permit_type_id")] = "Baris bukan milik Pengajuan ini.");
        const holder = taken.lines.get(requestLineId);
        if (holder) return void (errors[lineKey(i, "permit_type_id")] = `${own.permitLabel} sudah direalisasi di ${holder}.`);
        permitTypeId = own.permitTypeId;
        description = String(l.description ?? "").trim() || own.description;
        estimate = own.estimatePrice;
      } else {
        const t = types.get(Number(l.permit_type_id));
        if (!t) return void (errors[lineKey(i, "permit_type_id")] = "Pilih perizinan.");
        if (t.status !== "Active") return void (errors[lineKey(i, "permit_type_id")] = `${t.permit_label} sudah nonaktif.`);
        if (estimatedTypes.has(t.id)) {
          return void (errors[lineKey(i, "permit_type_id")] = `${t.permit_label} ada di Pengajuan — pilih barisnya, bukan Tambahan.`);
        }
        const holder = taken.types.get(`${source.id}:${t.id}`);
        if (holder) return void (errors[lineKey(i, "permit_type_id")] = `${t.permit_label} sudah direalisasi di ${holder}; tidak ada uji ulang.`);
        permitTypeId = t.id;
        description = String(l.description ?? "").trim() || t.permit_name;
      }
      if (seenTypes.has(permitTypeId)) return void (errors[lineKey(i, "permit_type_id")] = "Perizinan ini sudah ada di realisasi ini.");
      seenTypes.add(permitTypeId);
      const price = Number(l.realized_price);
      if (l.realized_price == null || !(price > 0)) return void (errors[lineKey(i, "realized_price")] = "Harga realisasi harus lebih dari nol.");
      if (!Number.isInteger(price)) return void (errors[lineKey(i, "realized_price")] = "Harga realisasi dalam rupiah penuh.");
      checked.push({ line_no: i + 1, request_line_id: requestLineId, permit_type_id: permitTypeId, description, estimate_price: estimate, realized_price: price });
    });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !source) return { ok: false, errors };

  return {
    ok: true,
    source,
    header: { permit_request_id: source.id, realization_date: asDate(date), note: String(input.note ?? "").trim() || null },
    lines: checked,
    totals: computePermitTotals({
      prices: checked.map((l) => l.realized_price),
      mode: source.priceMode,
      taxable: source.isTaxable,
      rates: source.rates,
      withholdingRate: source.withholdingRate,
    }),
  };
}

// ------------------------------------------------------------------ writes

async function nextRealizationNo(db: Db, date: Date, isTaxable: boolean): Promise<string> {
  return nextDocumentNumber(taxSeriesPrefix("RLZ", isTaxable), date, async (series) => {
    const row = await db.salPermitRealization.findFirst({
      where: { realization_no: { startsWith: series } },
      orderBy: { id: "desc" },
      select: { realization_no: true },
    });
    return row?.realization_no ?? null;
  });
}

const figures = (t: PermitTotals) => ({
  amount: t.amount,
  dpp_amount: t.dpp,
  dpp_other_amount: t.dppOther,
  ppn_amount: t.ppn,
  total_amount: t.total,
});

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "sal_permit_realization", row_id: id, action, event, by } });
}

export async function createPermitRealization(input: PermitRealizationInput, actorId: number): Promise<PermitRealizationResult> {
  try {
    const made = await prisma.$transaction(async (tx) => {
      // Locked first, so two Drafts cannot both take the last line of one Pengajuan.
      if (Number(input.permit_request_id)) await lockPermitRequest(tx, Number(input.permit_request_id));
      const c = await checkPermitRealization(input, null, tx);
      if (!c.ok) return c;
      const row = await tx.salPermitRealization.create({
        data: {
          ...c.header,
          ...figures(c.totals),
          realization_no: await nextRealizationNo(tx, c.header.realization_date, c.source.isTaxable),
          created_by: actorId,
          lines: { create: c.lines },
        },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return { ok: true as const, id: row.id, realizationNo: row.realization_no };
    });
    return made;
  } catch (error) {
    return { ok: false, errors: { _form: error instanceof Error ? error.message : "Gagal disimpan." } };
  }
}

export async function updatePermitRealization(id: number, input: PermitRealizationInput, actorId: number): Promise<PermitRealizationResult> {
  const current = await prisma.salPermitRealization.findUnique({ where: { id }, select: { status: true, realization_no: true, permit_request_id: true } });
  if (!current) return { ok: false, errors: { _form: "Realisasi Perizinan tidak ditemukan." } };
  if (!permitRealizationIsEditable(current.status as PermitRealizationStatus)) {
    return { ok: false, errors: { _form: "Hanya Realisasi berstatus Draft yang dapat diubah." } };
  }
  // The Pengajuan is chosen once (RZ7).
  const fixed = { ...input, permit_request_id: current.permit_request_id };
  return prisma.$transaction(async (tx) => {
    await lockPermitRequest(tx, current.permit_request_id);
    const c = await checkPermitRealization(fixed, id, tx);
    if (!c.ok) return c;
    await tx.salPermitRealizationLine.deleteMany({ where: { realization_id: id } });
    const done = await tx.salPermitRealization.updateMany({
      where: { id, status: "Draft" },
      data: { ...c.header, ...figures(c.totals), updated_by: actorId },
    });
    if (done.count !== 1) throw new Error("Realisasi Perizinan berubah saat diproses. Muat ulang halaman.");
    await tx.salPermitRealizationLine.createMany({ data: c.lines.map((l) => ({ ...l, realization_id: id })) });
    await audit(tx, id, "UPDATE", "update", actorId);
    return { ok: true as const, id, realizationNo: current.realization_no };
  });
}

type StoredRealization = Prisma.SalPermitRealizationGetPayload<{ include: { lines: true } }>;

const asInput = (o: StoredRealization): PermitRealizationInput => ({
  permit_request_id: o.permit_request_id,
  realization_date: isoDay(o.realization_date),
  note: o.note ?? "",
  lines: [...o.lines]
    .sort((a, b) => a.line_no - b.line_no)
    .map((l) => ({ request_line_id: l.request_line_id, permit_type_id: l.permit_type_id, description: l.description, realized_price: l.realized_price.toNumber() })),
});

export type PermitRealizationTransitionResult = { ok: true } | { ok: false; errors: Record<string, string> };

/**
 * Runs one lifecycle step. **Terbitkan** checks the stored Draft again under
 * the Pengajuan's lock — still Open, its lines not held by another Realisasi —
 * and stores the figures it finds. **Batalkan** asks for a reason; from
 * Diterbitkan the caller hands in the check that no Invoice Perizinan or posted
 * Biaya Perizinan names it (RZ10), so this module never reads their tables.
 */
export async function transitionPermitRealization(
  id: number,
  action: PermitRealizationAction,
  actorId: number,
  reason?: string,
  guard?: (tx: Prisma.TransactionClient, id: number) => Promise<string | null>
): Promise<PermitRealizationTransitionResult> {
  const row = await prisma.salPermitRealization.findUnique({ where: { id }, include: { lines: true } });
  if (!row) return { ok: false, errors: { _form: "Realisasi Perizinan tidak ditemukan." } };
  const t = PERMIT_REALIZATION_TRANSITIONS[action];
  const from = row.status as PermitRealizationStatus;
  if (!permitRealizationTransitionAllowed(action, from)) {
    return { ok: false, errors: { _form: `Realisasi berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  const moved = "Realisasi Perizinan berubah saat diproses. Muat ulang halaman.";

  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
    let refused: string | null = null;
    await prisma.$transaction(async (tx) => {
      await lockPermitRequest(tx, row.permit_request_id);
      if (from === "Issued" && guard) {
        refused = await guard(tx, id);
        if (refused) return;
      }
      const done = await tx.salPermitRealization.updateMany({ where: { id, status: from }, data: { status: t.to, status_reason: why, updated_by: actorId } });
      if (done.count !== 1) throw new Error(moved);
      await audit(tx, id, "UPDATE", action, actorId);
    });
    return refused ? { ok: false, errors: { _form: refused } } : { ok: true };
  }

  // issue
  return prisma.$transaction(async (tx) => {
    await lockPermitRequest(tx, row.permit_request_id);
    const c = await checkPermitRealization(asInput(row), id, tx);
    if (!c.ok) {
      const first = Object.entries(c.errors).find(([k]) => k !== "_lines")?.[1] ?? c.errors._lines;
      return { ok: false as const, errors: { _form: `Belum bisa diterbitkan: ${first}` } };
    }
    const done = await tx.salPermitRealization.updateMany({ where: { id, status: from }, data: { status: t.to, ...figures(c.totals), updated_by: actorId } });
    if (done.count !== 1) throw new Error(moved);
    await audit(tx, id, "UPDATE", action, actorId);
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type PermitRealizationListRow = {
  id: number;
  realizationNo: string;
  realizationDate: string;
  status: PermitRealizationStatus;
  requestId: number;
  requestNo: string;
  customerLabel: string;
  customerName: string;
  productName: string;
  lines: number;
  total: number;
};

export async function listPermitRealizations(): Promise<PermitRealizationListRow[]> {
  const rows = await prisma.salPermitRealization.findMany({
    orderBy: [{ realization_date: "desc" }, { id: "desc" }],
    include: { _count: { select: { lines: true } } },
  });
  const sources = new Map((await permitRealizationSources({ ids: [...new Set(rows.map((r) => r.permit_request_id))] })).map((s) => [s.id, s]));
  return rows.map((r) => {
    const s = sources.get(r.permit_request_id);
    return {
      id: r.id,
      realizationNo: r.realization_no,
      realizationDate: isoDay(r.realization_date),
      status: r.status as PermitRealizationStatus,
      requestId: r.permit_request_id,
      requestNo: s?.requestNo ?? "",
      customerLabel: s?.customerLabel ?? "",
      customerName: s?.customerName ?? "",
      productName: s?.productName ?? "",
      lines: r._count.lines,
      total: r.total_amount.toNumber(),
    };
  });
}

export type PermitRealizationLineView = {
  id: number;
  requestLineId: number | null;
  permitTypeId: number;
  permitLabel: string;
  permitName: string;
  description: string;
  estimatePrice: number;
  realizedPrice: number;
};

export type PermitRealizationView = {
  id: number;
  realizationNo: string;
  status: PermitRealizationStatus;
  statusReason: string | null;
  input: PermitRealizationInput;
  source: PermitRealizationSource;
  lines: PermitRealizationLineView[];
  figures: PermitTotals;
};

export async function getPermitRealization(id: number): Promise<PermitRealizationView | null> {
  const o = await prisma.salPermitRealization.findUnique({
    where: { id },
    include: { lines: { include: { permit_type: true }, orderBy: { line_no: "asc" } } },
  });
  if (!o) return null;
  const [source] = await permitRealizationSources({ ids: [o.permit_request_id] });
  return {
    id: o.id,
    realizationNo: o.realization_no,
    status: o.status as PermitRealizationStatus,
    statusReason: o.status_reason,
    input: asInput(o),
    source,
    lines: o.lines.map((l) => ({
      id: l.id,
      requestLineId: l.request_line_id,
      permitTypeId: l.permit_type_id,
      permitLabel: l.permit_type.permit_label,
      permitName: l.permit_type.permit_name,
      description: l.description,
      estimatePrice: l.estimate_price.toNumber(),
      realizedPrice: l.realized_price.toNumber(),
    })),
    figures: computePermitTotals({
      prices: o.lines.map((l) => l.realized_price.toNumber()),
      mode: source.priceMode,
      taxable: source.isTaxable,
      rates: source.rates,
      withholdingRate: source.withholdingRate,
    }),
  };
}

/** Realisasi numbers by id, for the audit panel and the documents that name one. */
export async function permitRealizationNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.salPermitRealization.findMany({ where: { id: { in: ids } }, select: { id: true, realization_no: true } });
  return new Map(rows.map((r) => [r.id, r.realization_no]));
}

// --------------------------------------------------------- for the Pengajuan

/** The Realisasi of one Pengajuan, for its page: every one, and the lines of the issued ones (RZ5). */
export async function realizationsOfRequest(requestId: number) {
  const rows = await prisma.salPermitRealization.findMany({
    where: { permit_request_id: requestId },
    orderBy: { id: "asc" },
    include: { lines: { include: { permit_type: true }, orderBy: { line_no: "asc" } } },
  });
  return rows.map((r) => ({
    id: r.id,
    realizationNo: r.realization_no,
    date: isoDay(r.realization_date),
    status: r.status as PermitRealizationStatus,
    total: r.total_amount.toNumber(),
    lines: r.lines.map((l) => ({
      requestLineId: l.request_line_id,
      permitTypeId: l.permit_type_id,
      permitLabel: l.permit_type.permit_label,
      permitName: l.permit_type.permit_name,
      description: l.description,
      realizedPrice: l.realized_price.toNumber(),
    })),
  }));
}

/** Why a Pengajuan may not be cancelled while a Realisasi on it is live (RZ3), or null. */
export async function liveRealizationRefusal(tx: Prisma.TransactionClient, requestId: number): Promise<string | null> {
  const live = await tx.salPermitRealization.findMany({ where: { permit_request_id: requestId, status: { in: LIVE } }, select: { realization_no: true } });
  return live.length ? `Masih ada Realisasi Perizinan atasnya (${live.map((r) => r.realization_no).join(", ")}). Batalkan dulu.` : null;
}

/** Why a Pengajuan may not be closed by hand while a Realisasi on it is Draft (RZ4), or null. */
export async function draftRealizationRefusal(tx: Prisma.TransactionClient, requestId: number): Promise<string | null> {
  const drafts = await tx.salPermitRealization.findMany({ where: { permit_request_id: requestId, status: "Draft" }, select: { realization_no: true } });
  return drafts.length ? `Masih ada Realisasi Perizinan Draft atasnya (${drafts.map((r) => r.realization_no).join(", ")}). Terbitkan atau batalkan dulu.` : null;
}

/** Open Pengajuan with estimate lines no issued Realisasi has realised yet — the register's work tile. */
export async function requestsAwaitingRealization() {
  const sources = await permitRealizationSources({ openOnly: true });
  const issued = await prisma.salPermitRealizationLine.findMany({
    where: { realization: { permit_request_id: { in: sources.map((s) => s.id) }, status: "Issued" }, request_line_id: { not: null } },
    select: { request_line_id: true },
  });
  const done = new Set(issued.map((l) => l.request_line_id));
  return sources
    .map((s) => ({ ...s, waiting: s.lines.filter((l) => !done.has(l.id)) }))
    .filter((s) => s.waiting.length > 0);
}

// ------------------------------------------------------- for the cost payment

/**
 * An issued Realisasi as *Biaya Perizinan* pays it (P397 RZ11, RZ13): its DPP
 * is the cost, paid in one or more parts with no tax and no partner; what
 * posted payments paid is kept here as `cost_paid_amount` (P132, outside P214:
 * a permit cost is no debt, so it has no AP item). The payment module takes
 * this rather than reading `sal_permit_realization` itself.
 */
export type PermitCostDoc = {
  id: number;
  realizationNo: string;
  realizationDate: string;
  status: PermitRealizationStatus;
  requestId: number;
  requestNo: string;
  /** For information only: the payment names no partner. */
  customerLabel: string;
  customerName: string;
  cost: number;
  paid: number;
};

export async function permitCostDocs(filter: { ids?: number[]; openOnly?: boolean }, db: Db = prisma): Promise<PermitCostDoc[]> {
  if (!filter.openOnly && !filter.ids?.length) return [];
  const rows = await db.salPermitRealization.findMany({
    where: { ...(filter.ids ? { id: { in: filter.ids } } : {}), ...(filter.openOnly ? { status: "Issued" } : {}) },
    orderBy: [{ realization_date: "asc" }, { id: "asc" }],
  });
  const sources = new Map((await permitRealizationSources({ ids: [...new Set(rows.map((r) => r.permit_request_id))] }, db)).map((s) => [s.id, s]));
  return rows
    .map((o) => {
      const s = sources.get(o.permit_request_id);
      return {
        id: o.id,
        realizationNo: o.realization_no,
        realizationDate: isoDay(o.realization_date),
        status: o.status as PermitRealizationStatus,
        requestId: o.permit_request_id,
        requestNo: s?.requestNo ?? "",
        customerLabel: s?.customerLabel ?? "",
        customerName: s?.customerName ?? "",
        cost: o.dpp_amount.toNumber(),
        paid: o.cost_paid_amount.toNumber(),
      };
    })
    .filter((d) => !filter.openOnly || d.paid < d.cost);
}

/** Locks Realisasi rows in id order, so two cost payments cannot both pay the last of one. */
export async function lockPermitRealizations(tx: Prisma.TransactionClient, ids: number[]): Promise<void> {
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
    await tx.$queryRaw`SELECT id FROM sal_permit_realization WHERE id = ${id} FOR UPDATE`;
  }
}

/** Adds what one posted cost payment paid (P132), refused beyond the DPP or on a Realisasi not issued. */
export async function recordPermitCostPaid(tx: Prisma.TransactionClient, id: number, amount: number): Promise<void> {
  const o = await tx.salPermitRealization.findUnique({ where: { id }, select: { realization_no: true, status: true, dpp_amount: true, cost_paid_amount: true } });
  if (!o || o.status !== "Issued") throw new Error("Realisasi Perizinan belum diterbitkan.");
  const paid = o.cost_paid_amount.toNumber() + amount;
  if (amount <= 0 || paid > o.dpp_amount.toNumber()) throw new Error(`Pembayaran melebihi sisa biaya ${o.realization_no}.`);
  await tx.salPermitRealization.update({ where: { id }, data: { cost_paid_amount: paid } });
}

// ------------------------------------------------------- for the invoice

/** An issued Realisasi as an Invoice Perizinan bills it (P397 RZ15, RZ16). */
export type BillableRealization = {
  id: number;
  realizationNo: string;
  date: string;
  requestId: number;
  status: PermitRealizationStatus;
  /** In the Pengajuan's price mode; DPP is what the invoice bills (RZ16). */
  amount: number;
  dpp: number;
  total: number;
};

/** The Realisasi of these Pengajuan (issued only unless `ids` names others), oldest first. */
export async function billableRealizations(filter: { requestIds?: number[]; ids?: number[] }, db: Db = prisma): Promise<BillableRealization[]> {
  if (!filter.requestIds?.length && !filter.ids?.length) return [];
  const rows = await db.salPermitRealization.findMany({
    where: filter.ids ? { id: { in: filter.ids } } : { permit_request_id: { in: filter.requestIds }, status: "Issued" },
    orderBy: [{ realization_date: "asc" }, { id: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    realizationNo: r.realization_no,
    date: isoDay(r.realization_date),
    requestId: r.permit_request_id,
    status: r.status as PermitRealizationStatus,
    amount: r.amount.toNumber(),
    dpp: r.dpp_amount.toNumber(),
    total: r.total_amount.toNumber(),
  }));
}

/**
 * How far a Pengajuan is realised (RZ4): whether every estimate line is
 * realised by an issued Realisasi, and which Realisasi are issued. The invoice
 * module adds whether each is billed, then asks the Pengajuan to close.
 */
export async function realizationCoverage(tx: Prisma.TransactionClient, requestId: number): Promise<{ allLinesRealized: boolean; issuedIds: number[] }> {
  const [source] = await permitRealizationSources({ ids: [requestId] }, tx);
  const issued = await tx.salPermitRealization.findMany({
    where: { permit_request_id: requestId, status: "Issued" },
    select: { id: true, lines: { select: { request_line_id: true } } },
  });
  const realized = new Set(issued.flatMap((r) => r.lines.map((l) => l.request_line_id)));
  return { allLinesRealized: Boolean(source) && source.lines.every((l) => realized.has(l.id)), issuedIds: issued.map((r) => r.id) };
}
