import type { MarketBadge, MarketCurrency, MarketSegment } from "@/lib/domain/markets";
import { ISSUERS } from "@/mocks/issuers";
import { createRng } from "@/mocks/rng";
import type { MarketVenue } from "./markets-clock";

/**
 * The test double's instruments. Every share, coin and company is made up (PANEL-CONTRACT §5): BIST codes start with
 * the double's fictional families (ORN, DMO, TMS, KRG, MSL, FRZ) and never match a real BIST code; US companies and
 * coins carry the same family names. Indices, currencies, gold and Bitcoin keep their own names: they are not companies.
 */
export interface Instrument {
  segment: MarketSegment;
  code: string;
  name: string;
  currency: MarketCurrency;
  /** Where it trades (an index trades where its shares do). */
  venue: MarketVenue;
  /** The level the price moves around. */
  base: number;
  /** Daily move size (log units). */
  sigma: number;
  /** Money traded on a full day, in `currency`; null = not counted (FX, indices). */
  turnover: number | null;
  /** Shares outstanding (market value = price × shares); null = no market value. */
  shares: number | null;
  sector: string | null;
  badges: readonly MarketBadge[];
  /** No price today at all ("Bugün işlem görmedi"). */
  silent?: boolean;
}

const FAMILIES: ReadonlyArray<readonly [string, string]> = [
  ["ORN", "MİSAL"],
  ["DMO", "DOĞU"],
  ["TMS", "TOROS"],
  ["KRG", "KORU"],
  ["MSL", "MİSAL"],
  ["FRZ", "FARAZİ"],
];
const PLACES = ["ANADOLU", "EGE", "MARMARA", "KARADENİZ", "TRAKYA", "AKDENİZ", "BOĞAZİÇİ", "YAYLA"] as const;
const SECTORS: ReadonlyArray<readonly [string, string]> = [
  ["Banka", "BANKASI"],
  ["Enerji", "ENERJİ"],
  ["Gıda", "GIDA"],
  ["İnşaat", "İNŞAAT"],
  ["Kimya", "KİMYA"],
  ["Metal", "METAL"],
  ["Tekstil", "TEKSTİL"],
  ["Teknoloji", "BİLİŞİM"],
  ["Ulaştırma", "TAŞIMACILIK"],
  ["Perakende", "MAĞAZACILIK"],
  ["Sağlık", "SAĞLIK"],
  ["Makine", "MAKİNE"],
  ["GYO", "GAYRİMENKUL YO"],
  ["Sigorta", "SİGORTA"],
  ["Holding", "HOLDİNG"],
  ["Otomotiv", "OTOMOTİV"],
  ["Telekom", "İLETİŞİM"],
  ["Turizm", "TURİZM"],
];
const LETTERS = "ABCDEFGHIJKLMNOPRSTUVYZ";
/** Real BIST codes that the families could spell: never generated. */
const REAL_CODES = new Set(["KRGYO", "TMSN"]);
export const BIST_SHARE_COUNT = 629;

/** Active measures on a few made-up shares, worded as the API words them. */
const BADGE_WORDS: Readonly<Record<MarketBadge["kind"], string>> = {
  tedbir: "Tedbirli",
  brut_takas: "Brüt takas",
  aciga_satis_yasak: "Açığa satış yasak",
  kredili_yasak: "Kredili işlem yasak",
  tek_fiyat: "Tek fiyat",
  durdurma: "İşlemleri durduruldu",
};
const badge = (kind: MarketBadge["kind"]): MarketBadge => ({ kind, label_tr: BADGE_WORDS[kind] });

function curatedBist(): Instrument[] {
  const rng = createRng(1907);
  return ISSUERS.map((i) => ({
    segment: "bist" as const,
    code: i.ticker,
    name: i.name,
    currency: "TRY" as const,
    venue: "bist" as const,
    base: i.price,
    sigma: 0.018,
    turnover: i.adv20Try * rng.float(2.2, 4.5),
    shares: Math.round((i.adv20Try * rng.float(60, 260)) / i.price),
    sector: i.sector,
    badges: i.ticker === "FRZTS" ? [badge("tedbir"), badge("brut_takas")] : [],
  }));
}

