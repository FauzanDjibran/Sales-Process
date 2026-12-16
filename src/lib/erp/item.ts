import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { parseList } from "./partner-shape";
import { UOMS_KEY, WEIGHTING_KEY, uomErrors, weightingErrors, type UomDraft, type WeightingDraft } from "./item-shape";
import { itemUsedInProduction } from "./production-usage";

/**
 * An Item's own collection — its alternate units and their conversion to the
 * base unit — and the rule tying an Item to a Kategori of its own type.
 *
 * The conversions are part of the Item, not records of their own: edited on
 * its form, saved with it in one transaction, and a change to them is the
 * Item's own audit entry (Claude-ERP.md P46). The generic master action calls
 * in here for the one entity that has them.
 */

// -------------------------------------------------------------------- reads

/** An Item's conversions in the shape the form edits them. */
export async function itemCollections(itemId: number): Promise<{ uoms: UomDraft[]; weighting: WeightingDraft[] }> {
  const [rows, w] = await Promise.all([
    prisma.mItemUom.findMany({
      where: { item_id: itemId },
      orderBy: [{ sort_order: "asc" }, { id: "asc" }],
      include: { uom: true },
    }),
    prisma.mItemWeighting.findUnique({ where: { item_id: itemId } }),
  ]);
  return {
    weighting: w ? [{ key: `w${w.id}`, itemWeight: w.item_weight.toString(), tolerance: w.receiving_tolerance.toString() }] : [],
    uoms: rows.map((r) => ({
      id: r.id,
      key: `u${r.id}`,
      uomId: r.uom_id,
      factor: r.factor.toString(),
      uomLabel: r.uom.uom_label,
      uomName: r.uom.uom_name,
    })),
  };
}

// --------------------------------------------------------------- validation

export type ItemCollections = {
  uoms: { id: number | null; uomId: number; factor: string }[];
};

/**
 * Reads and checks the conversions an Item form submits.
 *
 * Every rule the dialog applies is applied again here — against the base unit
 * the form is saving, not the one it was opened with — plus two it cannot: a
 * unit must exist and be active (a unit already on this item may stay even if
 * it has since been deactivated), and a row id must be one of this Item's own.
 */
export async function checkItemCollections(
  values: Record<string, unknown>,
  itemId: number | null
): Promise<{ errors: Record<string, string>; clean: ItemCollections }> {
  const errors: Record<string, string> = {};
  const clean: ItemCollections = { uoms: [] };

  const list = parseList<Partial<UomDraft>>(values[UOMS_KEY]);
  if (list === null) {
    errors[UOMS_KEY] = "Data konversi satuan tidak terbaca.";
    return { errors, clean };
  }

  const own = itemId
    ? await prisma.mItemUom.findMany({ where: { item_id: itemId }, select: { id: true, uom_id: true } })
    : [];
  const ownIds = new Set(own.map((o) => o.id));
  const ownUoms = new Set(own.map((o) => o.uom_id));
  const baseUomId = Number(values.base_uom_id) || null;

  const units = await prisma.refUom.findMany({
    where: { id: { in: list.map((u) => Number(u.uomId)).filter(Boolean) } },
    select: { id: true, status: true, uom_label: true },
  });
  const unit = new Map(units.map((u) => [u.id, u]));

  const problems: string[] = [];
  const taken: number[] = [];
  for (const [i, u] of list.entries()) {
    const n = i + 1;
    const rowErrors = uomErrors(u, baseUomId, taken);
    if (Object.keys(rowErrors).length) {
      problems.push(`Konversi ${n}: ${Object.values(rowErrors)[0]}`);
      continue;
    }
    const uomId = Number(u.uomId);
    taken.push(uomId);

    const found = unit.get(uomId);
    if (!found) {
      problems.push(`Konversi ${n}: satuan tidak ditemukan.`);
      continue;
    }
    if (found.status !== "Active" && !ownUoms.has(uomId)) {
      problems.push(`Konversi ${n}: satuan ${found.uom_label} sudah nonaktif.`);
      continue;
    }

    let id: number | null = null;
    if (u.id != null && u.id !== ("" as unknown)) {
      const asNumber = Number(u.id);
      if (!ownIds.has(asNumber)) {
        problems.push(`Konversi ${n}: bukan konversi milik item ini.`);
        continue;
      }
      id = asNumber;
    }
    clean.uoms.push({ id, uomId, factor: String(u.factor).trim() });
  }
  if (problems.length) errors[UOMS_KEY] = problems.join(" ");

  return { errors, clean };
}

