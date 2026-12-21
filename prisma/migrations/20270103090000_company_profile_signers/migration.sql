-- P412: signers, document signatures and uploaded images replace the fixed
-- signature slots of P362 / P411.
CREATE TABLE "sys_file" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_by" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sys_file_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sys_signer" (
    "id" SERIAL NOT NULL,
    "signer_code" TEXT NOT NULL,
    "signer_name" TEXT NOT NULL,
    "signature_file_id" INTEGER,
    "status" "ActiveStatus" NOT NULL DEFAULT 'Active',
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sys_signer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sys_signer_signer_code_key" ON "sys_signer"("signer_code");
ALTER TABLE "sys_signer" ADD CONSTRAINT "sys_signer_signature_file_id_fkey"
  FOREIGN KEY ("signature_file_id") REFERENCES "sys_file"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "sys_doc_signature" (
    "id" SERIAL NOT NULL,
    "doc_type_id" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "signer_id" INTEGER NOT NULL,
    CONSTRAINT "sys_doc_signature_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sys_doc_signature_doc_type_id_seq_key" ON "sys_doc_signature"("doc_type_id", "seq");
ALTER TABLE "sys_doc_signature" ADD CONSTRAINT "sys_doc_signature_doc_type_id_fkey"
  FOREIGN KEY ("doc_type_id") REFERENCES "sys_doc_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sys_doc_signature" ADD CONSTRAINT "sys_doc_signature_signer_id_fkey"
  FOREIGN KEY ("signer_id") REFERENCES "sys_signer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Each name already set becomes one signer; each of its documents gets one
-- "Hormat kami" row, as the fixed slot printed.
INSERT INTO "sys_signer" ("signer_code", "signer_name", "created_by")
SELECT 'sgn.' || LPAD((ROW_NUMBER() OVER (ORDER BY n.name))::text, 4, '0'), n.name, 1
FROM (
  SELECT DISTINCT TRIM("setting_value") AS name FROM "sys_setting"
  WHERE "setting_key" IN ('sign_ar_advance_issuer_name', 'sign_permit_advance_issuer_name',
    'sign_ar_invoice_issuer_name', 'sign_permit_invoice_issuer_name')
    AND TRIM(COALESCE("setting_value", '')) <> ''
) n;

INSERT INTO "sys_doc_signature" ("doc_type_id", "seq", "label", "signer_id")
SELECT dt."id", 1, 'Hormat kami', sg."id"
FROM "sys_setting" s
JOIN "sys_doc_type" dt ON dt."doc_table" = CASE s."setting_key"
    WHEN 'sign_ar_advance_issuer_name' THEN 'fin_ar_advance'
    WHEN 'sign_permit_advance_issuer_name' THEN 'fin_ar_permit_advance'
    WHEN 'sign_ar_invoice_issuer_name' THEN 'fin_ar_invoice'
    WHEN 'sign_permit_invoice_issuer_name' THEN 'fin_ar_permit_invoice' END
JOIN "sys_signer" sg ON sg."signer_name" = TRIM(s."setting_value")
WHERE s."setting_key" LIKE 'sign\_%\_issuer\_name'
  AND TRIM(COALESCE(s."setting_value", '')) <> '';

DELETE FROM "sys_setting" WHERE "setting_key" LIKE 'sign\_%\_issuer\_name';
