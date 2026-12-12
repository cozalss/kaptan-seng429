import Link from "next/link";
import type { Opinion } from "@/lib/domain/opinions";
import { displayName } from "@/lib/markets/format";
import { href } from "@/lib/nav";
import {
  ageNote,
  changeWord,
  distanceSentence,
  fmtMoney,
  fmtOpinionDate,
  ratingGloss,
  sourceName,
  summaryOf,
} from "@/lib/opinions/words";

/**
 * One institution's opinion, read like a ledger line: the share and the day on the left; on the right the plain
 * sentence, the label with its meaning, the three prices (the target, that day's, today's) and how far today's
 * price is from the target; under it the source and its link. An opinion over a year old is muted and says so.
 * `bare` drops the share column (the share's own page already names it).
 */
export function OpinionRow({
  o,
  price,
  nowMs,
  bare = false,
}: {
  o: Opinion;
  price: number | null;
  nowMs: number;
  bare?: boolean;
}) {
  const age = ageNote(o, nowMs);
  // An old target is not measured against today: the institution may have moved on.
  const distance =
    o.rating === "gorus_yok" || age ? null : distanceSentence(price, o.target);
  const change = changeWord(o.change);
  const when = fmtOpinionDate(o.date);
  return (
    <li
      className="op-row"
      data-old={age ? "" : undefined}
      data-bare={bare || undefined}
    >
      <div className="op-stub">
        {bare ? null : (
          <p className="op-share">
            <Link href={href.market(o.segment, o.code)} className="op-code">
              {o.code}
            </Link>
            <span className="op-name">{displayName(o.name)}</span>
          </p>
        )}
        <p className="op-when">
          <time dateTime={o.date}>{when}</time>
          {change ? (
            <span className="op-change" data-change={o.change}>
              <span aria-hidden>
                {o.change === "up" ? "↑ " : o.change === "down" ? "↓ " : ""}
              </span>
              {change}
            </span>
          ) : null}
        </p>
      </div>
      <div className="op-body">
        <p className="op-summary">{summaryOf(o)}</p>
        <p className="op-gloss">
          <span className="op-label">“{o.rating_raw}”</span>{" "}
          {ratingGloss(o.rating_raw, o.rating)}.
        </p>
        <div className="op-figline">
          <dl className="op-figs">
            <div>
              <dt>Hedef fiyat</dt>
              <dd>
                {o.target === null
                  ? "verilmedi"
                  : fmtMoney(o.target, o.currency)}
              </dd>
            </div>
            <div>
              <dt>O gün</dt>
              <dd>{fmtMoney(o.price_on_date, o.currency)}</dd>
            </div>
            <div>
              <dt>Bugün</dt>
              <dd>{fmtMoney(price, o.currency)}</dd>
            </div>
          </dl>
          {distance ? <p className="op-distance">{distance}</p> : null}
        </div>
        {age ? <p className="op-age">{age}</p> : null}
        <p className="op-foot">
          <span>Kaynak: {sourceName(o.source)}</span>
          <a
            href={o.url}
            target="_blank"
            rel="noopener noreferrer"
            className="op-source"
            aria-label={`Kaynağı aç: ${sourceName(o.source)}, ${o.code}, ${when} (yeni sekmede)`}
          >
            Kaynağı aç <span aria-hidden>↗</span>
          </a>
        </p>
      </div>
    </li>
  );
}
