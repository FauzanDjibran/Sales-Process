"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon, type IconName } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import { KpiTile } from "@/components/ui/kpi-tile";
import { formatNumber } from "@/lib/format";

/** One cell of a Rincian row: text, a line under it, a link, a tag. */
export type QueueCell = { text: string; sub?: string; href?: string; mono?: boolean; tag?: { text: string; tone: string } };

/**
 * A work tile above a register (`Purchasing-Overview-Plan.md`): how many things
 * wait, a line of detail, and its Rincian — the rows behind the figure, each
 * linked to its document. Every figure is prepared by the page, so the tile
 * only draws (plain data crosses into the client).
 */
export type QueueTileData = {
  key: string;
  icon: IconName;
  tone: "t-ok" | "t-warn" | "t-info" | "t-acc" | "t-vio" | "t-bad";
  label: string;
  /** The count, and what it counts (`PR`, `baris`). */
  value: number;
  unit: string;
  detail?: string;
  title: string;
  subtitle: string;
  columns: { label: string; num?: boolean; width?: number }[];
  rows: { key: string; cells: QueueCell[] }[];
  empty: string;
};

/** `lead` is a tile drawn first in the same row (the Saldo Kas & Bank tile). */
export function QueueTiles({ tiles, lead }: { tiles: QueueTileData[]; lead?: React.ReactNode }) {
  return (
    <div className="kpis bud">
      {lead}
      {tiles.map((t) => (
        <QueueTile key={t.key} tile={t} />
      ))}
    </div>
  );
}

function QueueTile({ tile: t }: { tile: QueueTileData }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <KpiTile
        icon={t.icon}
        tone={t.tone}
        label={t.label}
        more="Rincian"
        value={t.value ? `${formatNumber(t.value)} ${t.unit}` : <span className="dash">—</span>}
        detail={t.detail}
        onClick={() => setOpen(true)}
      />
      {open && (
        <Dialog
          open
          icon={t.icon}
          tone="brand"
          width={920}
          title={t.title}
          subtitle={t.subtitle}
          onClose={() => setOpen(false)}
          foot={
            <button className="btn primary" onClick={() => setOpen(false)}>
              Tutup
            </button>
          }
        >
          {t.rows.length ? (
            <div className="tw boxed">
              <table className="grid">
                <thead>
                  <tr>
                    {t.columns.map((c) => (
                      <th key={c.label} className={c.num ? "num" : undefined} style={c.width ? { width: c.width } : undefined}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {t.rows.map((r) => (
                    <tr key={r.key} style={{ cursor: "default" }}>
                      {r.cells.map((c, i) => (
                        <td key={i} className={t.columns[i]?.num ? "num" : undefined}>
                          <Cell cell={c} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty sm">
              <div className="ic">
                <Icon name={t.icon} size={20} />
              </div>
              <h4>{t.empty}</h4>
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}

function Cell({ cell: c }: { cell: QueueCell }) {
  const text = c.href ? (
    <Link className="lab" href={c.href}>
      {c.text}
    </Link>
  ) : c.mono ? (
    <span className="mny">{c.text}</span>
  ) : (
    c.text
  );
  return (
    <>
      {c.sub ? (
        <span className="idc">
          <span className="lab">{text}</span>
          <span className="nm">{c.sub}</span>
        </span>
      ) : (
        text
      )}
      {c.tag && (
        <>
          {" "}
          <span className={`bdg ${c.tag.tone}`}>{c.tag.text}</span>
        </>
      )}
    </>
  );
}
