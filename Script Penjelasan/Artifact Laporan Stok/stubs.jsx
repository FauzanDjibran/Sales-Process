// What the application gets from Next and the server, answered in the page.
import { createContext, useContext } from "react";
import { useToast } from "@/components/ui/toast";
import { stockEntries } from "./data.js";

export const Nav = createContext({ url: "/", go: () => {} });
const REPORTS = /^\/inventory\/report\/stock-/;

export const usePathname = () => useContext(Nav).url.split("?")[0];
export const useRouter = () => ({ push: useContext(Nav).go });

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
        if (REPORTS.test(href)) go(href);
        else toast("Tidak ada di simulasi", "Hanya keempat laporan stok dan nilai yang bisa dibuka di sini.");
      }}
    >
      {children}
    </a>
  );
}

export const loadStockCardEntries = async (filter, from, to, lotNos) => ({ ok: true, entries: stockEntries(filter, from, to, lotNos), next: null });
export const logout = () => {};
