"use client";

import { useState } from "react";
import { Icon, type IconName } from "@/components/icon";
import { DocumentHeader } from "@/components/ui/document-header";
import { FormTabs, tabHasError } from "@/components/ui/form-tabs";
import { CancelButton } from "@/components/ui/cancel-button";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { Combobox } from "@/components/ui/combobox";
import { MoneyInput } from "@/components/ui/money-input";
import { PercentInput } from "@/components/ui/percent-input";
import { useToast } from "@/components/ui/toast";
import { saveSystemDefaults } from "@/app/actions/settings";
import { saveSignersAction, uploadImage } from "@/app/actions/files";
import type { SignerInput } from "@/lib/erp/signers";
import { DateInput } from "@/components/ui/date-input";
import { Select } from "@/components/ui/select";
import { formatDate, formatNumber } from "@/lib/format";
import type { RefOption } from "@/lib/erp/records";
import {
  settingGroupsOn,
  systemDefaultsIn,
  type SettingsPage,
  type SystemDefaultKey,
  type SystemDefaultValues,
} from "@/lib/erp/system-defaults";

const PAGE_TEXT: Record<SettingsPage, { module: string; title: string; icon: IconName; note: string }> = {
  default: {
    module: "Pengaturan",
    title: "System Default",
    icon: "gear",
    note:
      "Base Currency ditetapkan sekali dan tidak dapat diubah: seluruh buku diukur dalam mata uang ini. " +
      "Kartu Pajak berlaku untuk dokumen yang disimpan setelah perubahan; dokumen lama tetap memakai " +
      "tarif yang disalinnya.",
  },
  account: {
    module: "Accounting",
    title: "Account Mapping",
    icon: "link",
    note:
      "Account Mapping menentukan ke mana posting ditulis. Proses yang membutuhkan sebuah account " +
      "ditolak dengan menyebut namanya selama account-nya belum diisi. Account PPh ada di setiap Jenis " +
      "PPh, dan account barang pada pemetaan Kategori Item.",
  },
  company: {
    module: "Pengaturan",
    title: "Profil Perusahaan",
    icon: "build",
    note:
      "Profil Perusahaan tercetak di kop setiap dokumen. Nomor rekening untuk pembayaran " +
      "diambil dari Kas & Bank yang dipilih pada dokumen.",
  },
  signature: {
    module: "Pengaturan",
    title: "Tanda Tangan Dokumen",
    icon: "pen",
    note:
      "Jumlah kotak tanda tangan ditetapkan oleh format setiap dokumen; di sini hanya diisi siapa " +
      "yang menandatangani. Kotak yang belum diisi tercetak sebagai garis kosong.",
  },
};

/** Pages shown as one sheet of stacked sections rather than tabs. */
const SINGLE_PAGE = new Set<SettingsPage>(["company"]);

/**
 * The two settings pages (P61), built from one catalogue: **System Default**
 * for application-wide configuration, **Account Mapping** for where each kind
 * of posting lands. A setting appears on its page as soon as it is declared.
 */
