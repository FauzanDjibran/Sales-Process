/**
 * What an audit row *means*, in the UI's language.
 *
 * `audit_log.action` is the coarse verb — TAMBAH, UPDATE, HAPUS — and it cannot
 * answer the question a record's history is opened for. Submitting, approving,
 * rejecting, posting and confirming are all writes, so all five read as UPDATE:
 * a document's history would print "Diubah · Diubah · Diubah" and say nothing
 * about who posted it or when. `audit_log.event` carries the
 * specific step, and this file is where a step becomes a sentence.
 *
 * **The label is not stored.** Each lifecycle event resolves through the
 * workflow table that already owns it — `JOURNAL_TRANSITIONS`,
 * `FISCAL_YEAR_TRANSITIONS` — so the word a button
 * says and the word its history entry says are the same string, and adding a
 * transition is a row in one table rather than a row in one table plus a label
 * here plus a migration.
 *
 * Client-safe on purpose — no `server-only`, no database import — because the
 * panel that renders a history is a client component, the same way every
 * workflow table it reads is.
 */
import type { IconName } from "@/components/icon";
import { FISCAL_PERIOD_TRANSITIONS, FISCAL_YEAR_TRANSITIONS } from "./fiscal-workflow";
import type { ActionTone } from "./header-actions";
import { JOURNAL_TRANSITIONS } from "./journal-workflow";
import { SALES_ADVANCE_TRANSITIONS } from "./ar-advance-workflow";
import { PURCHASE_ADVANCE_TRANSITIONS } from "./ap-advance-workflow";
import { CUSTOMER_ORDER_TRANSITIONS } from "./customer-order-workflow";
import { PERMIT_REQUEST_TRANSITIONS } from "./permit-request-workflow";
import { PERMIT_REALIZATION_TRANSITIONS } from "./permit-realization-workflow";
import { SALES_ORDER_TRANSITIONS } from "./sales-order-workflow";
import { DELIVERY_ORDER_TRANSITIONS } from "./delivery-order-workflow";
import { SALES_RETURN_TRANSITIONS } from "./sales-return-workflow";
import { RETURN_DECISION_TRANSITIONS } from "./return-decision-workflow";
import { PURCHASE_RETURN_TRANSITIONS } from "./purchase-return-workflow";
import { CREDIT_NOTE_TRANSITIONS } from "./ar-credit-note-workflow";
import { PURCHASE_CREDIT_NOTE_TRANSITIONS } from "./ap-credit-note-workflow";
import { CREDIT_APPLICATION_TRANSITIONS, PURCHASE_CREDIT_APPLICATION_TRANSITIONS } from "./ar-credit-application-workflow";
import { DELIVERY_NOTE_TRANSITIONS } from "./delivery-note-workflow";
import { RECEIPT_NOTE_TRANSITIONS } from "./receipt-note-workflow";
import { COST_BILL_TRANSITIONS } from "./production-cost-bill-workflow";
import { MAKLOON_DOC, type MakloonDocKind } from "./makloon-doc-workflow";
import { CASH_TRANSFER_TRANSITIONS } from "./cash-transfer-workflow";
import { STOCK_ADJUSTMENT_TRANSITIONS } from "./stock-adjustment-workflow";
import { QC_INSPECTION_TRANSITIONS } from "./qc-inspection-workflow";
import { STOCK_REVALUATION_TRANSITIONS } from "./stock-revaluation-workflow";
import { STOCK_ISSUE_TRANSITIONS } from "./stock-issue-workflow";
import { STOCK_TRANSFER_RECEIPT_TRANSITIONS, STOCK_TRANSFER_TRANSITIONS } from "./stock-transfer-workflow";
import { GRADING_WORKFLOW, MIXING_WORKFLOW, PACKING_WORKFLOW, QC_CHECK_WORKFLOW, ASSIGN_WORKFLOW } from "./production-execution-workflow";
import { PURCHASE_INVOICE_TRANSITIONS } from "./ap-invoice-workflow";
import { PURCHASE_REQUEST_TRANSITIONS } from "./purchase-request-workflow";
import { PURCHASE_ORDER_TRANSITIONS } from "./purchase-order-workflow";
import { INVOICE_TRANSITIONS } from "./ar-invoice-workflow";
import { CASH_RECEIPT_TRANSITIONS } from "./cash-bank-tx-workflow";

