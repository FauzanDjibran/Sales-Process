// What the application gets from Next and the server, answered in the page.
import { createContext, useContext } from "react";
import { useToast } from "@/components/ui/toast";
import { LOTS, qtyEntries } from "./data.js";

export const Nav = createContext({ url: "/", go: () => {} });
/** The catalogue does not know the new slugs yet, so it files them under /finance. */
const local = (href) => href.replace("/finance/report/", "/production/report/");
const OPENS = /^\/production\/report\//;

export const usePathname = () => useContext(Nav).url.split("?")[0];
/** Saldo Nilai borrows Saldo Produksi's filter, which pushes to its own report: stay on the one with values, unless the Jumlah / Nilai switch asked. */
export const useRouter = () => { const { url, go } = useContext(Nav); return { push: (href) => go(url.includes("/wip-value") && !href.includes("pair=1") ? local(href).replace("/wip-balance", "/wip-value") : local(href)) }; };

export default function Link({ href, onClick, children, ...rest }) {
  const { go } = useContext(Nav);
  const toast = useToast();
  return (
    <a
      {...rest}
      href="#"
      onClick={(e) => {
        e.preventDefault();
        onClick?.(e);
        if (OPENS.test(local(href))) go(local(href));
        else toast("Tidak ada di simulasi", "Hanya laporan produksi yang bisa dibuka di sini.");
      }}
    >
      {children}
    </a>
  );
}

export const findProductionLot = async (no) => {
  const lot = [...LOTS.values()].find((l) => l.no.toLowerCase() === no.trim().toLowerCase());
  return lot ? { ok: true, no: lot.no } : { ok: false, error: `No. Stok ${no.trim()} tidak ditemukan.` };
};
export const loadProductionCardEntries = async (kind, id, filter, from, to) => ({ ok: true, entries: qtyEntries(kind, id, filter, from, to), next: null });
export const loadStockCardEntries = async () => ({ ok: true, entries: [], next: null });
export const logout = () => {};
