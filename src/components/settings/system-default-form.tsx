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
import { CollectionCard, RowActions, type CollectionTabProps } from "@/components/master/collection-tab";
import { Dialog } from "@/components/ui/dialog";
import { NO_REGION, RegionFields, type RegionValue } from "@/components/master/region-fields";
import { formatNumber } from "@/lib/format";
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
  companyRegion,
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
  /** Profil Perusahaan only: the chain of the saved kelurahan. */
  companyRegion?: RegionValue | null;
}) {
  const text = PAGE_TEXT[page];
  const toast = useToast();
  const [values, setValues] = useState<SystemDefaultValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [region, setRegion] = useState<RegionValue>(companyRegion ?? NO_REGION);
  const pickRegion = (patch: Partial<RegionValue>) => {
    const next = { ...region, ...patch };
    setRegion(next);
    set("company_village_id", next.villageId ? String(next.villageId) : null);
  };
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
      setErrors({ _signers: Object.values(signed.errors).join(" ") });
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
    setRegion(companyRegion ?? NO_REGION);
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
                {group.key === "company_address" && (
                  editing ? (
                    <RegionFields value={region} onChange={pickRegion} required={false} />
                  ) : (
                    <Field label="Wilayah" span={12}>
                      {region.villageId ? (
                        <div className="ro">
                          {[region.villageName, region.districtName, region.cityName, region.provinceName, region.postalCode]
                            .filter(Boolean)
                            .join(", ")}
                        </div>
                      ) : (
                        <div className="ro nil">belum diatur</div>
                      )}
                    </Field>
                  )
                )}
                {systemDefaultsIn(group.key).filter((d) => d.key !== "company_village_id").map((def) => {
                  const value = values[def.key];
                  const list = options[def.key] ?? [];
                  return (
                    <Field
                      key={def.key}
                      label={def.name}
                      span={def.key === "company_address" ? 12 : 4}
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
                        editing ? (
                          <input
                            className={`inp${errors[def.key] ? " bad" : ""}`}
                            value={value ?? ""}
                            aria-label={def.name}
                            onChange={(e) => set(def.key, e.target.value)}
                            autoComplete="off"
                          />
                        ) : value ? (
                          <div className="ro">{value}</div>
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
            bad: Boolean(errors._signers),
            content: (
              <SignersTab signers={signers} editing={editing} error={errors._signers} onChange={setSignerList} />
            ),
          });
        }
        return <FormTabs tabs={sections} />;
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

/** The people who may sign a printed document; each is placed on a document type in Tanda Tangan Dokumen (P412). Only the name is required. */
function SignersTab({ signers, editing, error, onChange }: Omit<CollectionTabProps<SignerInput>, "items"> & { signers: SignerInput[] }) {
  // The row being edited and its index, or a fresh one; null when closed.
  const [open, setOpen] = useState<{ index: number; row: SignerInput } | null>(null);
  const add = () => setOpen({ index: -1, row: { id: null, name: "", fileId: null, active: true } });
  const apply = (row: SignerInput) => {
    onChange(open && open.index >= 0 ? signers.map((s, n) => (n === open.index ? row : s)) : [...signers, row]);
    setOpen(null);
  };
  return (
    <CollectionCard
      icon="pen"
      title="Tanda Tangan"
      desc="Orang yang berwenang menandatangani dokumen; gambar tanda tangan boleh kosong dan tercetak sebagai garis kosong."
      editing={editing}
      addLabel="Tambah Penanda Tangan"
      onAdd={add}
      error={error}
    >
      {signers.length === 0 ? (
        <div className="empty sm">
          <div className="ic">
            <Icon name="pen" size={18} />
          </div>
          <h4>Belum ada penanda tangan</h4>
        </div>
      ) : (
        <div className="tw">
          <table className="grid coll">
            <thead>
              <tr>
                <th style={{ width: 44 }}>No</th>
                <th>Nama</th>
                <th style={{ width: 200 }}>Tanda Tangan</th>
                <th style={{ width: 110 }}>Status</th>
                {editing && <th style={{ width: 72 }} />}
              </tr>
            </thead>
            <tbody>
              {signers.map((s, i) => (
                <tr
                  key={s.id ?? `new${i}`}
                  className={editing ? "ed" : undefined}
                  onClick={editing ? () => setOpen({ index: i, row: s }) : undefined}
                >
                  <td className="no">{i + 1}</td>
                  <td>{s.name}</td>
                  <td>
                    {s.fileId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/api/files/${s.fileId}`} alt={`Tanda tangan ${s.name}`} style={{ maxHeight: 36, maxWidth: 140 }} />
                    ) : (
                      <span className="dash">—</span>
                    )}
                  </td>
                  <td>
                    <span className={`bdg ${s.active ? "t-ok" : "t-mute"}`}>{s.active ? "Aktif" : "Nonaktif"}</span>
                  </td>
                  {editing && (
                    <td>
                      <RowActions
                        onEdit={() => setOpen({ index: i, row: s })}
                        onRemove={() => onChange(signers.filter((_, n) => n !== i))}
                        removeBlocked={s.id == null ? undefined : "Penanda tangan tidak dihapus; nonaktifkan lewat Ubah"}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <SignerDialog initial={open.row} isNew={open.index < 0} onCancel={() => setOpen(null)} onApply={apply} />}
    </CollectionCard>
  );
}

function SignerDialog({
  initial,
  isNew,
  onCancel,
  onApply,
}: {
  initial: SignerInput;
  isNew: boolean;
  onCancel: () => void;
  onApply: (s: SignerInput) => void;
}) {
  const [s, setS] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    const result = await uploadImage(fd);
    setBusy(false);
    if (result.ok) {
      setS((x) => ({ ...x, fileId: result.id }));
      setError(null);
    } else setError(result.error);
  };
  const submit = () => {
    if (!s.name.trim()) return setError("Nama wajib diisi.");
    onApply({ ...s, name: s.name.trim() });
  };
  return (
    <Dialog
      open
      icon="pen"
      title={isNew ? "Tambah Penanda Tangan" : "Ubah Penanda Tangan"}
      width={560}
      onClose={onCancel}
      foot={
        <>
          <span className="fnote">Tersimpan ke database saat Profil Perusahaan disimpan.</span>
          <button className="btn" onClick={onCancel}>
            Batal
          </button>
          <button className="btn primary" onClick={submit} disabled={busy}>
            <Icon name="check" size={15} /> {isNew ? "Tambahkan" : "Perbarui"}
          </button>
        </>
      }
    >
      <FormRow>
        <Field label="Nama" span={12} required error={error && !s.name.trim() ? error : undefined}>
          <input className="inp" value={s.name} aria-label="Nama" autoComplete="off" onChange={(e) => setS((x) => ({ ...x, name: e.target.value }))} />
        </Field>
        <Field label="Gambar Tanda Tangan" span={12} help="PNG atau JPG; kosong tercetak sebagai garis kosong" error={error && s.name.trim() ? error : undefined}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {s.fileId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/files/${s.fileId}`} alt="Tanda tangan" style={{ maxHeight: 48, maxWidth: 160 }} />
            )}
            <input type="file" accept="image/png,image/jpeg" aria-label="Unggah gambar tanda tangan" disabled={busy} onChange={(e) => upload(e.target.files?.[0])} />
            {s.fileId && (
              <button type="button" className="btn" onClick={() => setS((x) => ({ ...x, fileId: null }))}>
                Hapus
              </button>
            )}
          </div>
        </Field>
        {!isNew && (
          <Field label="Status" span={12}>
            <label className="chk sm">
              <input type="checkbox" checked={s.active} onChange={(e) => setS((x) => ({ ...x, active: e.target.checked }))} />
              <span>
                <span className="ct">Aktif (dapat dipilih pada dokumen)</span>
              </span>
            </label>
          </Field>
        )}
      </FormRow>
    </Dialog>
  );
}