/** How an entry is drawn: its words, its icon, and its weight. */
export type AuditEventLabel = {
  /** "Disetujui", "Diposting" — past tense, because it has already happened. */
  label: string;
  icon: IconName;
  tone: ActionTone;
  /**
   * True where the event was a consequence rather than a decision — a Fiscal
   * Year reading Closed because its closing ran. The panel says so,
   * because attributing it to the person who posted would misread the trace.
   */
  systemDriven?: boolean;
};

/**
 * The events every record shares, whatever kind of record it is.
 *
 * `create` and `update` are what `action` alone already said; they are named
 * here so that one vocabulary covers the whole panel and the renderer never
 * has to fall back to reading `action` for some rows and `event` for others.
 */
const COMMON: Record<string, AuditEventLabel> = {
  create: { label: "Dibuat", icon: "plus", tone: "neutral" },
  update: { label: "Diubah", icon: "pen", tone: "neutral" },
  activate: { label: "Diaktifkan", icon: "check", tone: "primary" },
  deactivate: { label: "Dinonaktifkan", icon: "block", tone: "danger" },
};

/**
 * Turning a workflow table into history labels.
 *
 * A transition's `label` is an imperative — "Setujui", "Ajukan", "Post" —
 * because it is written on a button the reader is about to press. A history
 * entry is the opposite: it reports something already done. Rather than derive
 * one from the other by string surgery, each is named, and the transition table
 * still owns the `icon` and the `tone` so a step drawn as danger on a button is
 * drawn as danger in the trace.
 */
function fromTransition(
  source: { icon: IconName; tone: ActionTone },
  label: string
): AuditEventLabel {
  return { label, icon: source.icon, tone: source.tone };
}

/**
 * Journal: written by a posting, or typed and then posted.
 *
 * `create` reads as "dibuat" either way, because it is: an automatic journal is
 * created already posted, and a manual one is created as a draft. The `post`
 * row is what separates the two histories — an automatic journal never has one,
 * and a manual journal's is the moment it became accounting.
 */
const JOURNAL_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Journal dibuat", icon: "book", tone: "neutral" },
  post: fromTransition(JOURNAL_TRANSITIONS.post, "Diposting"),
  cancel: fromTransition(JOURNAL_TRANSITIONS.cancel, "Dibatalkan"),
};

/**
 * PO Customer: Draft → Diajukan → Open → Ditutup, or Dibatalkan / Ditolak
 * (P63). `confirm` is the step orders took before P63, kept so their history
 * still reads.
 */
const CUSTOMER_ORDER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "PO Customer dibuat", icon: "clip", tone: "neutral" },
  confirm: { label: "Dikonfirmasi", icon: "check", tone: "primary" },
  submit: fromTransition(CUSTOMER_ORDER_TRANSITIONS.submit, "Diajukan"),
  approve: fromTransition(CUSTOMER_ORDER_TRANSITIONS.approve, "Disetujui"),
  reject: fromTransition(CUSTOMER_ORDER_TRANSITIONS.reject, "Ditolak"),
  cancel: fromTransition(CUSTOMER_ORDER_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(CUSTOMER_ORDER_TRANSITIONS.close, "Ditutup"),
  fulfil: { label: "Ditutup — seluruhnya terkirim", icon: "truck", tone: "primary", systemDriven: true },
};

/** Pengajuan Perizinan: Draft → Diajukan → Open → Ditutup (P137, P397). The realisation events are of documents before P397. */
const PERMIT_REQUEST_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Pengajuan Perizinan dibuat", icon: "clip", tone: "neutral" },
  submit: fromTransition(PERMIT_REQUEST_TRANSITIONS.submit, "Diajukan"),
  approve: fromTransition(PERMIT_REQUEST_TRANSITIONS.approve, "Disetujui"),
  reject: fromTransition(PERMIT_REQUEST_TRANSITIONS.reject, "Ditolak"),
  cancel: fromTransition(PERMIT_REQUEST_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(PERMIT_REQUEST_TRANSITIONS.close, "Ditutup"),
  realization: { label: "Realisasi dicatat", icon: "pen", tone: "neutral" },
  realize: { label: "Direalisasi", icon: "check", tone: "primary" },
  invoiced: { label: "Selesai — realisasi ditagih", icon: "file", tone: "primary", systemDriven: true },
  fulfil: { label: "Ditutup — seluruhnya terealisasi dan tertagih", icon: "lock", tone: "primary", systemDriven: true },
};

