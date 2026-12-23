"use client";

import { useEffect, useState } from "react";
import { Combobox } from "@/components/ui/combobox";
import { Field } from "@/components/ui/form";
import { loadRegions } from "@/app/actions/region";
import type { RegionLevel, RegionOption } from "@/lib/erp/partner";
import type { RefOption } from "@/lib/erp/records";

/** The part of an address the region pickers own; the Partner's AddressDraft extends it. */
export type RegionValue = {
  provinceId: number | null;
  cityId: number | null;
  districtId: number | null;
  villageId: number | null;
  provinceName: string;
  cityName: string;
  districtName: string;
  villageName: string;
  postalCode: string;
};

export const NO_REGION: RegionValue = {
  provinceId: null,
  cityId: null,
  districtId: null,
  villageId: null,
  provinceName: "",
  cityName: "",
  districtName: "",
  villageName: "",
  postalCode: "",
};

const toOptions = (rows: RegionOption[], withPostal = false): RefOption[] =>
  rows.map((r) => ({
    id: r.id,
    // A kelurahan's kode pos is the one code worth showing beside its name.
    label: withPostal ? r.postalCode ?? "" : "",
    name: r.name,
    active: true,
  }));

/**
 * Negara → Provinsi → Kota / Kabupaten → Kecamatan → Kelurahan / Desa and the
 * kode pos that follows it, shared by the Partner's address dialog and the
 * company's address (P39, P412). Choosing a level empties everything beneath
 * it, so a kecamatan of another kota cannot survive the change.
 */
export function RegionFields({
  value,
  onChange,
  errors = {},
  required = true,
}: {
  value: RegionValue;
  onChange: (patch: Partial<RegionValue>) => void;
  errors?: Record<string, string>;
  required?: boolean;
}) {
  const [lists, setLists] = useState<Record<RegionLevel, RegionOption[]>>({
    province: [],
    city: [],
    district: [],
    village: [],
  });
  const fetchLevel = async (level: RegionLevel, parentId: number | null) => {
    const rows = await loadRegions(level, parentId);
    setLists((l) => ({ ...l, [level]: rows }));
  };

  // Every list the saved choice needs, once, when the fields open.
  const { provinceId, cityId, districtId } = value;
  useEffect(() => {
    let alive = true;
    const none = Promise.resolve<RegionOption[]>([]);
    Promise.all([
      loadRegions("province", null),
      provinceId ? loadRegions("city", provinceId) : none,
      cityId ? loadRegions("district", cityId) : none,
      districtId ? loadRegions("village", districtId) : none,
    ]).then(([province, city, district, village]) => {
      if (alive) setLists({ province, city, district, village });
    });
    return () => {
      alive = false;
    };
    // The lists are fetched for the choice as it opens; later picks fetch their own level.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nameOf = (level: RegionLevel, id: number | null) =>
    lists[level].find((r) => r.id === id)?.name ?? "";

  const pickProvince = (id: number | null) => {
    onChange({
      ...NO_REGION,
      provinceId: id,
      provinceName: nameOf("province", id),
    });
    setLists((l) => ({ ...l, city: [], district: [], village: [] }));
    if (id) void fetchLevel("city", id);
  };
  const pickCity = (id: number | null) => {
    onChange({
      ...NO_REGION,
      provinceId: value.provinceId,
      provinceName: value.provinceName,
      cityId: id,
      cityName: nameOf("city", id),
    });
    setLists((l) => ({ ...l, district: [], village: [] }));
    if (id) void fetchLevel("district", id);
  };
  const pickDistrict = (id: number | null) => {
    onChange({
      ...NO_REGION,
      provinceId: value.provinceId,
      provinceName: value.provinceName,
      cityId: value.cityId,
      cityName: value.cityName,
      districtId: id,
      districtName: nameOf("district", id),
    });
    setLists((l) => ({ ...l, village: [] }));
    if (id) void fetchLevel("village", id);
  };
  const pickVillage = (id: number | null) => {
    const v = lists.village.find((r) => r.id === id);
    onChange({ villageId: id, villageName: v?.name ?? "", postalCode: v?.postalCode ?? "" });
  };

  return (
    <>
      <Field label="Negara" span={6}>
        <div className="ro">Indonesia</div>
      </Field>
      <Field label="Provinsi" span={6} required={required} error={errors.province}>
        <Combobox
          value={value.provinceId}
          options={toOptions(lists.province)}
          placeholder="Pilih Provinsi…"
          invalid={Boolean(errors.province)}
          onChange={pickProvince}
        />
      </Field>
      <Field label="Kota / Kabupaten" span={6} required={required} error={errors.city}>
        <Combobox
          value={value.cityId}
          options={toOptions(lists.city)}
          placeholder="Pilih Kota / Kabupaten…"
          invalid={Boolean(errors.city)}
          waitingFor={value.provinceId ? null : "Pilih Provinsi dulu…"}
          onChange={pickCity}
        />
      </Field>
      <Field label="Kecamatan" span={6} required={required} error={errors.district}>
        <Combobox
          value={value.districtId}
          options={toOptions(lists.district)}
          placeholder="Pilih Kecamatan…"
          invalid={Boolean(errors.district)}
          waitingFor={value.cityId ? null : "Pilih Kota / Kabupaten dulu…"}
          onChange={pickDistrict}
        />
      </Field>
      <Field label="Kelurahan / Desa" span={6} required={required} error={errors.village}>
        <Combobox
          value={value.villageId}
          options={toOptions(lists.village, true)}
          placeholder="Pilih Kelurahan / Desa…"
          invalid={Boolean(errors.village)}
          waitingFor={value.districtId ? null : "Pilih Kecamatan dulu…"}
          onChange={pickVillage}
        />
      </Field>
      <Field label="Kode Pos" span={6} help="mengikuti kelurahan">
        {value.postalCode ? (
          <div className="ro">
            <span className="lab">{value.postalCode}</span>
          </div>
        ) : (
          <div className="ro nil">{value.villageId ? "tidak ada di data" : "menunggu kelurahan"}</div>
        )}
      </Field>
    </>
  );
}