export function SystemDefaultForm({
  page,
  values: initial,
  options,
  canEdit,
  baseCurrency,
  signers: initialSigners,
}: {
  page: SettingsPage;
  values: SystemDefaultValues;
  /** Options per setting key, already narrowed on the server. */
  options: Record<SystemDefaultKey, RefOption[]>;
  canEdit: boolean;
  /** System Default only: the currency the books are measured in, shown. */
  baseCurrency?: { label: string; name: string } | null;
  /** Profil Perusahaan only: who may sign a printed document (P412). */
  signers?: SignerInput[];
}) {
  const text = PAGE_TEXT[page];
  const toast = useToast();
  const [values, setValues] = useState<SystemDefaultValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [signers, setSigners] = useState<SignerInput[]>(initialSigners ?? []);
  const [savedSigners, setSavedSigners] = useState<SignerInput[]>(initialSigners ?? []);

  const setSignerList = (next: SignerInput[]) => {
    setSigners(next);
    setDirty(true);
  };

  const set = (key: SystemDefaultKey, value: string | null) => {
    setValues((v) => ({ ...v, [key]: value }));
    setDirty(true);
    setErrors((e) => {
      if (!e[key] && !e._form) return e;
      const next = { ...e };
      delete next[key];
      delete next._form;
      return next;
    });
  };

  const onSave = async () => {
    setSaving(true);
    const result = await saveSystemDefaults(page, values);
    // shortcut: two calls, so a failed signer save after a good profile save leaves the profile saved; upgrade to one transaction if that ever matters.
    const signed = result.ok && initialSigners && JSON.stringify(signers) !== JSON.stringify(savedSigners)
      ? await saveSignersAction(signers)
      : null;
    setSaving(false);

    if (signed && !signed.ok) {
      setErrors(signed.errors);
      toast("Gagal menyimpan", signed.errors._form ?? "Periksa daftar tanda tangan.", "err");
      return;
    }
    if (signed) setSavedSigners(signers);

    if (!result.ok) {
      setErrors(result.errors);
      toast(
        "Gagal menyimpan",
        result.errors._form ?? "Periksa kembali isian yang ditandai.",
        "err"
      );
      return;
    }
    setDirty(false);
    setEditing(false);
    toast(
      "Pengaturan disimpan",
      result.changed
        ? `${result.changed} pengaturan diperbarui`
        : "Tidak ada perubahan",
      "ok"
    );
  };

  const reset = () => {
    setValues(initial);
    setSigners(savedSigners);
    setErrors({});
    setDirty(false);
    setEditing(false);
  };

  return (
    <>
      <DocumentHeader module={text.module} title={text.title} icon={text.icon} editing={editing} dirty={dirty}>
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

      {errors._form && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-b">
            <div className="err">
              <Icon name="warn" size={12} />
              {errors._form}
            </div>
          </div>
        </div>
      )}

      {(() => { const sections: { key: string; label: string; icon: IconName; bad: boolean; content: React.ReactNode }[] = settingGroupsOn(page).map((group) => ({
          key: group.key,
          label: group.name,
          icon: group.icon,
          bad: tabHasError(errors, ...systemDefaultsIn(group.key).map((d) => d.key)),
          content: (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-h">
            <span className="ci">
              <Icon name={group.icon} size={15} />
            </span>
            <div className="ct">
              <h3>{group.name}</h3>
              <p>{group.desc}</p>
            </div>
          </div>

          <FormBody>
            <FormSection>
              <FormRow>
                {group.key === "application" && (
                  <Field label="Base Currency" span={4} locked help="mata uang seluruh buku">
                    {baseCurrency ? (
                      <div className="ro">
                        <span className="lab">{baseCurrency.label}</span>
                        <span>{baseCurrency.name}</span>
                      </div>
                    ) : (
                      <div className="ro nil">belum terdaftar di master Currency</div>
                    )}
                  </Field>
                )}
                {systemDefaultsIn(group.key).map((def) => {
                  const value = values[def.key];
                  const list = options[def.key] ?? [];
                  const choices = def.type === "text" ? def.choices : undefined;
                  return (
                    <Field
                      key={def.key}
                      label={def.name}
                      span={4}
                      help={def.help}
                      error={errors[def.key]}
                    >
                      {def.type === "text" && def.custom ? (
                        <LogoField
                          fileId={value ? Number(value) : null}
                          editing={editing}
                          onChange={(id) => set(def.key, id == null ? null : String(id))}
                          onError={(m) => setErrors((e) => ({ ...e, [def.key]: m }))}
                        />
                      ) : def.type === "text" ? (
                        editing ? (choices ? (
                          <Select
                            value={value ?? ""}
                            options={[{ value: "", label: "—" }, ...choices.map((c) => ({ value: c, label: c }))]}
                            placeholder={`Pilih ${def.name}…`}
                            invalid={Boolean(errors[def.key])}
                            onChange={(v) => set(def.key, v || null)}
                          />
                        ) : def.date ? (
                          <DateInput value={value ?? ""} invalid={Boolean(errors[def.key])} onChange={(v) => set(def.key, v || null)} />
                        ) : (
                          <input
                            className={`inp${errors[def.key] ? " bad" : ""}`}
                            value={value ?? ""}
                            aria-label={def.name}
                            onChange={(e) => set(def.key, e.target.value)}
                            autoComplete="off"
                          />
                        )) : value ? (
                          <div className="ro">{def.date ? formatDate(value) : value}</div>
                        ) : (
                          <div className="ro nil">belum diatur</div>
                        )
                      ) : def.type === "number" ? (
                        editing ? (
                          "percent" in def && def.percent ? (
                            <PercentInput
                              decimals={def.decimals}
                              value={value ?? ""}
                              invalid={Boolean(errors[def.key])}
                              ariaLabel={def.name}
                              onChange={(v) => set(def.key, v)}
                            />
                          ) : (
                          <MoneyInput
                            decimals={def.decimals}
                            value={value ?? ""}
                            invalid={Boolean(errors[def.key])}
                            ariaLabel={def.name}
                            onChange={(v) => set(def.key, v)}
                          />
                          )
                        ) : (
                          <div className="ro">
                            <span className="mny">{value == null ? "—" : `${formatNumber(Number(value), Number(value) % 1 ? def.decimals : 0)}${"percent" in def && def.percent ? "%" : ""}`}</span>
                          </div>
                        )
                      ) : editing ? (
                        <Combobox
                          value={value ? Number(value) : null}
                          options={list}
                          placeholder={`Pilih ${def.name}…`}
                          invalid={Boolean(errors[def.key])}
                          onChange={(v) =>
                            set(def.key, v == null ? null : String(v))
                          }
                        />
                      ) : (
                        <ReadOnly
                          option={list.find((o) => o.id === Number(value)) ?? null}
                        />
                      )}
                    </Field>
                  );
                })}
              </FormRow>
            </FormSection>
          </FormBody>
        </div>
          ),
        }));
        if (initialSigners) {
          sections.push({
            key: "signers",
            label: "Tanda Tangan",
            icon: "pen",
            bad: Object.keys(errors).some((k) => k.startsWith("signer_")),
            content: (
              <SignersCard signers={signers} editing={editing} errors={errors} onChange={setSignerList} onError={(k, m) => setErrors((e) => ({ ...e, [k]: m }))} />
            ),
          });
        }
        // Profil Perusahaan is read as one sheet (the user, P364): its sections stack.
        return SINGLE_PAGE.has(page)
          ? sections.map((section) => <div key={section.key}>{section.content}</div>)
          : <FormTabs tabs={sections} />;
      })()}

      <p className="foot-note">{text.note}</p>
    </>
  );
}

