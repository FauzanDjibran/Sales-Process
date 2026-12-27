"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { CancelButton } from "@/components/ui/cancel-button";
import { DocumentHeader } from "@/components/ui/document-header";
import { useToast } from "@/components/ui/toast";
import { saveDocSlotsAction, uploadSignatureImage } from "@/app/actions/files";
import type { DocSlots, SlotInput } from "@/lib/erp/doc-signatures";

/**
 * Tanda Tangan Dokumen (P412): a card per printed document, a row per slot whose
 * label is fixed by the data; the user fills the name and an optional image.
 */
export function DocumentSignatureForm({ docs, canEdit }: { docs: DocSlots[]; canEdit: boolean }) {
  const toast = useToast();
  const flat = (d: DocSlots[]) => d.flatMap((x) => x.slots.map(({ id, name, fileId }) => ({ id, name, fileId })));
  const [saved, setSaved] = useState<SlotInput[]>(flat(docs));
  const [rows, setRows] = useState<SlotInput[]>(flat(docs));
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const dirty = JSON.stringify(rows) !== JSON.stringify(saved);
  const row = (id: number) => rows.find((r) => r.id === id)!;
  const patch = (id: number, p: Partial<SlotInput>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const upload = async (id: number, file: File | undefined) => {
    if (!file) return;
    setBusy(id);
    const fd = new FormData();
    fd.append("file", file);
    const result = await uploadSignatureImage(fd);
    setBusy(null);
    if (result.ok) {
      patch(id, { fileId: result.id });
      setErrors({});
    } else setErrors({ [`slot_${id}`]: result.error });
  };

  const reset = () => {
    setRows(saved);
    setErrors({});
    setEditing(false);
  };

  const onSave = async () => {
    setSaving(true);
    const result = await saveDocSlotsAction(rows);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.errors);
      toast("Gagal menyimpan", result.errors._form ?? Object.values(result.errors)[0] ?? "Periksa isian.", "err");
      return;
    }
    setSaved(rows);
    setEditing(false);
    toast("Tanda tangan disimpan", result.changed ? `${result.changed} baris diperbarui` : "Tidak ada perubahan", "ok");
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

      {docs.map((d) => (
        <div className="card" style={{ marginBottom: 14 }} key={d.docTypeId}>
          <div className="card-h">
            <span className="ci">
              <Icon name="pen" size={15} />
            </span>
            <div className="ct">
              <h3>{d.docName}</h3>
            </div>
          </div>
          <div className="tw">
            <table className="grid coll" style={{ minWidth: 560 }}>
              <thead>
                <tr>
                  <th>Posisi</th>
                  <th>Nama</th>
                  <th style={{ width: 260 }}>Gambar Tanda Tangan</th>
                </tr>
              </thead>
              <tbody>
                {d.slots.map((s) => {
                  const r = row(s.id);
                  const bad = errors[`slot_${s.id}`];
                  return (
                    <tr key={s.id}>
                      <td>{s.label}</td>
                      <td>
                        {editing ? (
                          <input
                            className="inp"
                            value={r.name ?? ""}
                            aria-label={`Nama ${s.label} ${d.docName}`}
                            autoComplete="off"
                            onChange={(e) => patch(s.id, { name: e.target.value })}
                          />
                        ) : (
                          (r.name ?? <span className="dash">—</span>)
                        )}
                      </td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          {r.fileId ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={`/api/files/${r.fileId}`} alt="Tanda tangan" style={{ maxHeight: 36, maxWidth: 140 }} />
                          ) : (
                            !editing && <span className="dash">—</span>
                          )}
                          {editing && (
                            <>
                              <input
                                type="file"
                                accept="image/png,image/jpeg"
                                aria-label={`Gambar ${s.label} ${d.docName}`}
                                disabled={busy === s.id}
                                onChange={(e) => upload(s.id, e.target.files?.[0])}
                              />
                              {r.fileId && (
                                <button type="button" className="btn" onClick={() => patch(s.id, { fileId: null })}>
                                  Hapus
                                </button>
                              )}
                            </>
                          )}
                        </div>
                        {bad && <div className="err">{bad}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <p className="foot-note">
        Nama kosong atau tanpa gambar tercetak sebagai garis kosong. Dokumen membaca daftar ini saat dicetak, juga untuk cetak
        ulang dokumen lama.
      </p>
    </>
  );
}
