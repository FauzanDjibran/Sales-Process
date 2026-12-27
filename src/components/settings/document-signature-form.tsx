"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { CollectionCard } from "@/components/master/collection-tab";
import { CancelButton } from "@/components/ui/cancel-button";
import { Combobox } from "@/components/ui/combobox";
import { DocumentHeader } from "@/components/ui/document-header";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { saveDocSignaturesAction } from "@/app/actions/files";
import type { DocSignatureRow } from "@/lib/erp/doc-signatures";
import type { RefOption } from "@/lib/erp/records";

type Rows = Record<number, DocSignatureRow[]>;

/**
 * Tanda Tangan Dokumen (P412): pick a document type, then its signature rows —
 * a free label and a signer from Profil Perusahaan. Several types may be
 * changed before the one Simpan, which writes them in one transaction.
 */
export function DocumentSignatureForm({
  docTypes,
  signers,
  initial,
  canEdit,
}: {
  docTypes: RefOption[];
  signers: RefOption[];
  initial: Rows;
  canEdit: boolean;
}) {
  const toast = useToast();
  const [saved, setSaved] = useState<Rows>(initial);
  const [rows, setRows] = useState<Rows>(initial);
  const [docId, setDocId] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const dirty = JSON.stringify(rows) !== JSON.stringify(saved);
  const list = docId == null ? [] : (rows[docId] ?? []);
  const setList = (next: DocSignatureRow[]) => {
    if (docId != null) setRows((r) => ({ ...r, [docId]: next }));
    setErrors({});
  };
  const patch = (i: number, p: Partial<DocSignatureRow>) => setList(list.map((r, n) => (n === i ? { ...r, ...p } : r)));
  const withRows = docTypes.filter((d) => (rows[d.id] ?? []).length);

  const reset = () => {
    setRows(saved);
    setErrors({});
    setEditing(false);
  };

  const onSave = async () => {
    setSaving(true);
    const result = await saveDocSignaturesAction(rows);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast("Gagal menyimpan", result.errors._form ?? Object.values(result.errors)[0] ?? "Periksa isian.", "err");
      return;
    }
    setSaved(rows);
    setEditing(false);
    toast("Tanda tangan disimpan", result.changed ? `${result.changed} jenis dokumen diperbarui` : "Tidak ada perubahan", "ok");
  };

  return (
    <>
      <DocumentHeader module="Pengaturan" title="Tanda Tangan Dokumen" icon="pen" editing={editing} dirty={dirty}>
        {editing ? (
          <>
            <CancelButton onCancel={reset} dirty={dirty} disabled={saving} />
            <button className="btn primary" onClick={onSave} disabled={saving || !dirty}>
              <Icon name="save" size={15} /> {saving ? "Menyimpan…" : "Simpan"}
            </button>
          </>
        ) : (
          canEdit && (
            <button className="btn primary" onClick={() => setEditing(true)}>
              <Icon name="pen" size={15} /> Ubah
            </button>
          )
        )}
      </DocumentHeader>

      <div className="card" style={{ marginBottom: 14 }}>
        <FormBody>
          <FormSection>
            <FormRow>
              <Field label="Jenis Dokumen" span={6} help="pilih dokumen yang tanda tangannya diatur">
                <Combobox value={docId} options={docTypes} placeholder="Pilih Jenis Dokumen…" onChange={setDocId} />
              </Field>
            </FormRow>
          </FormSection>
        </FormBody>
      </div>

      {docId == null ? (
        <CollectionCard
          icon="pen"
          title="Dokumen yang sudah diatur"
          desc="Pilih jenis dokumen di atas untuk melihat atau mengubah tanda tangannya."
          editing={false}
        >
          {withRows.length === 0 ? (
            <div className="empty sm">
              <h4>Belum ada dokumen yang diatur</h4>
            </div>
          ) : (
            <div className="tw">
              <table className="grid coll">
                <thead>
                  <tr>
                    <th>Dokumen</th>
                    <th style={{ width: 120 }}>Tanda Tangan</th>
                  </tr>
                </thead>
                <tbody>
                  {withRows.map((d) => (
                    <tr key={d.id} className="ed" onClick={() => setDocId(d.id)}>
                      <td>{d.name}</td>
                      <td>{rows[d.id].length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CollectionCard>
      ) : (
        <CollectionCard
          icon="pen"
          title="Tanda Tangan"
          desc="Urutan baris = urutan tercetak. Label bebas; tanpa gambar, kotak tanda tangan tercetak kosong."
          editing={editing}
          addLabel="Tambah Baris"
          onAdd={() => setList([...list, { label: "", signerId: null }])}
        >
          {list.length === 0 ? (
            <div className="empty sm">
              <h4>Belum ada tanda tangan</h4>
              <p>Dokumen ini tercetak tanpa kotak tanda tangan.</p>
            </div>
          ) : (
            <div className="tw">
              <table className="grid coll" style={{ minWidth: 560 }}>
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>No</th>
                    <th>Label</th>
                    <th>Penanda Tangan</th>
                    {editing && <th style={{ width: 72 }} />}
                  </tr>
                </thead>
                <tbody>
                  {list.map((r, i) => {
                    const bad = errors[`${docId}_${i}`];
                    return (
                      <tr key={i}>
                        <td className="no">{i + 1}</td>
                        <td>
                          {editing ? (
                            <input
                              className={`inp${bad ? " bad" : ""}`}
                              value={r.label}
                              aria-label="Label"
                              placeholder="Hormat kami"
                              onChange={(e) => patch(i, { label: e.target.value })}
                            />
                          ) : (
                            r.label
                          )}
                        </td>
                        <td>
                          {editing ? (
                            <Combobox
                              value={r.signerId}
                              options={signers}
                              placeholder="Pilih Penanda Tangan…"
                              invalid={Boolean(bad)}
                              onChange={(v) => patch(i, { signerId: v })}
                            />
                          ) : (
                            (signers.find((s) => s.id === r.signerId)?.name ?? "—")
                          )}
                          {bad && <div className="err">{bad}</div>}
                        </td>
                        {editing && (
                          <td>
                            <div className="ract">
                              <button className="iact del" title="Hapus" onClick={() => setList(list.filter((_, n) => n !== i))}>
                                <Icon name="trash" size={14} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CollectionCard>
      )}

      <p className="foot-note">
        Penanda tangan diisi di Profil Perusahaan. Dokumen yang dicetak membaca daftar ini saat dicetak, juga untuk cetak ulang
        dokumen lama.
      </p>
    </>
  );
}
