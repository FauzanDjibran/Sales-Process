import "server-only";

import { prisma } from "@/lib/prisma";
import { formatQty } from "@/lib/format";
import { nextDocumentNumber } from "./document-number";
import { makloonClosedRefusal } from "./period-lock";
import { checkTransactionDate, holdPostingPeriod } from "./fiscal";
import { AVAILABLE_STATUS, issueStock, locationLabelsByIds, lockItemPools, lotTrackedItems, stockBuckets, trackingsByNo, warehouseLocationOptions } from "./inventory";
import { accountsForItems } from "./item-account";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { fallbackAccounts, isTransitWarehouse, notTransitWarehouse, TRANSIT_WAREHOUSE_REFUSED } from "./system-settings";
import { DAY, asDate, audit, baseCurrencyId, docTypeId, firstError, fourDecimals, isoDay, lineKey, micro, parse, refusable, Refused, text, type Db, type DocResult, type Errors } from "./makloon-doc";
import { MAKLOON_DOC, makloonDocIsEditable, type MakloonDocAction, type MakloonDocStatus } from "./makloon-doc-workflow";

/**
 * Pemakaian Bahan (Makloon-Plan.md step 3): material out of a warehouse into
 * the WIP of one Kelompok HPP. A row is one stock bucket (lot · location ·
 * status Tersedia) and a quantity; rows of one item make one line.
 * **Posting**, the period held: every pick leaves at the moving average
 * (`issueStock`, short stock refused) and one journal **Dr WIP Makloon** (the
 * group's) against **Cr Persediaan** (the Kategori Item's, else Account Mapping's).
 * A Barang Jadi Makloon is never a material. Tables `mkl_issue(_line, _tracking)`.
 */

const TABLE = "mkl_issue";
const NAME = MAKLOON_DOC.issue.name;

export type MakloonIssueHeaderInput = { issue_date: string; warehouse_id: number | null; hpp_group_id: number | null; note: string };
/** One stock taken; `book_qty` is what the bucket held when picked, shown on the form. */
export type MakloonIssueRowInput = { item_id: number | null; tracking_no: string; location_id: number | null; stock_status_id: number | null; book_qty: number | string; base_qty: number | string };

// ---------------------------------------------------------------- options

export type MakloonIssueOptions = {
  warehouses: { id: number; label: string; name: string; active: boolean }[];
  groups: { id: number; label: string; name: string; active: boolean }[];
  items: { id: number; label: string; name: string; uomLabel: string; active: boolean }[];
  statuses: { id: number; label: string; name: string }[];
};

export async function makloonIssueOptions(mine: number[] | null, keep: { warehouse: number; group: number } | null = null, db: Db = prisma): Promise<MakloonIssueOptions> {
  const [warehouses, groups, items, statuses] = await Promise.all([
    db.refWarehouse.findMany({
      where: { AND: [await notTransitWarehouse(), { OR: [{ status: "Active", ...(mine ? { id: { in: mine } } : {}) }, ...(keep ? [{ id: keep.warehouse }] : [])] }] },
      orderBy: { warehouse_label: "asc" },
    }),
    db.mklHppGroup.findMany({ where: { OR: [{ status: "Active" }, ...(keep ? [{ id: keep.group }] : [])] }, orderBy: { hpp_group_label: "asc" } }),
    db.mItem.findMany({ where: { item_type: "Barang", track_stock: true, is_makloon_fg: false }, orderBy: { item_label: "asc" }, select: { id: true, item_label: true, item_name: true, status: true, base_uom: { select: { uom_label: true } } } }),
    db.sysStockStatus.findMany({ orderBy: { sort_order: "asc" } }),
  ]);
  return {
    warehouses: warehouses.map((w) => ({ id: w.id, label: w.warehouse_label, name: w.warehouse_name, active: w.status === "Active" })),
    groups: groups.map((g) => ({ id: g.id, label: g.hpp_group_label, name: g.hpp_group_name, active: g.status === "Active" })),
    items: items.map((i) => ({ id: i.id, label: i.item_label, name: i.item_name, uomLabel: i.base_uom.uom_label, active: i.status === "Active" })),
    statuses: statuses.map((s) => ({ id: s.id, label: s.status_label, name: s.status_name })),
  };
}

export type MakloonStockChoices = {
  locations: { id: number; label: string; name: string }[];
  rows: { item_id: number; tracking_no: string; location_id: number | null; stock_status_id: number; book_qty: number }[];
};

