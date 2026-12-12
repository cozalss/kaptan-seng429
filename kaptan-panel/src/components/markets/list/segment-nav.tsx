import Link from "next/link";
import type { MarketListSegment } from "@/lib/domain/markets";
import { href } from "@/lib/nav";
import { OPINIONS_PATH } from "@/lib/opinions/feed";
import { SEGMENT_TABS } from "./list-words";

/**
 * The tabs are links: the address holds the tab, Back works, a tab can be shared. The page stays where it is when
 * one is chosen (`scroll={false}`), so the strip does not jump. Under 400 px İzlediklerim is a star (its name stays
 * for screen readers) and "Döviz & altın" shortens.
 */
export function SegmentNav({ active }: { active: MarketListSegment }) {
  return (
    <nav aria-label="Piyasa türü" className="mk-tabs">
      <ul>
        {SEGMENT_TABS.map((t, i) => (
          <li key={t.segment}>
            <Link
              href={href.markets(t.segment)}
              scroll={false}
              prefetch={false}
              aria-current={t.segment === active ? "page" : undefined}
              aria-keyshortcuts={String(i + 1)}
              data-star={t.segment === "izlediklerim" || undefined}
              className="mk-tab"
            >
              <span className="mk-tab__long">{t.label}</span>
              <span aria-hidden className="mk-tab__short">
                {t.short}
              </span>
            </Link>
          </li>
        ))}
        <li>
          <Link href={OPINIONS_PATH} prefetch={false} className="mk-tab">
            <span className="mk-tab__long">Kurumlar ne diyor?</span>
            <span aria-hidden className="mk-tab__short">
              Kurumlar
            </span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
