import { Icon } from "@/components/icon";

/** Cetak: opens the document's PDF in a new tab (P428). */
export function PrintLink({ doc, id }: { doc: "sales-advance" | "sales-invoice"; id: number }) {
  return (
    <a className="btn" href={`/api/print/${doc}/${id}`} target="_blank" rel="noopener">
      <Icon name="print" size={15} /> Cetak
    </a>
  );
}
