"""What the markets page lists besides BIST shares: indices, ~50 US names, ~30 coins, the lira's rates and gold.

Every entry knows its segment, the feed whose snapshot holds its quote, the provider symbol of that quote, the
session it follows and where its chart comes from. BIST shares and US symbols found by search are built on the fly
(`bist_share`, `us_stock`). Names are what a Turkish reader expects ("Dolar", "Gram altın", "Bitcoin").
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal
from typing import Final, Literal

from kaptan.markets.gold import TROY_OUNCE_G
from kaptan.markets.models import BIST_SHARE_RE, CODE_RE, Currency, Feed, Segment
from kaptan.markets.sessions import SessionKind

ChartSource = Literal["yahoo", "binance"]


@dataclass(frozen=True, slots=True)
class Instrument:
    segment: Segment
    code: str
    name: str
    currency: Currency
    feed: Feed
    symbol: str  # the quote's key in its feed's provider answer
    session: SessionKind
    chart: ChartSource
    chart_symbol: str
    chart_divisor: Decimal | None = None  # gram gold from an ounce-priced line

    @property
    def key(self) -> str:
        return f"{self.segment}:{self.code}"

    @property
    def is_bist_share(self) -> bool:
        return self.segment == "bist"


def bist_share(code: str, name: str) -> Instrument:
    symbol = f"{code}.IS"
    return Instrument("bist", code, name, "TRY", "bist", symbol, "bist", "yahoo", symbol)


def us_stock(code: str, name: str) -> Instrument:
    return Instrument("abd", code, name, "USD", "abd", code, "us", "yahoo", code)


def _index(code: str, name: str, symbol: str, *, bist: bool) -> Instrument:
    feed: Feed = "bist" if bist else "abd"
    session: SessionKind = "bist" if bist else "us_index"
    return Instrument("endeks", code, name, "TRY" if bist else "USD", feed, symbol, session, "yahoo", symbol)


def _coin(code: str, name: str) -> Instrument:
    pair = f"{code}USDT"
    return Instrument("kripto", code, name, "USD", "kripto", pair, "crypto", "binance", pair)


def _fx(code: str, name: str, symbol: str) -> Instrument:
    return Instrument("doviz", code, name, "TRY", "doviz", symbol, "fx", "yahoo", symbol)


BIST_INDICES: Final = (
    _index("XU100", "BIST 100", "XU100.IS", bist=True),
    _index("XU030", "BIST 30", "XU030.IS", bist=True),
)
US_INDICES: Final = (
    _index("SPX", "S&P 500", "^GSPC", bist=False),
    _index("NDX", "Nasdaq 100", "^NDX", bist=False),
    _index("DJI", "Dow Jones", "^DJI", bist=False),
)
_US_NAMES: Final = (
    ("AAPL", "Apple"), ("MSFT", "Microsoft"), ("NVDA", "NVIDIA"), ("AMZN", "Amazon"), ("GOOGL", "Alphabet (Google)"),
    ("META", "Meta"), ("TSLA", "Tesla"), ("BRK-B", "Berkshire Hathaway B"), ("AVGO", "Broadcom"),
    ("JPM", "JPMorgan Chase"), ("V", "Visa"), ("MA", "Mastercard"), ("LLY", "Eli Lilly"), ("UNH", "UnitedHealth"),
    ("XOM", "ExxonMobil"), ("JNJ", "Johnson & Johnson"), ("WMT", "Walmart"), ("PG", "Procter & Gamble"),
    ("HD", "Home Depot"), ("COST", "Costco"), ("ORCL", "Oracle"), ("NFLX", "Netflix"), ("AMD", "AMD"),
    ("INTC", "Intel"), ("CRM", "Salesforce"), ("ADBE", "Adobe"), ("KO", "Coca-Cola"), ("PEP", "PepsiCo"),
    ("DIS", "Disney"), ("BAC", "Bank of America"), ("PFE", "Pfizer"), ("NKE", "Nike"), ("MCD", "McDonald's"),
    ("CSCO", "Cisco"), ("QCOM", "Qualcomm"), ("TSM", "TSMC"), ("ASML", "ASML"), ("PLTR", "Palantir"),
    ("COIN", "Coinbase"), ("MSTR", "Strategy"), ("UBER", "Uber"), ("ABNB", "Airbnb"), ("SHOP", "Shopify"),
    ("PYPL", "PayPal"), ("BA", "Boeing"), ("GS", "Goldman Sachs"), ("SBUX", "Starbucks"), ("IBM", "IBM"),
    ("BABA", "Alibaba"), ("SPY", "SPDR S&P 500 ETF"), ("QQQ", "Invesco QQQ (Nasdaq 100 ETF)"),
)  # fmt: skip
US_STOCKS: Final = tuple(us_stock(code, name) for code, name in _US_NAMES)
#: By market cap (CoinGecko, December 2026), stablecoins left out; every pair checked TRADING on Binance.
_COINS: Final = (
    ("BTC", "Bitcoin"), ("ETH", "Ethereum"), ("XRP", "XRP"), ("BNB", "BNB"), ("SOL", "Solana"), ("TRX", "TRON"),
    ("DOGE", "Dogecoin"), ("ADA", "Cardano"), ("HYPE", "Hyperliquid"), ("LINK", "Chainlink"), ("XLM", "Stellar"),
    ("BCH", "Bitcoin Cash"), ("SUI", "Sui"), ("AVAX", "Avalanche"), ("LTC", "Litecoin"), ("HBAR", "Hedera"),
    ("SHIB", "Shiba Inu"), ("DOT", "Polkadot"), ("UNI", "Uniswap"), ("NEAR", "NEAR Protocol"), ("APT", "Aptos"),
    ("PEPE", "Pepe"), ("AAVE", "Aave"), ("ICP", "Internet Computer"), ("ETC", "Ethereum Classic"),
    ("POL", "Polygon"), ("RENDER", "Render"), ("ATOM", "Cosmos"), ("ARB", "Arbitrum"), ("TAO", "Bittensor"),
)  # fmt: skip
CRYPTO: Final = tuple(_coin(code, name) for code, name in _COINS)
FX: Final = (
    _fx("USDTRY", "Dolar", "TRY=X"),
    _fx("EURTRY", "Euro", "EURTRY=X"),
    _fx("GBPTRY", "Sterlin", "GBPTRY=X"),
    Instrument(
        "doviz", "ALTIN", "Gram altın", "TRY", "doviz", "ALTIN", "fx", "binance", "PAXGTRY", chart_divisor=TROY_OUNCE_G
    ),
    Instrument("doviz", "ONS", "Ons altın", "USD", "doviz", "ONS", "fx", "binance", "PAXGUSDT"),
)
#: Yahoo symbols the döviz feed asks for: the three rates and COMEX gold futures (the ounce's day change).
FX_YAHOO_SYMBOLS: Final = ("TRY=X", "EURTRY=X", "GBPTRY=X", "GC=F")
GOLD_FUTURES: Final = "GC=F"

INDICES: Final = BIST_INDICES + US_INDICES
CATALOG: Final = INDICES + US_STOCKS + CRYPTO + FX
_BY_KEY: Final = {i.key: i for i in CATALOG}
#: The header strip, in order.
OVERVIEW_KEYS: Final = ("endeks:XU100", "endeks:SPX", "endeks:NDX", "kripto:BTC", "doviz:USDTRY", "doviz:ALTIN")


def find(segment: str, code: str) -> Instrument | None:
    """A catalog entry (index, curated US name, coin, rate, gold); BIST shares are not in the catalog."""
    return _BY_KEY.get(f"{segment}:{code}")


def instrument_for(segment: str, code: str, name: str | None = None) -> Instrument | None:
    """The catalog entry, else a BIST share or a US symbol of that shape; None for anything else."""
    entry = find(segment, code)
    if entry is not None:
        return entry
    if segment == "bist" and BIST_SHARE_RE.fullmatch(code):
        return bist_share(code, name or code)
    if segment == "abd" and CODE_RE.fullmatch(code):
        return us_stock(code, name or code)
    return None


def feed_members(feed: Feed) -> tuple[Instrument, ...]:
    """The catalog entries of a feed in the order a list shows them (indices first)."""
    return tuple(i for i in CATALOG if i.feed == feed)


def symbols(instruments: Iterable[Instrument]) -> list[str]:
    return list(dict.fromkeys(i.symbol for i in instruments))
