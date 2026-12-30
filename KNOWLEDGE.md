# Knowledge Base Adoption — ERP

What this project takes from the central knowledge base
(`D:\Claude Code\Knowledge-Base`), at which version, and with which choices.
The protocol is `PROTOCOL.md` there. Check this file with:

```bash
node "D:/Claude Code/Knowledge-Base/tools/kb-check.mjs" ERP-Project
```

## Adopted concepts

**Choice** is one of:
- `core`;
- `variant`, for a `~variant` row;
- `reference`;
- the options picked, as `name=value; name=value`.

**Local copy** is a path relative to this folder, or `—`. Adopted copies
live in `knowledge/`; `Initialization/` keeps the frozen originals. Put `pinned: <why>`
in **Note** to stay on an older version on purpose.

| Concept | Version | Choice | Local copy | Note |
| --- | --- | --- | --- | --- |
| foundations/working-method | 1.0 | guideline-file=named-import | — | Claude-ERP.md §1–§19 |
| foundations/document-lifecycle | 1.0 | core | — | §2, §9. pinned: 2.0 renames the dates to `accounting_date` / `posted_at` on every posted row; ±100 models here, to be done outside the production build |
| engineering/app-architecture | 1.2 | tenancy=one-company | — | §3, P9; P94, P100, P106 harvested |
| engineering/code-conventions | 2.1 | core | — | §4, §7; P102 harvested |
| engineering/data-conventions | 1.1 | doc-numbering=prefix-yyyy-mm-seq | — | §9, P15; P109 harvested |
| engineering/security-rbac | 1.0 | core | — | §11. pinned: 2.0 moves identity to one OIDC provider, which waits for the Portal |
| accounting/books-and-posting | 3.2 | core | — | P25 → P71; positions kept by accounting/open-items. §6 reconcile command built: `db:reconcile` / `db:neon-reconcile`. 3.0 §1.3 is P213; 3.1 §3.4 is P221 |
| accounting/chart-of-accounts | 1.1 | control-account=user-set | — | P14, P16 |
| accounting/fiscal-periods-and-statements | 2.0 | core | — | P23, P27, P35; P222 harvested |
| accounting/multi-currency | 1.1 | core | knowledge/multi_currency_concept.md | P13, P37 (moving average = core pool) |
| accounting/open-items | 2.3 | settlement=in-posting | knowledge/ar_ap_open_item_concept.md | P71–P74, P96; main path since 2.2 (R4); 2.3 is P330, P332 |
| accounting/tax-indonesia | 3.0 | settlement-ppn=full-less-advance | knowledge/tax_concept.md | **Living copy**: ERP edits it first, then harvests. P113: full PPN less the advances' PPN, assuming 12 % and 11/12 do not change (refused if they differ); P118: the advance's PPN recalculated by the chain |
| sales/order-to-cash | 4.0 | core | — | Reference implementation: Sales-Process-Concept.md; P93–P99, P107, P112, P117, P137–P143 harvested. 4.0 is P413, the clearing account is built (P419); the return decision waits for `Sales-Return-Decision-Plan.md` steps 16–18 |
| inventory/stock-books | 1.0 | core | — | P95, P114, P120, P135, P136 |
| purchasing/procure-to-pay | 1.0 | core | — | Reference implementation: Purchasing-Concept.md; P121–P129 |
| ui/design-convention | 2.0 | form-layout=header-tabs | knowledge/design-convention.md | P3, P38; 2.0 is P308 |
| ui/benchmark-study | 1.0 | reference | knowledge/Core_UI_Reference.md | |

## Local exceptions

Project rules that knowingly depart from an adopted concept for this project
only (PROTOCOL §4, answer D).

