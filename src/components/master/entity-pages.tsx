import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icon";
import { AccountTree } from "@/components/master/account-tree";
import type { FormTab } from "@/components/ui/form-tabs";
import { FiscalPeriods } from "@/components/accounting/fiscal-periods";
import { FiscalYearActions } from "@/components/accounting/fiscal-year-actions";
import { CashBankBookCard } from "@/components/master/cash-bank-book-card";
import { EntityForm } from "@/components/master/entity-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { can as actorHas, requirePermission } from "@/lib/erp/auth";
import { abilitiesFor, entityPermissions } from "@/lib/erp/entity-access";
import { entityBySlug, type Entity } from "@/lib/erp/entities";
import {
  accountTree,
  checkAccountIsLeaf,
  columnRefOptions,
  computedValues,
  getRow,
  listRows,
  refOptions,
  type RefOption,
  type Row,
} from "@/lib/erp/records";
import { cashBankBookSummary } from "@/lib/erp/cash-bank";
import { partnerCollections } from "@/lib/erp/partner";
import { itemCollections, itemInUse } from "@/lib/erp/item";
import { locationTree, locationsOfWarehouse } from "@/lib/erp/warehouse";
import { LocationTree } from "@/components/master/location-tree";
import {
  rateCollections,
  bomCollections,
  routingCollections,
  unitCollections,
  routingCopy,
  routingsOfLine,
  unitOnRouting,
  unitsOfWorkstation,
} from "@/lib/erp/production-master";
import { itemUsedInProduction, routingInUse } from "@/lib/erp/production-ledger";
import { activeRateVersion } from "@/lib/erp/production-master";
import { RelatedRecordsCard } from "@/components/master/related-records-card";
import { connectParts } from "@/lib/erp/connect-master";
import { fiscalYearPeriods } from "@/lib/erp/fiscal";
import { fiscalPeriodAbilities } from "@/lib/erp/fiscal-workflow";
import { baseCurrencyId } from "@/lib/erp/system-settings";
import {
  fiscalYearAbilities,
  availableActions as availableFiscalActions,
  type FiscalYearStatus,
} from "@/lib/erp/fiscal-workflow";
import type { ActionTone } from "@/lib/erp/header-actions";
import { EntityList } from "@/components/master/entity-list";

/**
 * The four registry pages, written once and mounted under each module that owns
 * registry entities (`/master/[entity]`, `/accounting/[entity]`).
 *
 * The route's own module is passed in and checked: `/accounting/partner` is not
 * a second way into Partner, it is a 404. Without that, one entity would have
 * two URLs and two sets of breadcrumbs.
 */
/**
 * What an entity's `custom` tabs start with: a Partner's addresses and contact
 * persons, an Item's unit conversions, a Gudang's locations — read in the shape the form edits them.
 */
async function collectionsOf(
  entity: Entity,
  id: number | null
): Promise<Record<string, unknown[]> | undefined> {
  if (entity.key === "m_partner") {
    if (id == null) return { addresses: [], contacts: [] };
    return partnerCollections(id);
  }
  if (entity.key === "m_item") {
    if (id == null) return { uoms: [], weighting: [] };
    return itemCollections(id);
  }
  if (entity.key === "ref_unit") {
    if (id == null) return { unit_steps: [] };
    return unitCollections(id);
  }
  if (entity.key === "prd_routing") {
    if (id == null) return { steps: [] };
    return routingCollections(id);
  }
  if (entity.key === "prd_rate_version") {
    if (id == null) return { rates: [] };
    return rateCollections(id);
  }
  if (entity.key === "prd_bom") {
    if (id == null) return { components: [] };
    return bomCollections(id);
  }
  return undefined;
}

function resolve(moduleKey: string, slug: string): Entity {
  const entity = entityBySlug(slug, moduleKey);
  if (!entity) notFound();
  return entity;
}

