-- P427: the approved sample's code on the Item, and one signature slot per signature the print templates carry.
ALTER TABLE "m_item" ADD COLUMN "sample_code" TEXT;

INSERT INTO "sys_doc_signature" ("doc_type_id", "slot_key", "seq", "label")
SELECT t."id", s."slot_key", s."seq", s."label"
FROM (VALUES
  ('sal_order', 'maker', 1, 'Dibuat oleh'),
  ('sal_order', 'approver', 2, 'Disetujui oleh'),
  ('sal_order', 'receiver', 3, 'Diterima oleh'),
  ('sal_delivery_order', 'maker', 1, 'Dibuat oleh'),
  ('sal_delivery_order', 'approver', 2, 'Disetujui oleh'),
  ('sal_delivery_order', 'receiver', 3, 'Diterima oleh'),
  ('log_delivery_note', 'receiver', 1, 'Diterima oleh'),
  ('log_delivery_note', 'carrier', 2, 'Dibawa oleh'),
  ('log_delivery_note', 'preparer', 3, 'Disiapkan oleh'),
  ('log_delivery_note', 'approver', 4, 'Disetujui oleh'),
  ('pur_order', 'maker', 1, 'Dibuat oleh'),
  ('pur_order', 'receiver', 2, 'Diterima oleh'),
  ('pur_order', 'acknowledger', 3, 'Mengetahui'),
  ('pur_request', 'giver', 1, 'Yang Menyerahkan'),
  ('pur_request', 'receiver', 2, 'Yang Menerima')
) AS s("doc_table", "slot_key", "seq", "label")
JOIN "sys_doc_type" t ON t."doc_table" = s."doc_table"
ON CONFLICT DO NOTHING;