/** Realisasi Perizinan: Draft → Diterbitkan, or Dibatalkan (P397). */
const PERMIT_REALIZATION_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Realisasi Perizinan dibuat", icon: "clip", tone: "neutral" },
  issue: fromTransition(PERMIT_REALIZATION_TRANSITIONS.issue, "Diterbitkan"),
  cancel: fromTransition(PERMIT_REALIZATION_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Sales Order: Draft → Diajukan → Pra-SO → Open → Ditutup, or Dibatalkan / Ditolak (P79). */
const SALES_ORDER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Sales Order dibuat", icon: "cal", tone: "neutral" },
  submit: fromTransition(SALES_ORDER_TRANSITIONS.submit, "Diajukan"),
  approve: fromTransition(SALES_ORDER_TRANSITIONS.approve, "Disetujui — Pra-SO"),
  reject: fromTransition(SALES_ORDER_TRANSITIONS.reject, "Ditolak"),
  confirm: fromTransition(SALES_ORDER_TRANSITIONS.confirm, "Dikonfirmasi — Open"),
  cancel: fromTransition(SALES_ORDER_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(SALES_ORDER_TRANSITIONS.close, "Ditutup"),
  fulfil: { label: "Ditutup — seluruhnya terkirim", icon: "truck", tone: "primary", systemDriven: true },
};

/** Delivery Order: Draft → Diterbitkan → Ditutup, or Dibatalkan (P93). */
const DELIVERY_ORDER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Delivery Order dibuat", icon: "truck", tone: "neutral" },
  issue: fromTransition(DELIVERY_ORDER_TRANSITIONS.issue, "Diterbitkan"),
  cancel: fromTransition(DELIVERY_ORDER_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(DELIVERY_ORDER_TRANSITIONS.close, "Ditutup"),
  fulfil: { label: "Ditutup — seluruhnya terkirim", icon: "truck", tone: "primary", systemDriven: true },
};

/** Sales Return: Draft → Diajukan → Open → Ditutup, or Ditolak / Dibatalkan (P287). */
const SALES_RETURN_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Sales Return dibuat", icon: "box", tone: "neutral" },
  submit: fromTransition(SALES_RETURN_TRANSITIONS.submit, "Diajukan"),
  approve: fromTransition(SALES_RETURN_TRANSITIONS.approve, "Disetujui — Open"),
  reject: fromTransition(SALES_RETURN_TRANSITIONS.reject, "Ditolak"),
  cancel: fromTransition(SALES_RETURN_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(SALES_RETURN_TRANSITIONS.close, "Ditutup"),
  fulfil: { label: "Ditutup — seluruhnya diterima", icon: "box", tone: "primary", systemDriven: true },
};

/** Keputusan Retur: the Sales Return's lifecycle (P413). */
const RETURN_DECISION_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Keputusan Retur dibuat", icon: "clip", tone: "neutral" },
  submit: fromTransition(RETURN_DECISION_TRANSITIONS.submit, "Diajukan"),
  approve: fromTransition(RETURN_DECISION_TRANSITIONS.approve, "Disetujui — Open"),
  reject: fromTransition(RETURN_DECISION_TRANSITIONS.reject, "Ditolak"),
  cancel: fromTransition(RETURN_DECISION_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(RETURN_DECISION_TRANSITIONS.close, "Ditutup"),
  fulfil: { label: "Ditutup — seluruhnya dijalankan", icon: "check", tone: "primary", systemDriven: true },
};

/** Purchase Return: the same lifecycle as the Sales Return's (P383). */
const PURCHASE_RETURN_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Purchase Return dibuat", icon: "box", tone: "neutral" },
  submit: fromTransition(PURCHASE_RETURN_TRANSITIONS.submit, "Diajukan"),
  approve: fromTransition(PURCHASE_RETURN_TRANSITIONS.approve, "Disetujui — Open"),
  reject: fromTransition(PURCHASE_RETURN_TRANSITIONS.reject, "Ditolak"),
  cancel: fromTransition(PURCHASE_RETURN_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(PURCHASE_RETURN_TRANSITIONS.close, "Ditutup"),
  fulfil: { label: "Ditutup — seluruhnya dikirim", icon: "box", tone: "primary", systemDriven: true },
};

/** Purchase Request: Draft → Open → Ditutup, or Dibatalkan (P123). */
const PURCHASE_REQUEST_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Purchase Request dibuat", icon: "clip", tone: "neutral" },
  submit: fromTransition(PURCHASE_REQUEST_TRANSITIONS.submit, "Diajukan — Open"),
  cancel: fromTransition(PURCHASE_REQUEST_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(PURCHASE_REQUEST_TRANSITIONS.close, "Ditutup"),
  fulfil: { label: "Ditutup — seluruhnya dipesan", icon: "clip", tone: "primary", systemDriven: true },
  reopen: { label: "Dibuka kembali — pesanan dikembalikan", icon: "clip", tone: "neutral", systemDriven: true },
};

/** Purchase Order: Draft → Diajukan → Open → Ditutup, or Dibatalkan / Ditolak (P124). */
const PURCHASE_ORDER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Purchase Order dibuat", icon: "clip", tone: "neutral" },
  submit: fromTransition(PURCHASE_ORDER_TRANSITIONS.submit, "Diajukan"),
  approve: fromTransition(PURCHASE_ORDER_TRANSITIONS.approve, "Disetujui"),
  reject: fromTransition(PURCHASE_ORDER_TRANSITIONS.reject, "Ditolak"),
  cancel: fromTransition(PURCHASE_ORDER_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(PURCHASE_ORDER_TRANSITIONS.close, "Ditutup"),
  fulfil: { label: "Ditutup — seluruhnya diterima", icon: "box", tone: "primary", systemDriven: true },
};

/** Delivery Note: Draft → Diposting, or Dibatalkan (C28). */
const DELIVERY_NOTE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Delivery Note dibuat", icon: "truck", tone: "neutral" },
  post: fromTransition(DELIVERY_NOTE_TRANSITIONS.post, "Diposting — barang keluar"),
  cancel: fromTransition(DELIVERY_NOTE_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Receipt Note: Draft → Posted, or Dibatalkan (P125). */
/** Tagihan Biaya: Draft → Posted, or Dibatalkan (R9). */
const COST_BILL_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Tagihan Biaya dibuat", icon: "file", tone: "neutral" },
  post: fromTransition(COST_BILL_TRANSITIONS.post, "Diposting — biaya dicatat"),
  cancel: fromTransition(COST_BILL_TRANSITIONS.cancel, "Dibatalkan"),
};

const CASH_TRANSFER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Transfer dibuat", icon: "file", tone: "neutral" },
  post: fromTransition(CASH_TRANSFER_TRANSITIONS.post, "Diposting — dana dipindahkan"),
  cancel: fromTransition(CASH_TRANSFER_TRANSITIONS.cancel, "Dibatalkan"),
};