/**
 * The Kategori must exist, be active (unless it is the one the item already
 * has) and belong to the item's own type.
 */
export async function checkItemCategory(
  values: Record<string, unknown>,
  itemId: number | null
): Promise<Record<string, string>> {
  const categoryId = Number(values.category_id) || null;
  const type = String(values.item_type ?? "");
  if (!categoryId || !type) return {};

  const category = await prisma.sysItemCategory.findUnique({ where: { id: categoryId } });
  if (!category) return { category_id: "Kategori tidak ditemukan." };
  if (category.item_type !== type) {
    return { category_id: `Kategori ${category.category_name} bukan untuk tipe ${type}.` };
  }
  if (category.status !== "Active") {
    const current = itemId
      ? await prisma.mItem.findUnique({ where: { id: itemId }, select: { category_id: true } })
      : null;
    if (current?.category_id !== categoryId) {
      return { category_id: `Kategori ${category.category_name} sudah nonaktif.` };
    }
  }
  return {};
}

/**
 * Whether any document or book names the item. Every quantity they hold is
 * counted in its base unit, so the unit may not change under them (P320).
 */
export async function itemInUse(itemId: number): Promise<boolean> {
  const some = { some: {} };
  const row = await prisma.mItem.findFirst({
    where: {
      id: itemId,
      OR: [
        { customer_order_lines: some },
        { purchase_request_lines: some },
        { purchase_order_lines: some },
        { receipt_note_lines: some },
        { delivery_note_lines: some },
        { credit_note_lines: some },
        { sales_return_lines: some },
        { purchase_return_lines: some },
        { stock_trackings: some },
        { stock_ledger: some },
        { stock_issue_lines: some },
        { stock_receipt_lines: some },
        { stock_transfer_lines: some },
        { stock_transfer_receipt_lines: some },
        { stock_adjustment_lines: some },
        { qc_inspection_lines: some },
      ],
    },
    select: { id: true },
  });
  // What Produksi has used it for, it says in connect_prd_usage (P341 step 6).
  return Boolean(row) || itemUsedInProduction(itemId);
}

/** The base unit must exist and be active, unless the item already has it; it is fixed once the item is used (P320). */
export async function checkItemBaseUom(
  values: Record<string, unknown>,
  itemId: number | null
): Promise<Record<string, string>> {
  const uomId = Number(values.base_uom_id) || null;
  if (!uomId) return {};
  const uom = await prisma.refUom.findUnique({ where: { id: uomId }, select: { status: true } });
  if (!uom) return { base_uom_id: "Satuan tidak ditemukan." };
  const current = itemId
    ? await prisma.mItem.findUnique({ where: { id: itemId }, select: { base_uom_id: true } })
    : null;
  if (itemId && current && current.base_uom_id !== uomId && (await itemInUse(itemId))) {
    return { base_uom_id: "Satuan Dasar tidak dapat diubah: item ini sudah dipakai di dokumen atau stok." };
  }
  if (uom.status === "Active") return {};
  return current?.base_uom_id === uomId ? {} : { base_uom_id: "Satuan ini sudah nonaktif." };
}

/** BJL is locked once the item has been in production (W32); the value would change under posted rows. */
export async function checkItemBjl(
  values: Record<string, unknown>,
  itemId: number | null
): Promise<Record<string, string>> {
  if (!itemId) return {};
  const current = await prisma.mItem.findUnique({ where: { id: itemId }, select: { is_bjl: true } });
  const next = values.is_bjl === true || values.is_bjl === "true";
  if (!current || current.is_bjl === next) return {};
  return (await itemUsedInProduction(itemId)) ? { is_bjl: "BJL tidak dapat diubah: item ini sudah dipakai di produksi." } : {};
}

/**
 * The Makloon tab (M15): the mark changes only while the item has never moved
 * in stock — its value would otherwise change under posted rows — and the
 * Kelompok HPP must be active and in the item's base unit (M6).
 */
