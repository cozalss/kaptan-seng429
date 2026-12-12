import type { Venue } from "./time";

/**
 * When each market is known to open, for the closed-market wait (`closedWaitMs`): Borsa İstanbul's opening session
 * at 09:40 Istanbul on weekdays; the US pre-market at 04:00 and the open at 09:30 New York on weekdays (New York's own
 * summer time); FX and gold on Sunday 17:00 New York. Crypto never closes. Holidays are not known here: on a holiday
 * the panel asks a few extra times around the usual opening, then waits again. Pure.
 */
interface Opening {
  zone: string;
  hour: number;
  minute: number;
  /** 0 = Sunday … 6 = Saturday, in the market's own zone. */
  days: readonly number[];
}

const WEEKDAYS = [1, 2, 3, 4, 5] as const;
const OPENINGS: Readonly<Record<Venue, readonly Opening[]>> = {
  bist: [{ zone: "Europe/Istanbul", hour: 9, minute: 40, days: WEEKDAYS }],
  abd: [
    { zone: "America/New_York", hour: 4, minute: 0, days: WEEKDAYS },
    { zone: "America/New_York", hour: 9, minute: 30, days: WEEKDAYS },
  ],
  doviz: [{ zone: "America/New_York", hour: 17, minute: 0, days: [0] }],
  kripto: [],
};

const DAY = 86_400_000;
const LOOK_DAYS = 8;

const zoneFormats = new Map<string, Intl.DateTimeFormat>();
function zoneFormat(zone: string): Intl.DateTimeFormat {
  let f = zoneFormats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    zoneFormats.set(zone, f);
  }
  return f;
}

/** The zone's wall clock at an instant, read as if it were UTC (so its offset is the difference). */
function wallAsUtc(ms: number, zone: string): number {
  const p = Object.fromEntries(zoneFormat(zone).formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year ?? 0, (p.month ?? 1) - 1, p.day ?? 1, p.hour ?? 0, p.minute ?? 0, p.second ?? 0);
}

/** The instant a wall-clock time (given as UTC fields) happens in `zone`. */
function zonedInstant(wallUtc: number, zone: string): number {
  const first = wallUtc - (wallAsUtc(wallUtc, zone) - wallUtc);
  return wallUtc - (wallAsUtc(first, zone) - first);
}

/** The known openings of a venue from a day before `nowMs` to a week after it, oldest first. */
export function openingsAround(venue: Venue, nowMs: number): number[] {
  const out: number[] = [];
  for (const o of OPENINGS[venue]) {
    const today = Math.floor(wallAsUtc(nowMs, o.zone) / DAY) * DAY;
    for (let d = -1; d <= LOOK_DAYS; d++) {
      const day = today + d * DAY;
      if (!o.days.includes(new Date(day).getUTCDay())) continue;
      out.push(zonedInstant(day + (o.hour * 60 + o.minute) * 60_000, o.zone));
    }
  }
  return out.sort((a, b) => a - b);
}