| Concept | Rule departed from | Project decision | Why |
| --- | --- | --- | --- |
| engineering/data-conventions | `doc-numbering=prefix-yyyy-mm-seq`: a series per prefix per month, for every document and journal | P216: production documents tied to a unit are numbered daily per unit, e.g. `BSTB_UGH_190526_00001`, `NG_UGH_180526_00001`; every other document and journal stays on the choice | The user's answer D, 04/11/2026: follows the numbering in Walet's production simulation |
| ui/design-convention | §3.2 Topbar: "Show which app this is and give access to the user's account. Nothing else goes here." | P259: a user holding both applications (ERP and Produksi, P254) has a *Pilih aplikasi* icon beside the brand block, leading to `/apps` | The user's answer D, 11/11/2026: tried here first; to be proposed for every project once it proves itself (Harvest queue) |
| ui/design-convention | §9.1 Post confirmation states the journal it will write | P275: Produksi screens show no prices (except the three Laporan Nilai of finance, P436) and no journal in the Post confirmation; the journal and values are read in the ERP application | The user's answer D, 17/11/2026 (decided 13/11/2026 for the simulation): the shop-floor operator needs grams and counts, not money; ERP screens keep §9.1 |
| ui/design-convention | §3.3–§3.6 rail, submenu and page header; §9 no side panel; §10.4 every icon through the icon component | P313: the Database application has no rail and no page header, a foldable searchable tree in the submenu, an inspector panel beside the canvas, and an SVG diagram canvas | The user's answer D, 23/11/2026: a schema viewer is a special case, not a list, form or report; it keeps the tokens, classes and shared controls wherever they fit |
| inventory/stock-books | §2.3 "An issue of q releases round(V × q ÷ Q)" | Makloon M18 (`docs/makloon/Makloon-Akhir-Bulan.md`, not yet built): an Item marked *Barang Jadi Makloon* leaves stock at value 0 during the month, so its Delivery Note writes no journal even when the pool holds value; the month-end close revalues each item's pool by the period's production cost and releases round(V available × q sold ÷ Q available) as HPP, average per item | The user's answer D, 07/12/2026, after consulting the company's accountant: makloon cost is only known at month end, so HPP is taken once from the average that includes it (periodic weighted average). P399 widened it to every finished good; cancelled by P413 (23/12/2026), so it holds for a *Barang Jadi Makloon* only, which also skips the clearing accounts of `sales/order-to-cash` 4.0 |
| inventory/stock-books | §5.3 "Quantities of different items are never added up." | P326: in the Produksi reports a Unit adds its goods up within one unit of measure, per Unit, per stage and for a document's susut; the warehouse reports never do | Grading turns one item into several, so what a document lost can only be said across items (the user, 25/11/2026) |
| inventory/stock-books | *Value* has one pool per item across the company (one valuation area) | P417 (agreed, set aside by P423, not built): goods in quarantine leave the item's pool and keep their value per bucket, and come back to the warehouse at it | The user's answer D, 23/12/2026: a replacement may arrive while the returned goods are still held, so their value must be their own; tried here before it is proposed for every project |

## Harvest queue

Project decisions that look reusable and are waiting to be folded into the KB
(PROTOCOL §3).

| Project decision | Target concept | Proposed change | Status |
| --- | --- | --- | --- |
| P233 | `accounting/open-items` | Report receivable and advance as two books, each signed on its own movement, with a balance report per partner listing each item's source and progress | Offered |
| P320 | `engineering/data-conventions` | A document line bought in another unit keeps two quantities side by side: commercial (price, fulfilment, billing) and base (stock), with the factor frozen on the line; never a price per base unit; the last receipt takes the rest of both | Offered |
| P338 | `purchasing/procure-to-pay` §4 | Lots are typed in the unit bought, so a lot matches the order and the supplier's delivery note; each lot's stock quantity is the line's base quantity shared cumulatively by lot quantity, never typed and never by the unit factor | Offered |
| P367 | `ui/design-convention` | A new pattern, the *Alur Proses* panel: for one object whose contents move through ordered stages worked one at a time, the stages down a left card (names and a count only, a group holding its steps and never chosen, folding to 64 px) beside the chosen stage's table — instead of tabs (the user's answer B, 03/12/2026; `docs/produksi/Workspace-Alur-Proses-Plan.md` §6.2) | Offered |
| P245, P254, P259 | `ui/design-convention` (and `engineering/security-rbac`) | Several applications behind one sign-in: a picker after login, a derived app access (no app table), one shell per application with modules on its rail, and the *Pilih aplikasi* icon in the topbar — offered once it has been used in ERP for a while (the user, 11/11/2026) | Waiting |
| P418 | `sales/order-to-cash` §5 rule 7 | A third result of a return decision beside money and goods: the claim is refused and the same goods are sent back, only from the lots that return brought in, in any stock status, booked as a replacement | Offered |

Processed 23/12/2026: P413 → `sales/order-to-cash` 4.0 (deviation check, the user's answer B).

Processed 04/11/2026: P106 → `engineering/app-architecture` 1.2; P109 →
`engineering/data-conventions` 1.1; P110, P223 → `accounting/books-and-posting`
3.2; P116, P117 → `accounting/open-items` 2.1; P330, P332 → `accounting/open-items` 2.3 (25/11/2026); P107, P112, P117, P137, P141,
P143 → `sales/order-to-cash` 3.0; P121, P122 → `accounting/tax-indonesia` 2.3; P302 → `accounting/tax-indonesia` 3.0 (22/11/2026);
P222 → `accounting/fiscal-periods-and-statements` 2.0; P95, P114, P120, P135,
P136 → `inventory/stock-books` 1.0; P121–P129 → `purchasing/procure-to-pay` 1.0.

Processed 04/10/2026: P93, P94, P97, P98, P99 → `sales/order-to-cash` 2.0;
P94, P100 → `engineering/app-architecture` 1.1 (stand-in module, `afterPost`
hook, delivered quantity on upstream lines); P102 → `engineering/code-conventions`
2.1. The P100 "tax identity copied" item was dropped: `tax_concept.md` §1.6
and §5.1 already say it.
