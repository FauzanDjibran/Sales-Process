-- P382: a cash & bank line splits what it settled into DPP and PPN only for an
-- advance bill, which books both at the payment. Every other line (an Invoice,
-- whose PPN was booked at the Invoice; a permit cost, a production cost bill,
-- a credit refund) keeps 0 in both, so no line reads as if it booked PPN.
UPDATE fin_cash_bank_tx_line
SET dpp_part = 0, ppn_part = 0
WHERE doc_type_id NOT IN (
  SELECT id FROM sys_doc_type WHERE doc_table IN ('fin_ar_advance', 'fin_ar_permit_advance', 'fin_ap_advance')
)
  AND (dpp_part <> 0 OR ppn_part <> 0);
