"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { CustomerOrderListRow } from "@/lib/erp/customer-order";
import {
  CUSTOMER_ORDER_STATUS_BADGE,
  CUSTOMER_ORDER_STATUS_TEXT,
  CUSTOMER_ORDER_TRANSITIONS,
  availableCustomerOrderActions,
  customerOrderIsEditable,
  type CustomerOrderAbilities,
  type CustomerOrderStatus,
} from "@/lib/erp/customer-order-workflow";

const STATUSES: CustomerOrderStatus[] = ["Draft", "Submitted", "Open", "Closed", "Cancelled", "Rejected"];

/** The PO Customer register. */
export function CustomerOrderList({ orders, can, banner }: { orders: CustomerOrderListRow[]; can: CustomerOrderAbilities; banner?: React.ReactNode }) {
  return (
    <DocumentRegister
      banner={banner}
      module="Penjualan"
      icon="clip"
      title="PO Customer"
      sub="Pesanan barang dari customer, dengan jumlah, harga dan pajaknya."
      base="/sales/customer-order"
      newLabel="Buat PO Customer"
      canCreate={can.create}
      searchHint="Cari nomor PO Customer, No. Referensi atau customer…"
      statuses={STATUSES}
      statusText={CUSTOMER_ORDER_STATUS_TEXT}
      statusBadge={CUSTOMER_ORDER_STATUS_BADGE}
      partnerLabel="Customer"
      sourceLabel="No. Referensi Customer"
      columns={[{ key: "lines", label: "Baris", width: 54, num: true }]}
      valueLabel="Nilai"
      empty="Catat pesanan pertama — mulai dari memilih customer."
      rows={orders.map((o) => ({
        id: o.id,
        no: o.orderNo,
        status: o.status,
        date: o.orderDate,
        partner: { label: o.customerLabel, name: o.customerName },
        source: o.poNo ? { no: o.poNo } : null,
        cells: { lines: o.lines },
        value: <Amount value={o.total} currency={o.currency} />,
        editable: can.edit && customerOrderIsEditable(o.status),
        steps: rowSteps(availableCustomerOrderActions(o.status, can), CUSTOMER_ORDER_TRANSITIONS),
      }))}
    />
  );
}
