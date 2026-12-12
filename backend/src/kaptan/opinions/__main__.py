"""Run the opinion jobs once, by hand (the scheduler runs them at 19:30 for BIST and 07:30 for the US).

uv run python -m kaptan.opinions refresh                 # BIST and US
uv run python -m kaptan.opinions refresh --market abd    # one market
uv run python -m kaptan.opinions refresh --dry-run       # fetch and count, then roll back
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from kaptan.api.loop import run
from kaptan.db import create_pool
from kaptan.opinions.runner import MARKETS, refresh
from kaptan.settings import ConfigError, Settings, get_settings
from kaptan.workers.scheduler import jsonable


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="python -m kaptan.opinions", description="Kurumlar ne diyor? jobs")
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("refresh", help="fetch the institutions' opinions now")
    r.add_argument("--market", choices=MARKETS, default=None, help="one market (default: both)")
    r.add_argument("--dry-run", action="store_true", help="roll back instead of committing")
    return p.parse_args(argv)


async def main_async(settings: Settings, args: argparse.Namespace) -> dict[str, Any]:
    markets = (args.market,) if args.market else MARKETS
    pool = create_pool(settings.database_url.get_secret_value(), min_size=1, max_size=2)
    await pool.open(wait=True)
    try:
        async with pool.connection() as conn:
            out = await refresh(conn, live=settings.prices_live, now=datetime.now(UTC), markets=markets)
            await (conn.rollback() if args.dry_run else conn.commit())
            return out
    finally:
        await pool.close()


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        settings = get_settings()
    except ConfigError as exc:
        print(exc, file=sys.stderr)
        return 2
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    print(json.dumps(jsonable(run(main_async(settings, args))), ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
