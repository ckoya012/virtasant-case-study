"""Great Expectations suites: clean frames pass, each broken invariant fails its own check."""

import pandas as pd
import pytest
from helias_collectors import quality


def clean() -> dict[str, pd.DataFrame]:
    return {
        "staging_vs_silver": pd.DataFrame(
            {"scope": ["openai_costs:2026-12-01"], "lines_staging": [10], "lines_silver": [10],
             "cost_rel_diff": [0.0], "list_rel_diff": [0.0]}
        ),
        "silver_vs_gold": pd.DataFrame(
            {"scope": ["2026-12-01"], "lines_silver": [10], "lines_gold": [10], "usd_rel_diff": [0.0],
             "list_rel_diff": [0.0], "tokens_rel_diff": [0.0]}
        ),
        "monthly_vs_daily": pd.DataFrame({"scope": ["2026-12-01"], "rel_diff": [0.0]}),
        "spend_monthly": pd.DataFrame({"scope": ["2026-12-01:ab"], "abs_residual": [0.0]}),
        "cost_line": pd.DataFrame(
            {"line_id": ["a", "b"], "usage_month": ["2026-12-01"] * 2, "provider": ["openai", "bedrock"],
             "attribution": ["api-key", "team-scope"], "token_type": ["input", "output"], "currency": ["USD", "CAD"],
             "team_env": ["storefront--prod", None], "app_id": ["app2101", None], "cost_usd": [1.0, 0.5],
             "model_mapped": [True, True]}
        ),
        "usage_line": pd.DataFrame(
            {"line_id": ["u1"], "provider": ["anthropic"], "attribution": ["api-key"], "model_mapped": [True],
             "input_tokens": [5.0], "cached_input_tokens": [0.0], "cache_write_tokens": [0.0],
             "output_tokens": [1.0], "requests": [1.0]}
        ),
        "attribution": pd.DataFrame({"scope": ["2026-12-01"], "no_app_share": [0.04]}),
        "reconciliation": pd.DataFrame({"scope": ["2026-12-20:openai:gpt-4o"], "status": ["match"]}),
    }  # fmt: skip


@pytest.fixture(scope="module")
def baseline() -> list[quality.Result]:
    return quality.validate(clean())


def test_clean_frames_pass_every_expectation(baseline: list[quality.Result]) -> None:
    assert baseline, "no expectations ran"
    assert {r.status for r in baseline} == {"pass"}, [r for r in baseline if r.status != "pass"]
    assert {r.check for r in baseline} == {c.name for c in quality.expectations()}


def statuses(frames: dict[str, pd.DataFrame]) -> dict[str, str]:
    worst: dict[str, str] = {}
    for r in quality.validate(frames):
        if r.status != "pass":
            worst[r.check] = "fail" if "fail" in (r.status, worst.get(r.check)) else r.status
    return worst


@pytest.mark.parametrize(
    ("frame", "column", "value", "check", "status"),
    [
        ("staging_vs_silver", "lines_silver", 11, "enrichment_conservation", "fail"),  # join fan-out
        ("silver_vs_gold", "usd_rel_diff", 1e-3, "silver_gold_conservation", "fail"),
        ("monthly_vs_daily", "rel_diff", 1e-3, "monthly_daily_conservation", "fail"),
        ("spend_monthly", "abs_residual", 0.01, "drivers_exact", "fail"),
        ("cost_line", "cost_usd", None, "fx_coverage", "fail"),
        ("cost_line", "provider", "mistral", "valid_values", "fail"),
        ("cost_line", "team_env", "storefront-prod", "valid_values", "fail"),  # no "--"
        ("cost_line", "model_mapped", False, "unmapped_models", "warn"),
        ("attribution", "no_app_share", 0.25, "attribution_coverage", "warn"),
        ("reconciliation", "status", "mismatch", "reconciliation", "warn"),
    ],
)
def test_each_broken_invariant_trips_its_check(frame: str, column: str, value: object, check: str, status: str) -> None:
    frames = clean()
    frames[frame] = frames[frame].copy()
    frames[frame][column] = frames[frame][column].astype(object)
    frames[frame].loc[0, column] = value
    assert statuses(frames) == {check: status}


def test_duplicate_line_ids_fail() -> None:
    frames = clean()
    frames["cost_line"] = frames["cost_line"].assign(line_id=["a", "a"])
    assert statuses(frames) == {"line_id_unique": "fail"}


def test_failures_name_the_scope() -> None:
    frames = clean()
    frames["staging_vs_silver"] = frames["staging_vs_silver"].assign(lines_silver=[11])
    [bad] = [r for r in quality.validate(frames) if r.status == "fail"]
    assert "openai_costs:2026-12-01" in bad.detail


def test_empty_frames_are_skipped() -> None:
    assert quality.validate({"cost_line": pd.DataFrame()}) == []
