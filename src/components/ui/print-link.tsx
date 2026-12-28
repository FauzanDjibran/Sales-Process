import type { ReactNode } from "react";
import { Icon } from "@/components/icon";
import type { ActionTone } from "@/lib/erp/header-actions";
import { isPrintable, type PrintDoc } from "@/lib/erp/print-shape";

type HeaderButton = { key: string; tone: ActionTone; node: ReactNode };

/** A document's header buttons with Cetak among them once it may be printed: after the danger ones, as a neutral button sits (P428). */
export function withPrint(buttons: HeaderButton[], doc: PrintDoc, id: number, status: string): HeaderButton[] {
  if (!isPrintable(doc, status)) return buttons;
  const at = buttons.findIndex((b) => b.tone !== "danger");
  const print: HeaderButton = {
    key: "print",
    tone: "neutral",
    node: (
      <a key="print" className="btn" href={`/api/print/${doc}/${id}`} target="_blank" rel="noopener">
        <Icon name="print" size={15} /> Cetak
      </a>
    ),
  };
  return buttons.toSpliced(at < 0 ? buttons.length : at, 0, print);
}
