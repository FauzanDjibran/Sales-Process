-- P412: a signature slot belongs to a document type with its key and label; the user fills only the name
-- and an optional image. The signer master is dropped; the slots written before this migration were
-- test data of the unfinished page and are not carried.
DROP TABLE IF EXISTS "sys_doc_signature";
DROP TABLE IF EXISTS "sys_signer";

CREATE TABLE "sys_doc_signature" (
    "id" SERIAL NOT NULL,
    "doc_type_id" INTEGER NOT NULL,
    "slot_key" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "signer_name" TEXT,
    "signature_file_id" INTEGER,
    "updated_by" INTEGER,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sys_doc_signature_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sys_doc_signature_doc_type_id_slot_key_key" ON "sys_doc_signature"("doc_type_id", "slot_key");
CREATE UNIQUE INDEX "sys_doc_signature_doc_type_id_seq_key" ON "sys_doc_signature"("doc_type_id", "seq");

ALTER TABLE "sys_doc_signature" ADD CONSTRAINT "sys_doc_signature_doc_type_id_fkey" FOREIGN KEY ("doc_type_id") REFERENCES "sys_doc_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sys_doc_signature" ADD CONSTRAINT "sys_doc_signature_signature_file_id_fkey" FOREIGN KEY ("signature_file_id") REFERENCES "sys_file"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The four printed bills get their one slot now, so an existing installation needs no reseed.
INSERT INTO "sys_doc_signature" ("doc_type_id", "slot_key", "seq", "label")
SELECT "id", 'issuer', 1, 'Hormat kami' FROM "sys_doc_type"
WHERE "doc_table" IN ('fin_ar_advance', 'fin_ar_permit_advance', 'fin_ar_invoice', 'fin_ar_permit_invoice');