const GRADING_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "No. Grading dibuat", icon: "layers", tone: "neutral" },
  post: fromTransition(GRADING_WORKFLOW.transitions.post, "Diposting — output menjadi No. Stok baru"),
  cancel: fromTransition(GRADING_WORKFLOW.transitions.cancel, "Dibatalkan"),
};

const ASSIGN_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Assign dibuat", icon: "check", tone: "neutral" },
  post: fromTransition(ASSIGN_WORKFLOW.transitions.post, "Diposting — biaya unit masuk"),
  cancel: fromTransition(ASSIGN_WORKFLOW.transitions.cancel, "Dibatalkan"),
};

/** Push and BSTB: sent in one step, a BSTB received later. */
const SPREAD_PLAN_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Planning dibuat", icon: "cal", tone: "neutral" },
  release: { label: "Dirilis — perintahnya terkunci", icon: "send", tone: "neutral" },
  add: { label: "Perintah ditambahkan", icon: "plus", tone: "neutral" },
  close: { label: "Satu perintah ditutup", icon: "lock", tone: "neutral" },
  analysis: { label: "Analisa dan Solusi diisi", icon: "pen", tone: "neutral" },
  cancel: { label: "Dibatalkan", icon: "block", tone: "danger" },
};

const LINE_TRANSFER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Dikirim — langsung masuk Persiapan line tujuan", icon: "truck", tone: "neutral" },
  send: { label: "Dikirim — barang Dalam Perjalanan", icon: "truck", tone: "neutral" },
  receive: { label: "Diterima unit pertama line tujuan", icon: "check", tone: "neutral" },
};

const TRANSFER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Push diposting", icon: "truck", tone: "neutral" },
  send: { label: "BSTB diajukan — barang Dalam Perjalanan", icon: "truck", tone: "neutral" },
  receive: { label: "BSTB diterima — barang masuk Persiapan", icon: "check", tone: "neutral" },
};

const STOCK_RECEIPT_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  send: { label: "Dikirim dari produksi", icon: "truck", tone: "neutral" },
  bonus: { label: "Dibuat dan diterima bersama Receipt Note", icon: "check", tone: "primary" },
  receive: { label: "Diterima — barang masuk gudang", icon: "check", tone: "primary" },
  cancel: { label: "Dibatalkan — sumbernya kembali menunggu", icon: "block", tone: "danger" },
};