export async function EntityListPage({
  module: moduleKey,
  slug,
}: {
  module: string;
  slug: string;
}) {
  const entity = resolve(moduleKey, slug);

  // Reading the list is its own permission, checked before a single row is read.
  const actor = await requirePermission(
    entityPermissions(entity.key).view,
    `/${entity.module}/${entity.slug}`
  );
  const can = abilitiesFor(entity.key, actor.permissions);

  if (entity.key === "ref_warehouse_location") {
    return <LocationTree entity={entity} warehouses={await locationTree()} can={can} />;
  }

  if (entity.view === "tree") {
    const tree = await accountTree();
    return (
      <AccountTree
        entity={entity}
        categories={tree.categories}
        accounts={tree.accounts}
        can={can}
      />
    );
  }

  const rows = await listRows(entity);
  const computed = await computedValues(entity, rows);
  // Columns can reference entities the form never edits, so top those up.
  const refs = await columnRefOptions(entity, await refOptions(entity));

  return (
    <EntityList
      entity={entity}
      rows={rows}
      refs={refs}
      computed={computed}
      can={can}
    />
  );
}

export async function EntityNewPage({
  module: moduleKey,
  slug,
  copyOf,
}: {
  module: string;
  slug: string;
  /** A routing to start from: a locked one changes by being copied (W35). */
  copyOf?: number;
}) {
  const entity = resolve(moduleKey, slug);

  const create = entityPermissions(entity.key).create;
  if (!create) notFound();
  const actor = await requirePermission(create, `/${entity.module}/${entity.slug}/new`);

  const refs = await refOptions(entity);
  const copy = entity.key === "prd_routing" && copyOf ? await routingCopy(copyOf) : null;

  return (
    <EntityForm
      entity={entity}
      mode="new"
      row={null}
      refs={refs}
      can={abilitiesFor(entity.key, actor.permissions)}
      defaults={{ base_currency: await baseCurrencyId(), ...(copy?.lineId ? { line_id: copy.lineId } : {}) }}
      collections={copy ? { steps: copy.steps } : await collectionsOf(entity, null)}
      saveConfirm={entity.key === "prd_rate_version" ? await rateSaveNote() : undefined}
    />
  );
}

export async function EntityDetailPage({
  module: moduleKey,
  slug,
  id,
}: {
  module: string;
  slug: string;
  id: string;
}) {
  const entity = resolve(moduleKey, slug);

  const actor = await requirePermission(
    entityPermissions(entity.key).view,
    `/${entity.module}/${entity.slug}/${id}`
  );

  const row = await getRow(entity, Number(id));
  if (!row) notFound();

  const refs = await refOptions(entity);

  // A Fiscal Year has a lifecycle rather than a status field: it is activated,
  // which is what generates its periods. Everything else here is registry-driven.
  const fiscalStatus = String(row.status ?? "Draft") as FiscalYearStatus;
  const fiscalCan = fiscalYearAbilities(actor.permissions);
  const canCreate = abilitiesFor(entity.key, actor.permissions).create;
  const headerActions =
    entity.key === "acc_fiscal_year" ? (
      <FiscalYearActions
        id={row.id}
        subject={`${row.year_label} – ${row.year_name}`}
        status={fiscalStatus}
        can={fiscalCan}
      />
    ) : entity.key === "prd_routing" && canCreate ? (
      <Link className="btn" href={`/${entity.module}/${entity.slug}/new?copy=${row.id}`}>
        <Icon name="copy" size={15} /> Salin
      </Link>
    ) : undefined;

  // A header carries one primary and it is the rightmost button. Activating a
  // Fiscal Year is the chief thing that screen is for, so where it is offered
  // Ubah steps down to neutral and sits to its left — the arrangement every
  // document uses for Ubah beside a lifecycle action. With nothing to activate, Ubah is the primary again.
  const editTone: ActionTone =
    entity.key === "acc_fiscal_year" &&
    availableFiscalActions(fiscalStatus, fiscalCan).length > 0
      ? "neutral"
      : "primary";

  const parentLock = await recordLock(entity, row);

  const collections = await collectionsOf(entity, row.id);
  const form = (extraTabs: FormTab[]) => (
    <EntityForm
      entity={entity}
      mode="view"
      row={row}
      refs={refs}
      can={abilitiesFor(entity.key, actor.permissions)}
      headerActions={headerActions}
      editTone={editTone}
      collections={collections}
      {...parentLock}
      extraTabs={extraTabs}
    />
  );

  // A Fiscal Year owns its twelve months, and they are visible nowhere else —
  // Fiscal Period has no menu and no form of its own.
  if (entity.key === "acc_fiscal_year") {
    const periods = await fiscalYearPeriods(row.id);
    return (
      <>
        {form([
          {
            key: "periods",
            label: "Fiscal Period",
            icon: "cal",
            count: periods.length,
            content: (
              <FiscalPeriods
                periods={periods}
                yearLabel={String(row.year_label ?? "")}
                yearStatus={String(row.status ?? "")}
                can={fiscalPeriodAbilities(actor.permissions)}
              />
            ),
          },
        ])}
        <RecordHistoryCard entityKey={entity.key} rowId={row.id} />
      </>
    );
  }

  return (
    <>
      {form(await relatedTabs(entity.key, row, refs))}
      {/* A copy keeps the id of its ERP master, so its history is the master's (P341). */}
      <RecordHistoryCard entityKey={entity.key.replace(/^connect_/, "")} rowId={row.id} />
    </>
  );
}