function ReadOnly({ option }: { option: RefOption | null }) {
  if (!option) return <div className="ro nil">belum diatur</div>;
  return (
    <div className="ro">
      <span className="lab">{option.label}</span>
      <span>{option.name}</span>
    </div>
  );
}

/** The company logo: a thumbnail, and while editing an upload; the id is saved with the page's own Simpan (P412). */
function LogoField({
  fileId,
  editing,
  onChange,
  onError,
}: {
  fileId: number | null;
  editing: boolean;
  onChange: (id: number | null) => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    const result = await uploadImage(fd);
    setBusy(false);
    if (result.ok) onChange(result.id);
    else onError(result.error);
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      {fileId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/files/${fileId}`} alt="Logo perusahaan" style={{ maxHeight: 48, maxWidth: 160 }} />
      ) : (
        <div className="ro nil">belum diatur</div>
      )}
      {editing && (
        <>
          <input type="file" accept="image/png,image/jpeg" aria-label="Unggah logo" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} />
          {fileId && (
            <button type="button" className="btn" onClick={() => onChange(null)}>
              Hapus
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** The people who may sign a printed document; each is placed on a document type in Tanda Tangan Dokumen (P412). */
function SignersCard({
  signers,
  editing,
  errors,
  onChange,
  onError,
}: {
  signers: SignerInput[];
  editing: boolean;
  errors: Record<string, string>;
  onChange: (next: SignerInput[]) => void;
  onError: (key: string, message: string) => void;
}) {
  const patch = (i: number, p: Partial<SignerInput>) => onChange(signers.map((s, n) => (n === i ? { ...s, ...p } : s)));
  const upload = async (i: number, file: File | undefined) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const result = await uploadImage(fd);
    if (result.ok) patch(i, { fileId: result.id });
    else onError(`signer_${i}`, result.error);
  };
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-h">
        <span className="ci">
          <Icon name="pen" size={15} />
        </span>
        <div className="ct">
          <h3>Tanda Tangan</h3>
          <p>Daftar orang yang berwenang menandatangani dokumen.</p>
        </div>
      </div>
      <div className="tw">
        <table className="grid">
          <thead>
            <tr>
              <th>Nama</th>
              <th>Gambar tanda tangan</th>
              {editing && <th />}
            </tr>
          </thead>
          <tbody>
            {signers.length === 0 && (
              <tr>
                <td colSpan={editing ? 3 : 2} className="muted">belum ada penanda tangan</td>
              </tr>
            )}
            {signers.map((s, i) => (
              <tr key={s.id ?? `new${i}`} style={s.active ? undefined : { opacity: 0.55 }}>
                <td>
                  {editing ? (
                    <>
                      <input className={`inp${errors[`signer_${i}`] ? " bad" : ""}`} value={s.name} aria-label="Nama penanda tangan" onChange={(e) => patch(i, { name: e.target.value })} />
                      {errors[`signer_${i}`] && <div className="err">{errors[`signer_${i}`]}</div>}
                    </>
                  ) : (
                    <>
                      {s.name} {!s.active && <span className="muted">(nonaktif)</span>}
                    </>
                  )}
                </td>
                <td>
                  {s.fileId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/files/${s.fileId}`} alt={`Tanda tangan ${s.name}`} style={{ maxHeight: 40, maxWidth: 140 }} />
                  ) : (
                    <span className="muted">belum diunggah</span>
                  )}
                  {editing && (
                    <input type="file" accept="image/png,image/jpeg" aria-label="Unggah gambar tanda tangan" onChange={(e) => upload(i, e.target.files?.[0])} />
                  )}
                </td>
                {editing && (
                  <td>
                    {s.id == null ? (
                      <button type="button" className="btn" onClick={() => onChange(signers.filter((_, n) => n !== i))}>Hapus</button>
                    ) : (
                      <button type="button" className="btn" onClick={() => patch(i, { active: !s.active })}>{s.active ? "Nonaktifkan" : "Aktifkan"}</button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <div className="card-b">
          <button type="button" className="btn" onClick={() => onChange([...signers, { id: null, name: "", fileId: null, active: true }])}>
            <Icon name="plus" size={14} /> Tambah penanda tangan
          </button>
        </div>
      )}
    </div>
  );
}