const PRODUCTION_RECEIPT_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Dikirim dari gudang", icon: "truck", tone: "neutral" },
  receive: { label: "Diterima — barang masuk Persiapan", icon: "check", tone: "primary" },
};

const PRODUCTION_ISSUE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  send: { label: "Dikirim — barang Dalam Perjalanan", icon: "truck", tone: "neutral" },
  receive: { label: "Diterima gudang — barang keluar produksi", icon: "check", tone: "primary" },
};

const PACKING_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Packing dibuat", icon: "box", tone: "neutral" },
  post: fromTransition(PACKING_WORKFLOW.transitions.post, "Diposting — No. Stok barang jadi lahir di Stand By"),
  cancel: fromTransition(PACKING_WORKFLOW.transitions.cancel, "Dibatalkan"),
};

const JOB_ORDER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  post: { label: "Diposting — No. Stok dan No. Job baru lanjut ke proses berikutnya", icon: "clip", tone: "primary" },
};

const MIXING_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Mixing dibuat", icon: "layers", tone: "neutral" },
  post: fromTransition(MIXING_WORKFLOW.transitions.post, "Diposting — No. Stok hasil campuran lahir"),
  cancel: fromTransition(MIXING_WORKFLOW.transitions.cancel, "Dibatalkan"),
};

const WORK_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  start: { label: "Cabut dimulai — Job Sedang Dikerjakan", icon: "clock", tone: "neutral" },
  finish: { label: "Job selesai dikerjakan", icon: "check", tone: "neutral" },
  cancel_start: { label: "Mulai dibatalkan — Job kembali ke Persiapan", icon: "block", tone: "neutral" },
};

const QC_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "QC Check dibuat", icon: "check", tone: "neutral" },
  post: fromTransition(QC_CHECK_WORKFLOW.transitions.post, "Diposting — keputusan QC berlaku"),
  cancel: fromTransition(QC_CHECK_WORKFLOW.transitions.cancel, "Dibatalkan"),
};

/** Stock Issue: Draft → Dalam Perjalanan → Diterima, or Dibatalkan. */
const STOCK_ISSUE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Stock Issue dibuat", icon: "layers", tone: "neutral" },
  submit: fromTransition(STOCK_ISSUE_TRANSITIONS.submit, "Dikirim — barang keluar gudang"),
  issue: { label: "Diposting — barang keluar gudang", icon: "check", tone: "primary" },
  post: { label: "Diterima Unit", icon: "check", tone: "primary" },
  cancel: fromTransition(STOCK_ISSUE_TRANSITIONS.cancel, "Dibatalkan"),
};

/** The three Makloon documents: Terima or Posting, and Batalkan. */
const makloonEvents = (kind: MakloonDocKind): Record<string, AuditEventLabel> => ({
  ...COMMON,
  create: { label: `${MAKLOON_DOC[kind].name} dibuat`, icon: "plus", tone: "neutral" },
  step: fromTransition(MAKLOON_DOC[kind].transitions.step, kind === "receipt" ? "Diterima" : "Diposting"),
  cancel: fromTransition(MAKLOON_DOC[kind].transitions.cancel, "Dibatalkan"),
});

const QC_INSPECTION_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "QC Inspection dibuat", icon: "check", tone: "neutral" },
  post: fromTransition(QC_INSPECTION_TRANSITIONS.post, "Diposting"),
  cancel: fromTransition(QC_INSPECTION_TRANSITIONS.cancel, "Dibatalkan"),
};

const STOCK_ADJUSTMENT_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Stock Adjustment dibuat", icon: "scale", tone: "neutral" },
  post: fromTransition(STOCK_ADJUSTMENT_TRANSITIONS.post, "Diposting"),
  cancel: fromTransition(STOCK_ADJUSTMENT_TRANSITIONS.cancel, "Dibatalkan"),
  // Steps of the approval removed by P357, kept so earlier history still reads.
  submit: { label: "Diajukan", icon: "send", tone: "primary" },
  approve: { label: "Disetujui — selisih diposting", icon: "check", tone: "primary" },
  reject: { label: "Ditolak", icon: "block", tone: "danger" },
};

const STOCK_REVALUATION_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Stock Revaluation dibuat", icon: "scale", tone: "neutral" },
  post: fromTransition(STOCK_REVALUATION_TRANSITIONS.post, "Diposting"),
  cancel: fromTransition(STOCK_REVALUATION_TRANSITIONS.cancel, "Dibatalkan"),
};