/** What a warehouse holds now under Tersedia, a row per bucket: every material but a Barang Jadi Makloon. */
export async function makloonStockChoices(warehouseId: number, db: Db = prisma): Promise<MakloonStockChoices> {
  const [buckets, locations, available] = await Promise.all([
    stockBuckets(warehouseId, db),
    warehouseLocationOptions([warehouseId], db),
    db.sysStockStatus.findUnique({ where: { status_label: AVAILABLE_STATUS }, select: { id: true } }),
  ]);
  const goods = new Set((await db.mItem.findMany({ where: { id: { in: [...new Set(buckets.map((b) => b.itemId))] }, is_makloon_fg: true }, select: { id: true } })).map((i) => i.id));
  return {
    locations: (locations.get(warehouseId) ?? []).map((l) => ({ id: l.id, label: l.label, name: l.name })),
    rows: buckets
      .filter((b) => b.statusId === available?.id && !goods.has(b.itemId))
      .map((b) => ({ item_id: b.itemId, tracking_no: b.trackingNo, location_id: b.locationId, stock_status_id: b.statusId, book_qty: b.qty })),
  };
}

// ------------------------------------------------------------- validation

type CheckedPick = { pick_no: number; tracking_id: number; tracking_no: string; location_id: number | null; stock_status_id: number; base_qty: number };
type CheckedLine = { line_no: number; item_id: number; uom_id: number; base_qty: number; picks: CheckedPick[] };
type Checked = { data: { issue_date: Date; warehouse_id: number; hpp_group_id: number; note: string | null }; lines: CheckedLine[]; group: { wip_account_id: number; label: string }; itemLabels: Map<number, string> };

/** Every rule of a Pemakaian Bahan, the same at Simpan and at Posting. */
async function check(db: Db, header: MakloonIssueHeaderInput, rows: MakloonIssueRowInput[]): Promise<{ ok: true; c: Checked } | { ok: false; errors: Errors }> {
  const errors: Errors = {};
  const warehouseId = Number(header.warehouse_id) || null;
  const warehouse = warehouseId ? await db.refWarehouse.findUnique({ where: { id: warehouseId } }) : null;
  if (!warehouseId) errors.warehouse_id = "Pilih gudang.";
  else if (await isTransitWarehouse(warehouseId, db)) errors.warehouse_id = TRANSIT_WAREHOUSE_REFUSED;
  else if (!warehouse || warehouse.status !== "Active") errors.warehouse_id = "Gudang tidak ditemukan atau nonaktif.";
  const groupId = Number(header.hpp_group_id) || null;
  const group = groupId ? await db.mklHppGroup.findUnique({ where: { id: groupId } }) : null;
  if (!group) errors.hpp_group_id = "Pilih Kelompok HPP.";
  else if (group.status !== "Active") errors.hpp_group_id = "Kelompok HPP ini sudah nonaktif.";
  const date = String(header.issue_date ?? "").trim();
  if (!DAY.test(date)) errors.issue_date = "Tanggal wajib diisi.";

  const raw = Array.isArray(rows) ? rows : [];
  if (!raw.length) errors._lines = "Pilih stok bahan yang dipakai.";
  const itemIds = [...new Set(raw.flatMap((l) => (Number(l.item_id) ? [Number(l.item_id)] : [])))];
  const [tracked, items, trackings, available, buckets] = await Promise.all([
    lotTrackedItems(itemIds, db),
    db.mItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, item_label: true, base_uom_id: true, is_makloon_fg: true } }),
    trackingsByNo(db, raw.map((l) => String(l.tracking_no ?? "").trim().toUpperCase())),
    db.sysStockStatus.findUnique({ where: { status_label: AVAILABLE_STATUS }, select: { id: true } }),
    warehouseId ? stockBuckets(warehouseId, db) : [],
  ]);
  const itemById = new Map(items.map((i) => [i.id, i]));
  const held = new Map(buckets.map((b) => [`${b.trackingId}|${b.locationId ?? 0}|${b.statusId}`, b.qty]));
  const taken = new Map<string, number>();
  const byItem = new Map<number, CheckedLine>();
  for (const [i, l] of raw.entries()) {
    const item = itemById.get(Number(l.item_id) || 0);
    if (!item || !tracked.has(item.id)) {
      errors[lineKey(i, "item_id")] = "Pilih Barang dengan Kelola Stok.";
      continue;
    }
    if (item.is_makloon_fg) {
      errors[lineKey(i, "item_id")] = `${item.item_label} adalah Barang Jadi Makloon dan tidak dapat menjadi bahan.`;
      continue;
    }
    const no = String(l.tracking_no ?? "").trim().toUpperCase();
    const lot = trackings.get(no);
    if (!lot || lot.itemId !== item.id) {
      errors[lineKey(i, "tracking_no")] = `Lot ${no} bukan lot ${item.item_label}.`;
      continue;
    }
    const statusId = Number(l.stock_status_id) || 0;
    if (statusId !== available?.id) {
      errors[lineKey(i, "tracking_no")] = "Bahan hanya diambil dari stok Tersedia.";
      continue;
    }
    const locationId = Number(l.location_id) || null;
    const key = `${lot.id}|${locationId ?? 0}|${statusId}`;
    const book = held.get(key) ?? 0;
    if (!book) {
      errors[lineKey(i, "base_qty")] = `Stok ${no} di tempat ini sudah habis. Keluarkan barisnya.`;
      continue;
    }
    if (taken.has(key)) {
      errors[lineKey(i, "tracking_no")] = `Stok ${no} sudah ada di baris lain.`;
      continue;
    }
    const qty = parse(l.base_qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      errors[lineKey(i, "base_qty")] = "Isi Qty, lebih dari 0.";
      continue;
    }
    // Four decimals are typed (P359); only taking the bucket whole may carry more.
    if (micro(qty) !== micro(book) && !fourDecimals(qty)) {
      errors[lineKey(i, "base_qty")] = "Paling banyak 4 angka desimal.";
      continue;
    }
    if (micro(qty) > micro(book)) {
      errors[lineKey(i, "base_qty")] = `Melebihi stok ${no}: tersedia ${formatQty(book)}.`;
      continue;
    }
    taken.set(key, qty);
    const line = byItem.get(item.id) ?? { line_no: byItem.size + 1, item_id: item.id, uom_id: item.base_uom_id, base_qty: 0, picks: [] };
    line.picks.push({ pick_no: line.picks.length + 1, tracking_id: lot.id, tracking_no: no, location_id: locationId, stock_status_id: statusId, base_qty: qty });
    line.base_qty = micro(line.base_qty + qty) / 1_000_000;
    byItem.set(item.id, line);
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !warehouse || !group) return { ok: false, errors };
  return {
    ok: true,
    c: {
      data: { issue_date: asDate(date), warehouse_id: warehouse.id, hpp_group_id: group.id, note: text(header.note) },
      lines: [...byItem.values()],
      group: { wip_account_id: group.wip_account_id, label: group.hpp_group_name },
      itemLabels: new Map(items.map((i) => [i.id, i.item_label])),
    },
  };
}

