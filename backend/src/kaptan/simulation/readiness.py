"""Can a simulation reach the models and the rules today? The facts behind the /simulation readiness line.

    GET /simulation/readiness -> {
      "model": bool,                 a model provider key is set (kaptan.settings.has_llm_provider)
      "universe_day": iso date|null, the newest universe the pre-gate reads (core.universe_daily)
      "eligible": int,               shares eligible on that day (0: every E3/E4 notice stops at R03)
      "warming_up": bool,            a warm-up started recently and has not finished (ops.job_runs live_warmup)
      "past_disclosures": int,       KAP notices before today: the archive "benzer geçmiş olaylar" come from
      "event_returns": int,          stored event returns (core.event_returns, the nightly job)
      "ready": bool                  model and eligible > 0
    }

Only reads, in a READ ONLY transaction; it changes nothing and decides nothing (the pre-gate and the rules do).
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import Any, Final

from kaptan.prices.calendar import IST, istanbul_date

#: A warm-up row without a finish older than this crashed or was cut; it is not "in progress" (as system_status).
WARMUP_RUNNING_MAX: Final = timedelta(hours=2)

READINESS_SQL: Final = """
WITH last AS (SELECT max(d) AS d FROM core.universe_daily)
SELECT (SELECT d FROM last) AS universe_day,
       (SELECT count(*) FROM core.universe_daily u, last WHERE u.d = last.d AND u.is_eligible) AS eligible,
       EXISTS (SELECT 1 FROM ops.job_runs
                WHERE job = 'live_warmup' AND finished_at IS NULL AND started_at > %(since)s) AS warming_up,
       (SELECT count(*) FROM core.disclosures WHERE published_at < %(today)s) AS past_disclosures,
       (SELECT count(*) FROM core.event_returns) AS event_returns
"""


def summarize(row: dict[str, Any], *, model: bool) -> dict[str, Any]:
    day = row.get("universe_day")
    eligible = int(row.get("eligible") or 0)
    return {
        "model": model,
        "universe_day": day.isoformat() if day is not None else None,
        "eligible": eligible,
        "warming_up": bool(row.get("warming_up")),
        "past_disclosures": int(row.get("past_disclosures") or 0),
        "event_returns": int(row.get("event_returns") or 0),
        "ready": model and eligible > 0,
    }


async def read_readiness(conn: Any, now: datetime, *, model: bool) -> dict[str, Any]:
    today = datetime.combine(istanbul_date(now), time(0, 0), IST)
    async with conn.transaction():
        await conn.execute("SET TRANSACTION READ ONLY")
        async with conn.cursor() as cur:
            await cur.execute(READINESS_SQL, {"since": now - WARMUP_RUNNING_MAX, "today": today})
            row = await cur.fetchone()
    return summarize(dict(row) if row else {}, model=model)