export async function checkItemMakloon(
  values: Record<string, unknown>,
  itemId: number | null
): Promise<Record<string, string>> {
  const errors: Record<string, string> = {};
  const next = values.item_type === "Barang" && (values.track_stock === true || values.track_stock === "true") && (values.is_makloon_fg === true || values.is_makloon_fg === "true");
  if (itemId) {
    const current = await prisma.mItem.findUnique({ where: { id: itemId }, select: { is_makloon_fg: true } });
    if (current && current.is_makloon_fg !== next && (await prisma.mItem.findFirst({ where: { id: itemId, stock_ledger: { some: {} } }, select: { id: true } }))) {
      errors.is_makloon_fg = "Barang Jadi Makloon tidak dapat diubah: item ini sudah punya pergerakan stok.";
    }
  }
  const groupId = next ? Number(values.mkl_hpp_group_id) || null : null;
  if (groupId) {
    const group = await prisma.mklHppGroup.findUnique({ where: { id: groupId }, select: { status: true, uom_id: true, hpp_group_label: true } });
    if (!group) errors.mkl_hpp_group_id = "Kelompok HPP Makloon tidak ditemukan.";
    else if (group.uom_id !== (Number(values.base_uom_id) || null)) errors.mkl_hpp_group_id = `Satuan kelompok ${group.hpp_group_label} berbeda dari Satuan Dasar item.`;
    else if (group.status !== "Active") {
      const was = itemId ? await prisma.mItem.findUnique({ where: { id: itemId }, select: { mkl_hpp_group_id: true } }) : null;
      if (was?.mkl_hpp_group_id !== groupId) errors.mkl_hpp_group_id = "Kelompok HPP Makloon ini sudah nonaktif.";
    }
  }
  return errors;
}

/** The Timbangan an Item form submits (P321): none, or one row on a Barang with Kelola Stok. */
export function checkItemWeighting(values: Record<string, unknown>): { errors: Record<string, string>; clean: { item_weight: string; receiving_tolerance: string } | null } {
  const list = parseList<Partial<WeightingDraft>>(values[WEIGHTING_KEY]);
  if (list === null || list.length > 1) return { errors: { [WEIGHTING_KEY]: "Data timbangan tidak terbaca." }, clean: null };
  const w = list[0];
  if (!w) return { errors: {}, clean: null };
  const stocked = values.item_type === "Barang" && (values.track_stock === true || values.track_stock === "true");
  const problem = stocked ? Object.values(weightingErrors(w))[0] : "Hanya Barang dengan Kelola Stok yang ditimbang.";
  if (problem) return { errors: { [WEIGHTING_KEY]: problem }, clean: null };
  return { errors: {}, clean: { item_weight: String(w.itemWeight).trim(), receiving_tolerance: String(w.tolerance ?? "").trim() || "0" } };
}

// ------------------------------------------------------------------- writes

export async function writeItemWeighting(
  tx: Prisma.TransactionClient,
  itemId: number,
  clean: { item_weight: string; receiving_tolerance: string } | null,
  actorId: number
): Promise<void> {
  if (!clean) await tx.mItemWeighting.deleteMany({ where: { item_id: itemId } });
  else await tx.mItemWeighting.upsert({ where: { item_id: itemId }, update: { ...clean, updated_by: actorId }, create: { ...clean, item_id: itemId, created_by: actorId } });
}

/**
 * Makes the Item's conversions exactly what was submitted: updates the rows
 * it kept, adds the new ones, removes the ones taken out. Nothing refers to a
 * conversion yet; a document line will keep its own unit and factor.
 */
export async function writeItemCollections(
  tx: Prisma.TransactionClient,
  itemId: number,
  clean: ItemCollections,
  actorId: number
): Promise<void> {
  const current = new Map(
    (
      await tx.mItemUom.findMany({ where: { item_id: itemId }, select: { id: true, uom_id: true } })
    ).map((r) => [r.id, r.uom_id])
  );

  // A kept row whose unit is unchanged is updated in place. A row whose unit
  // changed is replaced: (item, unit) is unique, and two rows trading units
  // would collide half-way through an in-place update.
  const inPlace = new Set(
    clean.uoms.flatMap((u) => (u.id && current.get(u.id) === u.uomId ? [u.id] : []))
  );
  await tx.mItemUom.deleteMany({ where: { item_id: itemId, id: { notIn: [...inPlace] } } });

  for (const [order, u] of clean.uoms.entries()) {
    const data = { uom_id: u.uomId, factor: u.factor, sort_order: order };
    if (u.id && inPlace.has(u.id)) {
      await tx.mItemUom.update({ where: { id: u.id }, data: { ...data, updated_by: actorId } });
    } else {
      await tx.mItemUom.create({ data: { ...data, item_id: itemId, created_by: actorId } });
    }
  }
}