const STOCK_TRANSFER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Transfer Kirim dibuat", icon: "send", tone: "neutral" },
  send: fromTransition(STOCK_TRANSFER_TRANSITIONS.send, "Dikirim — stok di Gudang Transit"),
  received: { label: "Diterima — seluruhnya sampai di gudang tujuan", icon: "check", tone: "primary", systemDriven: true },
  cancel: fromTransition(STOCK_TRANSFER_TRANSITIONS.cancel, "Dibatalkan"),
};

const STOCK_TRANSFER_RECEIPT_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Transfer Terima dibuat", icon: "down", tone: "neutral" },
  post: fromTransition(STOCK_TRANSFER_RECEIPT_TRANSITIONS.post, "Diterima — stok masuk gudang tujuan"),
  cancel: fromTransition(STOCK_TRANSFER_RECEIPT_TRANSITIONS.cancel, "Dibatalkan"),
};

const RECEIPT_NOTE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Receipt Note dibuat", icon: "box", tone: "neutral" },
  post: fromTransition(RECEIPT_NOTE_TRANSITIONS.post, "Diposting — barang diterima"),
  cancel: fromTransition(RECEIPT_NOTE_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Invoice Penjualan: Draft → Posted, or Dibatalkan (§9). */
const INVOICE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Invoice Penjualan dibuat", icon: "file", tone: "neutral" },
  post: fromTransition(INVOICE_TRANSITIONS.post, "Diposting — piutang diakui"),
  cancel: fromTransition(INVOICE_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Credit Note Penjualan: Draft → Posted, or Dibatalkan (P292). */
const CREDIT_NOTE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Credit Note Penjualan dibuat", icon: "file", tone: "neutral" },
  post: fromTransition(CREDIT_NOTE_TRANSITIONS.post, "Diposting — piutang dikurangi"),
  cancel: fromTransition(CREDIT_NOTE_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Credit Note Pembelian: Draft → Posted, or Dibatalkan (P393). */
const PURCHASE_CREDIT_NOTE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Credit Note Pembelian dibuat", icon: "file", tone: "neutral" },
  post: fromTransition(PURCHASE_CREDIT_NOTE_TRANSITIONS.post, "Diposting — hutang dikurangi"),
  cancel: fromTransition(PURCHASE_CREDIT_NOTE_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Penerapan Kredit: Draft → Posted, or Dibatalkan (P332). */
const CREDIT_APPLICATION_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Penerapan Kredit dibuat", icon: "file", tone: "neutral" },
  post: fromTransition(CREDIT_APPLICATION_TRANSITIONS.post, "Diposting — kredit dipotongkan"),
  cancel: fromTransition(CREDIT_APPLICATION_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Penerapan Kredit Pembelian (P432). */
const PURCHASE_CREDIT_APPLICATION_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Penerapan Kredit Pembelian dibuat", icon: "file", tone: "neutral" },
  post: fromTransition(PURCHASE_CREDIT_APPLICATION_TRANSITIONS.post, "Diposting — kredit dipotongkan"),
  cancel: fromTransition(PURCHASE_CREDIT_APPLICATION_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Invoice Pembelian: Draft → Posted, or Dibatalkan (P128). */
const PURCHASE_INVOICE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Invoice Pembelian dibuat", icon: "file", tone: "neutral" },
  post: fromTransition(PURCHASE_INVOICE_TRANSITIONS.post, "Diposting"),
  cancel: fromTransition(PURCHASE_INVOICE_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Penerimaan / Pengeluaran Kas & Bank: Draft → Posted, or Dibatalkan (P66). */
const CASH_BANK_TX_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Dibuat sebagai Draft", icon: "down", tone: "neutral" },
  post: fromTransition(CASH_RECEIPT_TRANSITIONS.post, "Diposting"),
  cancel: fromTransition(CASH_RECEIPT_TRANSITIONS.cancel, "Dibatalkan"),
};

/** Uang Muka Penjualan: Draft → Diterbitkan, or Dibatalkan (P57). */
const SALES_ADVANCE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Tagihan uang muka dibuat", icon: "wallet", tone: "neutral" },
  issue: fromTransition(SALES_ADVANCE_TRANSITIONS.issue, "Diterbitkan"),
  cancel: fromTransition(SALES_ADVANCE_TRANSITIONS.cancel, "Dibatalkan"),
  close: fromTransition(SALES_ADVANCE_TRANSITIONS.close, "Ditutup"),
};

/** Uang Muka Pembelian: Draft → Dicatat, or Dibatalkan (P126). */
const PURCHASE_ADVANCE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Tagihan uang muka supplier dibuat", icon: "wallet", tone: "neutral" },
  issue: fromTransition(PURCHASE_ADVANCE_TRANSITIONS.issue, "Dicatat"),
  cancel: fromTransition(PURCHASE_ADVANCE_TRANSITIONS.cancel, "Dibatalkan"),
};

/**
 * Faktur Pajak Keluaran: made by a posting; its NSFP is a reference filled in
 * and corrected afterwards (P100, P101). `report` is the step P100 named, kept
 * so the history of a faktur recorded then still reads.
 */
const TAX_FAKTUR_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Dibuat otomatis dari posting", icon: "tags", tone: "neutral", systemDriven: true },
  report: { label: "NSFP diisi", icon: "check", tone: "primary" },
  nsfp: { label: "NSFP diisi", icon: "check", tone: "primary" },
  nsfp_change: { label: "NSFP diubah", icon: "pen", tone: "neutral" },
  nsfp_clear: { label: "NSFP dihapus", icon: "pen", tone: "neutral" },
};

/** Bukti Potong PPh: made by a posted receipt, then received from the customer (P100). */
const TAX_SLIP_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  create: { label: "Dibuat otomatis dari penerimaan", icon: "scale", tone: "neutral", systemDriven: true },
  receive: { label: "Bukti potong diterima", icon: "check", tone: "primary" },
  correct: { label: "Nomor / tanggal bukti potong dikoreksi", icon: "pen", tone: "neutral" },
};

/**
 * Fiscal Year: Draft → Open → Closed.
 *
 * The year's own `close` row is written by the closing process, in the same
 * transaction as the `acc_fiscal_closing` row that records the decision — so
 * the year's entry is a consequence, and the closing row's is the act.
 */
const FISCAL_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  open: fromTransition(FISCAL_YEAR_TRANSITIONS.open, "Diaktifkan"),
  close: {
    label: "Ditutup lewat penutupan tahun buku",
    icon: "lock",
    tone: "primary",
    systemDriven: true,
  },
};

/** A period inside an Open year: Open ⇄ Locked. */
const FISCAL_PERIOD_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  lock: fromTransition(FISCAL_PERIOD_TRANSITIONS.lock, "Dikunci"),
  unlock: fromTransition(FISCAL_PERIOD_TRANSITIONS.unlock, "Kunci dibuka"),
};

