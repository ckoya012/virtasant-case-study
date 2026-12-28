"""The source catalog: every bronze table and how it flows to silver, in one place.

Adding a provider = one entry here + its collector + one sql/silver/<stem>.sql file. The
lake (partitioning), the medallion refresh, the data-quality checks and the freshness
monitor all read this catalog; nothing else lists sources.

partition       how bronze is partitioned, so a refresh can see which months changed:
                ("month", column) = month(column); ("identity", column) = the column itself
                (a 'YYYY-MM' billing period)
silver          (sql/silver/<stem>.sql, silver table) or None for reference data
freshness_hours alert when the newest bronze commit is older than this (provider SLA +
                our own lag); None = no SLA
collector       the collector whose heartbeat proves the source is being read
"""

from dataclasses import dataclass
from typing import Final, Literal


@dataclass(frozen=True, slots=True)
class Source:
    table: str
    partition: tuple[Literal["month", "identity"], str]
    silver: tuple[str, str] | None
    freshness_hours: int | None
    collector: str


SOURCES: Final = (
    Source("openai_costs", ("month", "bucket_start"), ("cost_openai", "cost_line"), 26, "openai"),
    Source("openai_usage", ("month", "bucket_start"), ("usage_openai", "usage_line"), 26, "openai"),
    Source("anthropic_cost", ("month", "bucket_start"), ("cost_anthropic", "cost_line"), 26, "anthropic"),
    Source("anthropic_usage", ("month", "bucket_start"), ("usage_anthropic", "usage_line"), 26, "anthropic"),
    Source("gcp_billing", ("month", "usage_start_time"), ("cost_gcp", "cost_line"), 48, "gcp"),
    Source("aws_cur", ("identity", "billing_period"), ("cost_bedrock", "cost_line"), 48, "aws_cur"),
    Source("azure_costs", ("identity", "billing_period"), ("cost_azure", "cost_line"), 50, "azure"),
    Source("fx_rates", ("month", "rate_date"), None, 100, "fx"),  # business days only: allow a long weekend
)
BY_TABLE: Final = {s.table: s for s in SOURCES}
SILVER_SOURCES: Final = tuple(s for s in SOURCES if s.silver)

# Collectors and how stale their heartbeat may get (minutes) before it means they're broken.
HEARTBEATS: Final = {
    "openai": 20,
    "anthropic": 20,
    "gcp": 20,
    "fx": 130,
    "aws_cur": 130,
    "azure": 130,
    "medallion": 20,
    "mock": 130,
}