/** What other records or a book say about this one, as tabs beside the registry's own (P308). */
async function relatedTabs(key: string, row: Row, refs: Record<string, RefOption[]>): Promise<FormTab[]> {
  const parts = await connectParts(key, row.id);
  if (parts) {
    const t = CONNECT_PARTS[key];
    return [{ key: "parts", label: t.label, icon: t.icon, count: parts.length, content: <RelatedRecordsCard title={t.label} icon={t.icon} desc={t.desc} href={t.href} empty={t.empty} rows={parts} /> }];
  }
  switch (key) {
    case "ref_workstation": {
      const rows = await unitsOfWorkstation(row.id);
      return [
        {
          key: "units",
          label: "Unit Anggota",
          icon: "gear",
          count: rows.length,
          content: <RelatedRecordsCard title="Unit Anggota" icon="gear" desc="Unit di Workstation ini." href={(id) => `/master/unit/${id}`} empty="Belum ada unit di Workstation ini." rows={rows} />,
        },
      ];
    }
    case "ref_warehouse": {
      const rows = await locationsOfWarehouse(row.id);
      return [
        {
          key: "locations",
          label: "Lokasi",
          icon: "layers",
          count: rows.length,
          content: (
            <RelatedRecordsCard
              title="Lokasi"
              icon="layers"
              desc="Lokasi di dalam gudang ini. Diubah di menu Lokasi Gudang."
              href={(id) => `/master/warehouse-location/${id}`}
              empty="Gudang ini tanpa lokasi: stoknya dicatat per gudang saja."
              rows={rows}
            />
          ),
        },
      ];
    }
    case "prd_line": {
      const rows = await routingsOfLine(row.id);
      return [
        {
          key: "routings",
          label: "Routing",
          icon: "tree",
          count: rows.length,
          content: <RelatedRecordsCard title="Routing Milik Line" icon="tree" desc="Urutan unit yang boleh diikuti partai line ini." href={(id) => `/master/routing/${id}`} empty="Line ini belum punya routing." rows={rows} />,
        },
      ];
    }
    // A Cash & Bank resource is the one master with a book behind it, so its
    // detail says what that book adds up to and shows the way into it. The book
    // itself is a report, not a property of the master — see `CashBankBookCard`.
    case "m_cash_bank": {
      const summary = await cashBankBookSummary(row.id);
      return [
        {
          key: "book",
          label: "Buku Kas & Bank",
          icon: "book",
          content: (
            <CashBankBookCard
              cashBankId={row.id}
              balance={summary.balance}
              entries={summary.entries}
              lastEntryDate={summary.lastEntryDate}
              currencyLabel={refs.currency_id?.find((o) => o.id === row.currency_id)?.label ?? "IDR"}
              canViewReport={await actorHas("REPORT_CASH_BANK_LEDGER_VIEW")}
            />
          ),
        },
      ];
    }
    default:
      return [];
  }
}

