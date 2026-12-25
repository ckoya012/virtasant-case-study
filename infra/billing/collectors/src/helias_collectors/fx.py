"""Daily FX rates from the Bank of Canada (Valet API, free, no key) -> raw.fx_rates.

    units_per_usd   how many units of `currency` one US dollar bought that day
                    CAD:  FXUSDCAD                       (published directly)
                    X:    FXUSDCAD / FX<X>CAD            (cross through CAD)

Rates are business-daily (no weekends or Canadian holidays); the curated layer
carries the last published rate forward. Each run re-reads LOOKBACK days, so a
late or revised publication is picked up; unchanged rows are skipped.
"""

import json
import os
from datetime import date, timedelta
from typing import Final

import pyarrow as pa

from helias_collectors import http, lake, state

VALET: Final = "https://www.bankofcanada.ca/valet/observations"
CURRENCIES: Final = [c for c in os.environ.get("FX_CURRENCIES", "CAD,EUR,GBP").split(",") if c and c != "USD"]
LOOKBACK: Final = timedelta(days=430)  # covers last year's months for restated exports

SCHEMA: Final = lake.with_lineage(
    pa.field("rate_date", pa.date32()),
    pa.field("currency", pa.string()),
    pa.field("units_per_usd", pa.float64()),
    pa.field("series", pa.string()),  # Bank of Canada series used
    pa.field("source", pa.string()),
)


def _series(names: list[str], start: date) -> dict[str, dict[str, float]]:
    """{date: {series: value}} for the given Bank of Canada series."""
    out = http.get(f"{VALET}/{','.join(names)}/json?start_date={start.isoformat()}", {"accept": "application/json"})
    return {
        o["d"]: {s: float(o[s]["v"]) for s in names if o.get(s, {}).get("v") not in (None, "")}
        for o in out.get("observations", [])
    }


def collect() -> int:
    start = date.today() - LOOKBACK
    names = ["FXUSDCAD"] + [f"FX{c}CAD" for c in CURRENCIES if c != "CAD"]
    observed = _series(names, start)
    digest = state.digest(observed)
    if state.load("fx").get("digest") == digest:
        return 0  # nothing new published since the last run
    now = lake.now()
    landed = lake.land("fx", "bank-of-canada", observed, now)
    rows: list[lake.Row] = []
    for day, values in observed.items():
        if not (usd_cad := values.get("FXUSDCAD")):
            continue
        for currency in CURRENCIES:
            series = "FXUSDCAD" if currency == "CAD" else f"FXUSDCAD/FX{currency}CAD"
            rate = usd_cad if currency == "CAD" else usd_cad / v if (v := values.get(f"FX{currency}CAD")) else None
            if rate is None:
                continue
            rows.append(
                {
                    "rate_date": date.fromisoformat(day),
                    "currency": currency,
                    "units_per_usd": rate,
                    "series": series,
                    "source": "bank-of-canada-valet",
                    "_row_key": state.row_key(day, currency),
                    "_ingested_at": now,
                    "_source": landed,
                    "raw": json.dumps({"d": day, **values}, separators=(",", ":"), sort_keys=True),
                }
            )
    written = lake.upsert("fx_rates", SCHEMA, rows)
    state.save("fx", {"digest": digest, "at": now.isoformat(), "days": len(observed)})
    return written