/** A year's closing state. Written once, never reopened. */
const FISCAL_CLOSING_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  close: fromTransition(FISCAL_YEAR_TRANSITIONS.close, "Ditutup"),
};

/** The account-administration events, which are not a document lifecycle. */
const USER_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  roles: { label: "Role diubah", icon: "users", tone: "neutral" },
  units: { label: "Unit Produksi diubah", icon: "gear", tone: "neutral" },
  warehouses: { label: "Gudang diubah", icon: "build", tone: "neutral" },
  password: { label: "Password diubah", icon: "lock", tone: "neutral" },
  reset: { label: "Password direset admin", icon: "lock", tone: "danger" },
};

const ROLE_EVENTS: Record<string, AuditEventLabel> = {
  ...COMMON,
  permissions: { label: "Permission diubah", icon: "lock", tone: "neutral" },
};

/**
 * Which vocabulary a table speaks.
 *
 * A table absent from this map uses `COMMON`, which is every master record: it
 * is created, edited, and activated or deactivated, and has no lifecycle beyond
 * that. Adding a module means adding its events beside its workflow table, not
 * teaching this map about its internals.
 */
const BY_ENTITY: Record<string, Record<string, AuditEventLabel>> = {
  acc_fiscal_year: FISCAL_EVENTS,
  acc_fiscal_period: FISCAL_PERIOD_EVENTS,
  acc_fiscal_closing: FISCAL_CLOSING_EVENTS,
  acc_journal: JOURNAL_EVENTS,
  sal_customer_order: CUSTOMER_ORDER_EVENTS,
  sal_permit_request: PERMIT_REQUEST_EVENTS,
  sal_permit_realization: PERMIT_REALIZATION_EVENTS,
  sal_order: SALES_ORDER_EVENTS,
  sal_delivery_order: DELIVERY_ORDER_EVENTS,
  sal_return: SALES_RETURN_EVENTS,
  sal_return_decision: RETURN_DECISION_EVENTS,
  pur_return: PURCHASE_RETURN_EVENTS,
  pur_return_decision: RETURN_DECISION_EVENTS,
  log_delivery_note: DELIVERY_NOTE_EVENTS,
  log_receipt_note: RECEIPT_NOTE_EVENTS,
  prd_cost_bill: COST_BILL_EVENTS,
  fin_cash_bank_transfer: CASH_TRANSFER_EVENTS,
  log_stock_issue: STOCK_ISSUE_EVENTS,
  log_stock_receipt: STOCK_RECEIPT_EVENTS,
  prd_receipt: PRODUCTION_RECEIPT_EVENTS,
  prd_issue: PRODUCTION_ISSUE_EVENTS,
  log_stock_adjustment: STOCK_ADJUSTMENT_EVENTS,
  log_qc_inspection: QC_INSPECTION_EVENTS,
  mkl_receipt: makloonEvents("receipt"),
  mkl_issue: makloonEvents("issue"),
  mkl_cost_payment: makloonEvents("cost-payment"),
  prd_cost_close: { ...COMMON, create: { label: "Ditutup", icon: "lock", tone: "primary" } },
  mkl_close: { ...COMMON, create: { label: "Ditutup", icon: "lock", tone: "primary" } },
  log_stock_revaluation: STOCK_REVALUATION_EVENTS,
  log_stock_transfer: STOCK_TRANSFER_EVENTS,
  log_stock_transfer_receipt: STOCK_TRANSFER_RECEIPT_EVENTS,
  prd_grading: GRADING_EVENTS,
  prd_assign: ASSIGN_EVENTS,
  prd_qc_check: QC_EVENTS,
  prd_transfer: TRANSFER_EVENTS,
  prd_spread_plan: SPREAD_PLAN_EVENTS,
  prd_line_transfer: LINE_TRANSFER_EVENTS,
  prd_cleaning: WORK_EVENTS,
  prd_job_order: JOB_ORDER_EVENTS,
  prd_mixing: MIXING_EVENTS,
  prd_packing: PACKING_EVENTS,
  pur_request: PURCHASE_REQUEST_EVENTS,
  pur_order: PURCHASE_ORDER_EVENTS,
  fin_ar_invoice: INVOICE_EVENTS,
  fin_ar_credit_note: CREDIT_NOTE_EVENTS,
  fin_ap_credit_note: PURCHASE_CREDIT_NOTE_EVENTS,
  fin_ar_credit_application: CREDIT_APPLICATION_EVENTS,
  fin_ap_credit_application: PURCHASE_CREDIT_APPLICATION_EVENTS,
  fin_ar_permit_invoice: INVOICE_EVENTS,
  fin_ap_invoice: PURCHASE_INVOICE_EVENTS,
  fin_ar_charge: INVOICE_EVENTS,
  fin_ap_charge: INVOICE_EVENTS,
  fin_ar_advance: SALES_ADVANCE_EVENTS,
  fin_ar_permit_advance: SALES_ADVANCE_EVENTS,
  fin_ap_advance: PURCHASE_ADVANCE_EVENTS,
  fin_cash_bank_tx: CASH_BANK_TX_EVENTS,
  tax_faktur: TAX_FAKTUR_EVENTS,
  tax_withholding_slip: TAX_SLIP_EVENTS,
  sys_user: USER_EVENTS,
  sys_role: ROLE_EVENTS,
};