/** What a Master ERP copy shows under it, and where a part opens (P341 C-7). */
const CONNECT_PARTS: Record<string, { label: string; icon: "tree" | "calc" | "box"; desc: string; empty: string; href?: (id: number) => string }> = {
  connect_ref_unit: { label: "Proses", icon: "tree", desc: "Pekerjaan di unit ini, berurutan.", empty: "Unit ini belum punya proses." },
  connect_prd_routing: { label: "Langkah", icon: "tree", desc: "Urutan unit yang diikuti partai.", empty: "Routing ini belum punya langkah.", href: (id) => `/production/unit/${id}` },
  connect_prd_rate_version: { label: "Rate per Unit", icon: "calc", desc: "Biaya per gram, dibebankan di proses terakhir unit.", empty: "Versi ini belum punya rate.", href: (id) => `/production/unit/${id}` },
  connect_prd_bom: { label: "Bahan Penolong", icon: "box", desc: "Bahan penolong per kotak, dipakai saat Tutup Kotak.", empty: "BoM ini tanpa bahan penolong.", href: (id) => `/production/item/${id}` },
};

export async function EntityEditPage({
  module: moduleKey,
  slug,
  id,
}: {
  module: string;
  slug: string;
  id: string;
}) {
  const entity = resolve(moduleKey, slug);

  const edit = entityPermissions(entity.key).edit;
  if (!edit) notFound();
  const actor = await requirePermission(edit, `/${entity.module}/${entity.slug}/${id}/edit`);

  const row = await getRow(entity, Number(id));
  if (!row) notFound();

  const refs = await refOptions(entity);

  return (
    <>
      <EntityForm
        entity={entity}
        mode="edit"
        row={row}
        refs={refs}
        can={abilitiesFor(entity.key, actor.permissions)}
        collections={await collectionsOf(entity, row.id)}
        {...(await recordLock(entity, row))}
      />
      <RecordHistoryCard entityKey={entity.key} rowId={row.id} />
    </>
  );
}

/** What a record cannot change any more, and why; decided per row, so not in the registry. */
async function recordLock(
  entity: Entity,
  row: { id: number }
): Promise<{ lockNote?: string; lockedTabs?: string[]; lockedFields?: string[] }> {
  if (entity.key === "prd_routing" && (await routingInUse(row.id))) {
    return {
      lockedTabs: ["steps"],
      lockNote: "Routing ini sudah dipakai partai, jadi langkahnya terkunci. Urutan baru berarti routing baru: pakai Salin.",
    };
  }
  if (entity.key === "ref_unit" && (await unitOnRouting(row.id))) {
    return { lockNote: "Unit ini ada di routing. Mengganti Workstation mengubah jalur keluar: Dokumen Push atau BSTB." };
  }
  if (entity.key === "m_item") {
    const [produced, used] = await Promise.all([itemUsedInProduction(row.id), itemInUse(row.id)]);
    return { lockedFields: [...(produced ? ["is_bjl"] : []), ...(used ? ["base_uom_id"] : [])] };
  }
  return accountParentLock(entity, row);
}

/** What saving a Standard Cost closes for good (W36). */
async function rateSaveNote(): Promise<string> {
  const active = await activeRateVersion();
  return active
    ? `Versi aktif ${active} akan ditutup permanen dan versi ini menggantikannya. Versi tidak dapat diubah setelah disimpan.`
    : "Versi ini menjadi versi aktif. Versi tidak dapat diubah setelah disimpan.";
}

/**
 * Why an account that has gained a sub-account no longer receives postings.
 *
 * There is no control to lock any more — whether an account may be posted to
 * is decided by the shape of the chart and by what reconciles against it, and
 * the form offers neither flag. What is left is the explanation, which still
 * has to be on the screen: the account simply stops appearing in every picker
 * that names somewhere money goes, and a reader who is not told why will go
 * looking for the setting that did it.
 *
 * Per-row rather than per-entity, which is why it cannot live in the registry:
 * `entities.ts` describes what an Account *is*, and this depends on what has
 * been created underneath this one.
 */
async function accountParentLock(
  entity: Entity,
  row: { id: number }
): Promise<{ lockNote?: string }> {
  if (entity.key !== "acc_account") return {};
  if (!(await checkAccountIsLeaf(row.id))) return {};
  return {
    lockNote:
      "Account ini memiliki sub-account, sehingga tidak lagi menerima posting: " +
      "saldonya adalah jumlah dari account di bawahnya. Hak posting tidak dapat " +
      "dikembalikan — posting dilakukan pada salah satu sub-accountnya.",
  };
}
