"""Registry loading: the local overlay merge and the committed registry's validity."""

from dataclasses import replace
from pathlib import Path

from helias.registry import loader


def test_merge_nested_mappings_and_replaces_lists() -> None:
    base = {"platforms": {"gcp": {"org_id": None, "keep": 1, "members": ["a"]}}, "alerts": {"ops": "x"}}
    local = {"platforms": {"gcp": {"org_id": "123", "members": ["b", "c"]}}}
    merged = loader._merge(base, local)
    assert merged["platforms"]["gcp"] == {"org_id": "123", "keep": 1, "members": ["b", "c"]}
    assert merged["alerts"] == {"ops": "x"}
    assert base["platforms"]["gcp"]["org_id"] is None  # inputs untouched


def test_local_file_overrides_base(tmp_path: Path) -> None:
    (tmp_path / "helias.yaml").write_text("org: {name: H}\nplatforms: {aws: {account_email: x@example.com}}\n")
    (tmp_path / "helias.local.yaml").write_text("platforms: {aws: {account_email: real@example.org}}\n")
    raw = loader.read_raw(tmp_path / "helias.yaml")
    assert raw["platforms"]["aws"]["account_email"] == "real@example.org"
    assert raw["org"]["name"] == "H"


def test_without_local_file_the_base_loads(tmp_path: Path) -> None:
    (tmp_path / "helias.yaml").write_text("org: {name: H}\n")
    assert loader.read_raw(tmp_path / "helias.yaml") == {"org": {"name": "H"}}


def test_committed_registry_is_valid() -> None:
    reg = loader.load(Path(__file__).resolve().parents[2] / "registry" / "helias.yaml")
    assert reg.teams and all(t.cost_center.startswith("cc-") for t in reg.teams)
    ids = [a.id for t in reg.teams for a in t.apps]
    assert len(ids) == len(set(ids))


def test_finance_budgets_are_separate_from_the_caps() -> None:
    """Reports compare spend with finance's budget; the cap only stops runaway spend."""
    te = next(iter(loader.load().team_envs()))
    assert te.finance_budget_usd > te.monthly_budget_usd > 0
    unplanned = replace(te, team=replace(te.team, finance_budgets={}))
    assert unplanned.finance_budget_usd == te.monthly_budget_usd  # no plan: fall back to the cap


def test_a_direct_api_only_team_has_keys_but_no_cloud_accounts() -> None:
    """info-tech buys OpenAI and Claude only: it gets keys, but no AWS account or GCP project,
    and its app's keys are kept out of the scheduled dummy traffic."""
    reg = loader.load()
    team = reg.team("info-tech")
    assert not team.cloud_accounts
    assert all(t.cloud_accounts for t in reg.teams if t.slug != "info-tech")  # nobody else loses an account
    chat = team.apps[0]
    assert not chat.dummy_traffic
    assert {k.provider for k in reg.api_keys() if k.app is chat} == {"openai", "anthropic"}