// ------------------------------------------------------------------ writes

const nextNo = (db: Db, date: Date) =>
  nextDocumentNumber("MKI", date, async (series) => {
    const row = await db.mklIssue.findFirst({ where: { issue_no: { startsWith: series } }, orderBy: { issue_no: "desc" }, select: { issue_no: true } });
    return row?.issue_no ?? null;
  });

const lineRows = (lines: CheckedLine[]) =>
  lines.map((l) => ({
    line_no: l.line_no,
    item_id: l.item_id,
    uom_id: l.uom_id,
    base_qty: l.base_qty,
    trackings: { create: l.picks.map((p) => ({ pick_no: p.pick_no, tracking_id: p.tracking_id, location_id: p.location_id, stock_status_id: p.stock_status_id, base_qty: p.base_qty })) },
  }));

export async function createMakloonIssue(header: MakloonIssueHeaderInput, rows: MakloonIssueRowInput[], actorId: number): Promise<DocResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, rows);
      if (!r.ok) throw new Refused(r.errors);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mkl_issue_no'))`;
      const row = await tx.mklIssue.create({ data: { ...r.c.data, issue_no: await nextNo(tx, r.c.data.issue_date), created_by: actorId } });
      for (const l of lineRows(r.c.lines)) await tx.mklIssueLine.create({ data: { ...l, issue_id: row.id } });
      await audit(tx, TABLE, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, no: made.issue_no };
  });
}

export async function updateMakloonIssue(id: number, header: MakloonIssueHeaderInput, rows: MakloonIssueRowInput[], actorId: number): Promise<DocResult> {
  const current = await prisma.mklIssue.findUnique({ where: { id }, select: { status: true, issue_no: true } });
  if (!current) return { ok: false, errors: { _form: `${NAME} tidak ditemukan.` } };
  if (!makloonDocIsEditable(current.status)) return { ok: false, errors: { _form: `${NAME} yang sudah diposting atau dibatalkan tidak dapat diubah.` } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, rows);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.mklIssue.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: `${NAME} berubah saat diproses. Muat ulang halaman.` });
      await tx.mklIssueLine.deleteMany({ where: { issue_id: id } });
      for (const l of lineRows(r.c.lines)) await tx.mklIssueLine.create({ data: { ...l, issue_id: id } });
      await audit(tx, TABLE, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, no: current.issue_no };
  });
}