function generatedBist(taken: ReadonlySet<string>): Instrument[] {
  const rng = createRng(2027);
  const out: Instrument[] = [];
  const seen = new Set(taken);
  const kinds = Object.keys(BADGE_WORDS) as MarketBadge["kind"][];
  while (out.length < BIST_SHARE_COUNT - ISSUERS.length) {
    const [prefix, family] = rng.pick(FAMILIES);
    const code = `${prefix}${rng.pick([...LETTERS])}${rng.pick([...LETTERS])}`;
    if (seen.has(code) || REAL_CODES.has(code)) continue;
    seen.add(code);
    const [sector, word] = rng.pick(SECTORS);
    const n = out.length;
    const price = Math.round(Math.exp(rng.normal(3.1, 1.05)) * 100) / 100;
    out.push({
      segment: "bist",
      code,
      name: `${family} ${rng.pick(PLACES)} ${word} A.Ş.`,
      currency: "TRY",
      venue: "bist",
      base: Math.max(0.6, price),
      sigma: rng.float(0.01, 0.022),
      turnover: Math.exp(rng.normal(17.2, 1.6)),
      shares: Math.round(Math.exp(rng.normal(19.2, 1.2))),
      // Every 37th share has no sector on record: the heat map files it under "Diğer".
      sector: n % 37 === 5 ? null : sector,
      badges: n % 71 === 3 ? [badge(kinds[(n / 71) % kinds.length | 0] ?? "tedbir")] : [],
      silent: n === 211 || n === 402,
    });
  }
  return out;
}

const US_FAMILIES: ReadonlyArray<readonly [string, string]> = [
  ["FRZ", "Farazi"],
  ["KRG", "Koru"],
  ["TMS", "Toros"],
  ["MSL", "Misal"],
  ["DMO", "Dogu"],
];
const US_KINDS: ReadonlyArray<readonly [string, string, string]> = [
  ["R", "Robotics", "Teknoloji"],
  ["S", "Semiconductor", "Yarı iletken"],
  ["C", "Cloud", "Yazılım"],
  ["P", "Pharma", "Sağlık"],
  ["M", "Motors", "Otomotiv"],
  ["B", "Bancorp", "Banka"],
  ["E", "Energy", "Enerji"],
  ["H", "Health", "Sağlık"],
  ["G", "Games", "Eğlence"],
  ["A", "Aerospace", "Havacılık"],
];
const COIN_KINDS: ReadonlyArray<readonly [string, string]> = [
  ["K", "Coin"],
  ["T", "Token"],
  ["N", "Chain"],
  ["W", "Swap"],
  ["Y", "Pay"],
  ["X", "Net"],
];

function usShares(): Instrument[] {
  const rng = createRng(1776);
  return US_FAMILIES.flatMap(([prefix, family]) =>
    US_KINDS.map(([letter, kind, sector]) => {
      const price = Math.round(Math.exp(rng.normal(4.6, 0.9)) * 100) / 100;
      return {
        segment: "abd" as const,
        code: `${prefix}${letter}`,
        name: `${family} ${kind}`,
        currency: "USD" as const,
        venue: "abd" as const,
        base: price,
        sigma: rng.float(0.008, 0.02),
        turnover: Math.exp(rng.normal(20.5, 1.1)),
        shares: Math.round(Math.exp(rng.normal(20.8, 0.9))),
        sector,
        badges: [],
      };
    }),
  );
}

