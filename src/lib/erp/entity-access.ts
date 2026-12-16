/**
 * Which permission each registry entity's operations require.
 *
 * The Master module is registry-driven, so its authorization is registry-driven
 * too: one map instead of a check written out in every page and action. Adding
 * an entity means adding its row here — the same shape as adding it to
 * `entities.ts`.
 *
 * Client-safe (no `server-only`, no database import): the list and form
 * components read the same map the Server Actions enforce, so a hidden button
 * and a rejected action can never disagree about which permission is at stake.
 */
import type { PermissionCode } from "./permissions";

export type EntityPermissions = {
  view: PermissionCode;
  /** Absent where the operation does not exist — a fiscal year has no toggle. */
  create?: PermissionCode;
  edit?: PermissionCode;
  activate?: PermissionCode;
  deactivate?: PermissionCode;
};

const ENTITY_PERMISSIONS: Record<string, EntityPermissions> = {
  m_partner: {
    view: "PARTNER_VIEW",
    create: "PARTNER_CREATE",
    edit: "PARTNER_EDIT",
    activate: "PARTNER_ACTIVATE",
    deactivate: "PARTNER_DEACTIVATE",
  },
  m_item: {
    view: "ITEM_VIEW",
    create: "ITEM_CREATE",
    edit: "ITEM_EDIT",
    activate: "ITEM_ACTIVATE",
    deactivate: "ITEM_DEACTIVATE",
  },
  m_cash_bank: {
    view: "CASH_BANK_VIEW",
    create: "CASH_BANK_CREATE",
    edit: "CASH_BANK_EDIT",
    activate: "CASH_BANK_ACTIVATE",
    deactivate: "CASH_BANK_DEACTIVATE",
  },
  ref_currency: {
    view: "CURRENCY_VIEW",
    create: "CURRENCY_CREATE",
    edit: "CURRENCY_EDIT",
    activate: "CURRENCY_ACTIVATE",
    deactivate: "CURRENCY_DEACTIVATE",
  },
  ref_exchange_rate: {
    view: "EXCHANGE_RATE_VIEW",
    create: "EXCHANGE_RATE_CREATE",
    edit: "EXCHANGE_RATE_EDIT",
    activate: "EXCHANGE_RATE_ACTIVATE",
    deactivate: "EXCHANGE_RATE_DEACTIVATE",
  },
  ref_uom: {
    view: "UOM_VIEW",
    create: "UOM_CREATE",
    edit: "UOM_EDIT",
    activate: "UOM_ACTIVATE",
    deactivate: "UOM_DEACTIVATE",
  },
  ref_payment_term: {
    view: "PAYMENT_TERM_VIEW",
    create: "PAYMENT_TERM_CREATE",
    edit: "PAYMENT_TERM_EDIT",
    activate: "PAYMENT_TERM_ACTIVATE",
    deactivate: "PAYMENT_TERM_DEACTIVATE",
  },
  ref_warehouse: {
    view: "WAREHOUSE_VIEW",
    create: "WAREHOUSE_CREATE",
    edit: "WAREHOUSE_EDIT",
    activate: "WAREHOUSE_ACTIVATE",
    deactivate: "WAREHOUSE_DEACTIVATE",
  },
  ref_warehouse_location: {
    view: "WAREHOUSE_LOCATION_VIEW",
    create: "WAREHOUSE_LOCATION_CREATE",
    edit: "WAREHOUSE_LOCATION_EDIT",
    activate: "WAREHOUSE_LOCATION_ACTIVATE",
    deactivate: "WAREHOUSE_LOCATION_DEACTIVATE",
  },
  ref_withholding_tax: {
    view: "WITHHOLDING_TAX_VIEW",
    create: "WITHHOLDING_TAX_CREATE",
    edit: "WITHHOLDING_TAX_EDIT",
    activate: "WITHHOLDING_TAX_ACTIVATE",
    deactivate: "WITHHOLDING_TAX_DEACTIVATE",
  },
  ref_charge_type: {
    view: "CHARGE_TYPE_VIEW",
    create: "CHARGE_TYPE_CREATE",
    edit: "CHARGE_TYPE_EDIT",
    activate: "CHARGE_TYPE_ACTIVATE",
    deactivate: "CHARGE_TYPE_DEACTIVATE",
  },
  ref_permit_type: {
    view: "PERMIT_TYPE_VIEW",
    create: "PERMIT_TYPE_CREATE",
    edit: "PERMIT_TYPE_EDIT",
    activate: "PERMIT_TYPE_ACTIVATE",
    deactivate: "PERMIT_TYPE_DEACTIVATE",
  },
  ref_unit: {
    view: "UNIT_VIEW",
    create: "UNIT_CREATE",
    edit: "UNIT_EDIT",
    activate: "UNIT_ACTIVATE",
    deactivate: "UNIT_DEACTIVATE",
  },
  ref_workstation: {
    view: "WORKSTATION_VIEW",
    create: "WORKSTATION_CREATE",
    edit: "WORKSTATION_EDIT",
    activate: "WORKSTATION_ACTIVATE",
    deactivate: "WORKSTATION_DEACTIVATE",
  },
  prd_line: {
    view: "LINE_VIEW",
    create: "LINE_CREATE",
    edit: "LINE_EDIT",
    activate: "LINE_ACTIVATE",
    deactivate: "LINE_DEACTIVATE",
  },
  prd_routing: {
    view: "ROUTING_VIEW",
    create: "ROUTING_CREATE",
    edit: "ROUTING_EDIT",
    activate: "ROUTING_ACTIVATE",
    deactivate: "ROUTING_DEACTIVATE",
  },
  prd_rate_version: {
    view: "RATE_VERSION_VIEW",
    create: "RATE_VERSION_CREATE",
  },
  m_employee: {
    view: "EMPLOYEE_VIEW",
    create: "EMPLOYEE_CREATE",
    edit: "EMPLOYEE_EDIT",
    activate: "EMPLOYEE_ACTIVATE",
    deactivate: "EMPLOYEE_DEACTIVATE",
  },
  acc_cost_type: {
    view: "COST_TYPE_VIEW",
    create: "COST_TYPE_CREATE",
    edit: "COST_TYPE_EDIT",
    activate: "COST_TYPE_ACTIVATE",
    deactivate: "COST_TYPE_DEACTIVATE",
  },
  mkl_hpp_group: {
    view: "MAKLOON_HPP_GROUP_VIEW",
    create: "MAKLOON_HPP_GROUP_CREATE",
    edit: "MAKLOON_HPP_GROUP_EDIT",
    activate: "MAKLOON_HPP_GROUP_ACTIVATE",
    deactivate: "MAKLOON_HPP_GROUP_DEACTIVATE",
  },
  mkl_cost_type: {
    view: "MAKLOON_COST_TYPE_VIEW",
    create: "MAKLOON_COST_TYPE_CREATE",
    edit: "MAKLOON_COST_TYPE_EDIT",
    activate: "MAKLOON_COST_TYPE_ACTIVATE",
    deactivate: "MAKLOON_COST_TYPE_DEACTIVATE",
  },
  sys_partner_category: {
    view: "PARTNER_CATEGORY_VIEW",
    create: "PARTNER_CATEGORY_CREATE",
    edit: "PARTNER_CATEGORY_EDIT",
    activate: "PARTNER_CATEGORY_ACTIVATE",
    deactivate: "PARTNER_CATEGORY_DEACTIVATE",
  },
  acc_account: {
    view: "ACCOUNT_VIEW",
    create: "ACCOUNT_CREATE",
    edit: "ACCOUNT_EDIT",
    activate: "ACCOUNT_ACTIVATE",
    deactivate: "ACCOUNT_DEACTIVATE",
  },
  // The fiscal calendar has no activate/deactivate: a fiscal record moves
  // Draft -> Open -> Closed through its own lifecycle rather than a toggle.
  // Fiscal Period has no row because it has no screen: periods are generated
  // when a Fiscal Year is opened and read from inside it, so the year's
  // permissions are the only ones at stake.
  acc_fiscal_year: {
    view: "FISCAL_YEAR_VIEW",
    create: "FISCAL_YEAR_CREATE",
    edit: "FISCAL_YEAR_EDIT",
  },
  // Master ERP in Produksi (P341 C-7): view only, kept by its ERP menu.
  connect_m_item: { view: "PRD_ITEM_VIEW" },
  connect_ref_uom: { view: "PRD_UOM_VIEW" },
  connect_ref_warehouse: { view: "PRD_WAREHOUSE_VIEW" },
  connect_ref_workstation: { view: "PRD_WORKSTATION_VIEW" },
  connect_ref_unit: { view: "PRD_UNIT_VIEW" },
  connect_prd_line: { view: "PRD_LINE_VIEW" },
  connect_prd_routing: { view: "PRD_ROUTING_VIEW" },
  connect_prd_rate_version: { view: "PRD_RATE_VERSION_VIEW" },
};

/**
 * Throws rather than returning a default, so an entity added to the registry
 * without a permission row fails loudly instead of silently becoming open.
 */
export function entityPermissions(entityKey: string): EntityPermissions {
  const perms = ENTITY_PERMISSIONS[entityKey];
  if (!perms) {
    throw new Error(`No permissions declared for entity: ${entityKey}`);
  }
  return perms;
}

export function hasEntityPermissions(entityKey: string): boolean {
  return entityKey in ENTITY_PERMISSIONS;
}

/** What the current user may do with one entity — passed into the client. */
export type EntityAbilities = {
  create: boolean;
  edit: boolean;
  activate: boolean;
  deactivate: boolean;
};

export function abilitiesFor(
  entityKey: string,
  permissions: Iterable<string>
): EntityAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  const perms = entityPermissions(entityKey);
  const has = (code?: PermissionCode) => Boolean(code && held.has(code));
  return {
    create: has(perms.create),
    edit: has(perms.edit),
    activate: has(perms.activate),
    deactivate: has(perms.deactivate),
  };
}