const WITH_LINES = {
  warehouse: true,
  hpp_group: true,
  lines: { orderBy: { line_no: "asc" as const }, include: { trackings: { orderBy: { pick_no: "asc" as const }, include: { tracking: { select: { tracking_no: true } } } } } },
};

async function load(id: number) {
  const a = await prisma.mklIssue.findUnique({ where: { id }, include: WITH_LINES });
  if (!a) return null;
  const header: MakloonIssueHeaderInput = { issue_date: isoDay(a.issue_date), warehouse_id: a.warehouse_id, hpp_group_id: a.hpp_group_id, note: a.note ?? "" };
  const rows = a.lines.flatMap((l) =>
    l.trackings.map((p) => ({
      item_id: l.item_id,
      tracking_no: p.tracking.tracking_no,
      location_id: p.location_id,
      stock_status_id: p.stock_status_id,
      book_qty: p.base_qty.toNumber(),
      base_qty: p.base_qty.toNumber(),
      base_cost_amount: p.base_cost_amount.toNumber(),
    }))
  );
  return { a, header, rows };
}

export async function makloonIssuePreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  const r = await transitionMakloonIssue(id, "step", actorId, undefined, { dryRun: true });
  return r.ok ? { ok: true, lines: await describeJournalLines(r.journal ?? []) } : r;
}