function coins(): Instrument[] {
  const rng = createRng(2009);
  const made = US_FAMILIES.flatMap(([prefix, family]) =>
    COIN_KINDS.map(([letter, kind]) => ({
      segment: "kripto" as const,
      code: `${prefix}${letter}`,
      name: `${family} ${kind}`,
      currency: "USD" as const,
      venue: "kripto" as const,
      // Coins range from a few dollars to a tiny fraction of a cent.
      base: Math.exp(rng.normal(0, 4.2)),
      sigma: rng.float(0.02, 0.04),
      turnover: Math.exp(rng.normal(18.5, 1.4)),
      shares: Math.round(Math.exp(rng.normal(21, 2))),
      sector: null,
      badges: [],
    })),
  ).slice(0, 29);
  const btc: Instrument = { segment: "kripto", code: "BTC", name: "Bitcoin", currency: "USD", venue: "kripto", base: 97_400, sigma: 0.02, turnover: 31e9, shares: 19_800_000, sector: null, badges: [] };
  return [btc, ...made];
}

const index = (code: string, name: string, venue: "bist" | "abd", base: number, currency: MarketCurrency): Instrument => ({
  segment: "endeks",
  code,
  name,
  currency,
  venue,
  base,
  sigma: 0.011,
  turnover: null,
  shares: null,
  sector: null,
  badges: [],
});
const fx = (code: string, name: string, base: number, sigma: number, currency: MarketCurrency = "TRY"): Instrument => ({
  segment: "doviz",
  code,
  name,
  currency,
  venue: "doviz",
  base,
  sigma,
  turnover: null,
  shares: null,
  sector: null,
  badges: [],
});

/** Grams in a troy ounce: gram altın = ons price × dollar rate ÷ this. */
export const TROY_OUNCE_G = 31.1034768;

export const BIST_INDICES: readonly Instrument[] = [index("XU100", "BIST 100", "bist", 10_842.5, "TRY"), index("XU030", "BIST 30", "bist", 11_760, "TRY")];
export const US_INDICES: readonly Instrument[] = [index("SPX", "S&P 500", "abd", 6_120, "USD"), index("NDX", "Nasdaq 100", "abd", 21_800, "USD"), index("DJI", "Dow Jones", "abd", 44_250, "USD")];
export const FX: readonly Instrument[] = [fx("USDTRY", "Dolar", 34.21, 0.004), fx("EURTRY", "Euro", 35.42, 0.005), fx("GBPTRY", "Sterlin", 42.86, 0.005), fx("ALTIN", "Gram altın", 34.21 * 2_650 / TROY_OUNCE_G, 0.008), fx("ONS", "Ons altın", 2_650, 0.008, "USD")];

const CURATED = curatedBist();
export const BIST_SHARES: readonly Instrument[] = [...CURATED, ...generatedBist(new Set(CURATED.map((i) => i.code)))];
export const US_SHARES: readonly Instrument[] = usShares();
export const COINS: readonly Instrument[] = coins();

export const ALL_INSTRUMENTS: readonly Instrument[] = [...BIST_INDICES, ...BIST_SHARES, ...US_INDICES, ...US_SHARES, ...COINS, ...FX];

const BY_KEY = new Map(ALL_INSTRUMENTS.map((i) => [`${i.segment}:${i.code}`, i]));

export function findInstrument(segment: MarketSegment, code: string): Instrument | null {
  return BY_KEY.get(`${segment}:${code}`) ?? null;
}

/** The six of the header strip, in order. */
export const OVERVIEW_KEYS: ReadonlyArray<readonly [MarketSegment, string]> = [
  ["endeks", "XU100"],
  ["endeks", "SPX"],
  ["endeks", "NDX"],
  ["kripto", "BTC"],
  ["doviz", "USDTRY"],
  ["doviz", "ALTIN"],
];

/** What each tab lists, indices first. */
export const SEGMENT_INSTRUMENTS = {
  bist: [...BIST_INDICES, ...BIST_SHARES],
  abd: [...US_INDICES, ...US_SHARES],
  kripto: COINS,
  doviz: FX,
} as const;
