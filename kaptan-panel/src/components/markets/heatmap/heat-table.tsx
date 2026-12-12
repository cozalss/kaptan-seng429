"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { HeatmapSector } from "@/lib/domain/markets";
import { changeWords, displayName, fmtBigMoney, fmtChangePct } from "@/lib/markets/format";
import { href } from "@/lib/nav";
import { weightedChange } from "./heatmap-layout";

function signTone(pct: number | null): string {
  if (pct === null || fmtChangePct(pct) === "%0,00") return "text-ink";
  return pct > 0 ? "text-gain" : "text-loss";
}

/** Sectors by size, companies by size inside each: the order the map draws them in. */
function ordered(sectors: readonly HeatmapSector[]) {
  return sectors
    .map((s) => ({ name: s.name, change: weightedChange(s.items), total: s.items.reduce((n, i) => n + i.market_cap, 0), items: [...s.items].sort((a, b) => b.market_cap - a.market_cap) }))
    .filter((s) => s.total > 0)
    .sort((a, b) => b.total - a.total);
}

/**
 * The heat map's numbers as a table, folded away under the map. Built only when opened: 600 rows nobody asked for
 * would only slow the map down.
 */
export function HeatTable({ sectors }: { sectors: readonly HeatmapSector[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="mkh-alt" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="mkh-alt__summary">Isı haritasını tablo olarak gör</summary>
      {open ? <Table sectors={sectors} /> : null}
    </details>
  );
}

function Table({ sectors }: { sectors: readonly HeatmapSector[] }) {
  const groups = useMemo(() => ordered(sectors), [sectors]);
  return (
    <div className="mkh-alt__scroll">
      <table className="mkh-table">
        <caption className="sr-only">BIST şirketleri, sektör sektör: bugünkü değişim ve borsadaki değer</caption>
        <thead>
          <tr>
            <th scope="col">Şirket</th>
            <th scope="col" className="num">
              Bugün
            </th>
            <th scope="col" className="num">
              Borsadaki değeri
            </th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.name}>
            <tr className="mkh-table__sector">
              <th scope="rowgroup">{g.name}</th>
              <td className={`num ${signTone(g.change)}`}>
                <span aria-hidden>{fmtChangePct(g.change)}</span>
                <span className="sr-only">{changeWords(g.change)}</span>
              </td>
              <td className="num">{fmtBigMoney(g.total, "TRY")}</td>
            </tr>
            {g.items.map((i) => (
              <tr key={i.code}>
                <th scope="row">
                  <Link href={href.market("bist", i.code)} prefetch={false} className="mkh-table__link">
                    <span className="font-semibold">{i.code}</span> <span className="text-ink-soft">{displayName(i.name)}</span>
                  </Link>
                </th>
                <td className={`num ${signTone(i.change_pct)}`}>
                  <span aria-hidden>{fmtChangePct(i.change_pct)}</span>
                  <span className="sr-only">{changeWords(i.change_pct)}</span>
                </td>
                <td className="num">{fmtBigMoney(i.market_cap, "TRY")}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