/** The coarse verb, for rows written before `event` existed. */
const BY_ACTION: Record<string, AuditEventLabel> = {
  TAMBAH: COMMON.create,
  UPDATE: COMMON.update,
  HAPUS: { label: "Dihapus", icon: "trash", tone: "danger" },
};

/**
 * How one audit row reads.
 *
 * Falls back twice, and both fallbacks are honest rather than invented: an
 * `event` this build does not recognise reports the coarse verb, and a row with
 * no `event` at all — every row written before the column existed — reports the
 * same. Neither claims to know which transition it was, because the database
 * does not.
 */
export function auditEventLabel(
  entityKey: string,
  action: string,
  event: string | null
): AuditEventLabel {
  const vocabulary = BY_ENTITY[entityKey] ?? COMMON;
  if (event && vocabulary[event]) return vocabulary[event];
  return BY_ACTION[action] ?? { label: action, icon: "hist", tone: "neutral" };
}

/** Every event key this build can name, for the test that keeps them in step. */
export function knownAuditEvents(): Record<string, string[]> {
  return Object.fromEntries([
    ["*", Object.keys(COMMON)],
    ...Object.entries(BY_ENTITY).map(
      ([key, vocabulary]) => [key, Object.keys(vocabulary)] as const
    ),
  ]);
}