export async function transitionMakloonIssue(
  id: number,
  action: MakloonDocAction,
  actorId: number,
  reason?: string,
  options: { dryRun?: boolean } = {}
): Promise<{ ok: true; journal?: JournalLineInput[] } | { ok: false; errors: Errors }> {
  const loaded = await load(id);
  if (!loaded) return { ok: false, errors: { _form: `${NAME} tidak ditemukan.` } };
  const { a, header, rows } = loaded;
  const t = MAKLOON_DOC.issue.transitions[action];
  if (!t || !t.from.includes(a.status)) return { ok: false, errors: { _form: "Status dokumen sudah berubah. Muat ulang." } };
  const why = t.reason ? text(reason) : null;
  if (t.reason && !why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };

  if (action === "cancel") {
    return refusable(async () => {
      await prisma.$transaction(async (tx) => {
        const done = await tx.mklIssue.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
        if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });
        await audit(tx, TABLE, id, "UPDATE", "cancel", actorId);
      });
      return { ok: true as const };
    });
  }

  const period = await checkTransactionDate(header.issue_date);
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, header.issue_date);
      const shut = await makloonClosedRefusal(header.issue_date, tx);
      if (shut) throw new Refused({ _form: shut });
      await lockItemPools(tx, a.lines.map((l) => l.item_id), actorId);
      // The pools are locked, so the buckets the check reads stand still until the picks leave.
      const r = await check(tx, header, rows);
      if (!r.ok) throw new Refused({ _form: firstError(r.errors) });
      const done = await tx.mklIssue.updateMany({ where: { id, status: "Draft" }, data: { status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });
      await audit(tx, TABLE, id, "UPDATE", "step", actorId);

      const typeId = await docTypeId(tx, TABLE, NAME);
      const source = { docTypeId: typeId, docId: id, no: a.issue_no };
      const date = r.c.data.issue_date;
      const fallback = await fallbackAccounts(["inventory_account"] as const);
      const byCategory = await accountsForItems(r.c.lines.map((l) => l.item_id), tx);
      const credit = new Map<number, number>();
      let total = 0;
      for (const l of r.c.lines) {
        const inventory = byCategory.get(l.item_id)?.inventory ?? fallback.inventory_account;
        if (!inventory) throw new Refused({ _form: `Lengkapi Account Kategori Item dulu: Account Persediaan untuk ${r.c.itemLabels.get(l.item_id) ?? ""}.` });
        const line = await tx.mklIssueLine.findFirstOrThrow({ where: { issue_id: id, line_no: l.line_no }, select: { id: true } });
        let lineCost = 0;
        for (const p of l.picks) {
          const { cost } = await issueStock(tx, { itemId: l.item_id, warehouseId: r.c.data.warehouse_id, locationId: p.location_id, lotId: p.tracking_id, statusId: p.stock_status_id, baseQty: p.base_qty, date, source, actorId });
          await tx.mklIssueTracking.updateMany({ where: { issue_line_id: line.id, pick_no: p.pick_no }, data: { base_cost_amount: cost } });
          lineCost += cost;
        }
        await tx.mklIssueLine.update({ where: { id: line.id }, data: { base_cost_amount: lineCost } });
        credit.set(inventory, (credit.get(inventory) ?? 0) + lineCost);
        total += lineCost;
      }
      await tx.mklIssue.update({ where: { id }, data: { base_cost_amount: total } });
      const journalLines: JournalLineInput[] = [];
      if (total > 0) {
        const currencyId = await baseCurrencyId(tx);
        const description = `${a.issue_no} · Pemakaian bahan ${r.c.group.label}`;
        journalLines.push({ accountId: r.c.group.wip_account_id, currencyId, rate: 1, debit: total, credit: 0, description });
        for (const [accountId, amount] of credit) if (amount > 0) journalLines.push({ accountId, currencyId, rate: 1, debit: 0, credit: amount, description });
        const journal = await postJournal(tx, { description, sourceDocTypeId: typeId, sourceDocId: id, postingDate: date, actorId, lines: journalLines });
        await tx.mklIssue.update({ where: { id }, data: { journal_id: journal.id } });
      }
      if (options.dryRun) throw new PostingDryRun(journalLines);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type MakloonIssueListRow = { id: number; no: string; date: string; status: MakloonDocStatus; warehouseLabel: string; warehouseName: string; groupLabel: string; groupName: string; groupId: number; search: string; lines: number; value: number };

export async function listMakloonIssues(warehouses: number[] | null = null): Promise<MakloonIssueListRow[]> {
  const rows = await prisma.mklIssue.findMany({
    where: warehouses ? { warehouse_id: { in: warehouses } } : undefined,
    orderBy: [{ issue_date: "desc" }, { id: "desc" }],
    include: { warehouse: true, hpp_group: true, lines: { select: { item: { select: { item_label: true, item_name: true } } } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.issue_no,
    date: isoDay(r.issue_date),
    status: r.status,
    warehouseLabel: r.warehouse.warehouse_label,
    warehouseName: r.warehouse.warehouse_name,
    groupLabel: r.hpp_group.hpp_group_label,
    groupName: r.hpp_group.hpp_group_name,
    groupId: r.hpp_group_id,
    search: r.lines.map((l) => `${l.item.item_label} ${l.item.item_name}`).join(" "),
    lines: r.lines.length,
    value: r.base_cost_amount.toNumber(),
  }));
}

export type MakloonIssueView = {
  id: number;
  no: string;
  status: MakloonDocStatus;
  header: MakloonIssueHeaderInput;
  warehouse: { id: number; label: string; name: string };
  group: { id: number; label: string; name: string };
  rows: (MakloonIssueRowInput & { base_cost_amount: number; locationLabel: string | null })[];
  value: number;
  journalId: number | null;
  journalNo: string | null;
  reason: string | null;
};

export async function getMakloonIssue(id: number): Promise<MakloonIssueView | null> {
  const loaded = await load(id);
  if (!loaded) return null;
  const { a, header, rows } = loaded;
  // A Draft shows what each bucket holds now; once posted the row is history.
  if (a.status === "Draft") {
    const held = new Map((await stockBuckets(a.warehouse_id)).map((b) => [`${b.trackingNo}|${b.locationId ?? 0}|${b.statusId}`, b.qty]));
    for (const r of rows) r.book_qty = held.get(`${r.tracking_no}|${r.location_id ?? 0}|${r.stock_status_id}`) ?? 0;
  }
  const [labels, journals] = await Promise.all([
    locationLabelsByIds(rows.flatMap((r) => (r.location_id ? [r.location_id] : []))),
    a.journal_id ? journalNumbersByIds([a.journal_id]) : new Map<number, string>(),
  ]);
  return {
    id: a.id,
    no: a.issue_no,
    status: a.status,
    header,
    warehouse: { id: a.warehouse_id, label: a.warehouse.warehouse_label, name: a.warehouse.warehouse_name },
    group: { id: a.hpp_group_id, label: a.hpp_group.hpp_group_label, name: a.hpp_group.hpp_group_name },
    rows: rows.map((r) => ({ ...r, locationLabel: r.location_id ? (labels.get(r.location_id) ?? null) : null })),
    value: a.base_cost_amount.toNumber(),
    journalId: a.journal_id,
    journalNo: a.journal_id ? (journals.get(a.journal_id) ?? null) : null,
    reason: a.status_reason,
  };
}

export async function makloonIssueWarehouse(id: number): Promise<number | null> {
  return (await prisma.mklIssue.findUnique({ where: { id }, select: { warehouse_id: true } }))?.warehouse_id ?? null;
}

export async function makloonIssueNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.mklIssue.findMany({ where: { id: { in: ids } }, select: { id: true, issue_no: true } });
  return new Map(rows.map((r) => [r.id, r.issue_no]));
}
