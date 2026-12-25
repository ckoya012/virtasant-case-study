"""Alarms for the billing lakehouse, emailed through SNS (registry alerts.ops).

    Lambda errors          every collector, loader and the refresh
    Dead letters           failed event loads / scheduled invocations waiting in the DLQ
    Data quality           a failed check in gold.dq_results (DQFailures)
    Data freshness         per source: bronze unchanged for longer than its SLA (DataAgeHours)
    Collector liveness     per collector: no finished run within its interval (HeartbeatAgeMinutes)
    Restatements           a closed month changed after it was reported (Restatements)
    Credential expiry      the Azure export SAS within 45 days of expiry (CredentialDaysLeft)

Freshness and liveness treat missing data as breaching: if the monitor stops publishing,
that alarms too. Source SLAs and collector intervals come from the collectors' own source
catalog (collectors/src/helias_collectors/sources.py), so a new source is alarmed by default.
The email subscription must be confirmed once (AWS sends a link).
"""

import importlib.util
from pathlib import Path
from typing import TYPE_CHECKING, Any, Final

import pulumi
import pulumi_aws as aws

from components.lake import TAGS
from helias.registry.loader import read_raw

if TYPE_CHECKING:
    from types import ModuleType

NAMESPACE: Final = "Helias/Billing"
SOURCES_FILE: Final = Path(__file__).resolve().parents[1] / "collectors" / "src" / "helias_collectors" / "sources.py"


def _catalog() -> ModuleType:
    """The collectors' source catalog, loaded by path (it is stdlib-only by design)."""
    spec = importlib.util.spec_from_file_location("helias_sources", SOURCES_FILE)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"can't load the source catalog {SOURCES_FILE}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def build(functions: dict[str, aws.lambda_.Function], dlq: aws.sqs.Queue) -> aws.sns.Topic:
    topic = aws.sns.Topic("billing-alerts", name="helias-billing-alerts", tags=TAGS)
    if email := (read_raw().get("alerts") or {}).get("ops"):
        aws.sns.TopicSubscription("billing-alerts-ops", topic=topic.arn, protocol="email", endpoint=email)

    def alarm(name: str, description: str, **kwargs: Any) -> None:  # noqa: ANN401 - MetricAlarm's arguments
        aws.cloudwatch.MetricAlarm(
            name,
            name=f"helias-billing-{name}",
            alarm_description=description,
            alarm_actions=[topic.arn],
            ok_actions=[topic.arn],
            tags=TAGS,
            **kwargs,
        )

    for fname, fn in functions.items():
        polled = fname.startswith("collect-")
        alarm(
            f"{fname}-errors",
            f"{fname} failed" + (" in 2 of the last 3 runs" if polled else ""),
            namespace="AWS/Lambda", metric_name="Errors", dimensions={"FunctionName": fn.name},
            statistic="Sum", period=300, evaluation_periods=3 if polled else 1, datapoints_to_alarm=2 if polled else 1,
            threshold=0, comparison_operator="GreaterThanThreshold", treat_missing_data="notBreaching",
        )  # fmt: skip
    alarm(
        "dead-letters", "A billing load or scheduled run failed after its retries (see the helias-billing-dlq queue)",
        namespace="AWS/SQS", metric_name="ApproximateNumberOfMessagesVisible", dimensions={"QueueName": dlq.name},
        statistic="Maximum", period=300, evaluation_periods=1, threshold=0,
        comparison_operator="GreaterThanThreshold", treat_missing_data="notBreaching",
    )  # fmt: skip
    alarm(
        "data-quality", "A data-quality check failed (gold.dq_results status = 'fail')",
        namespace=NAMESPACE, metric_name="DQFailures", statistic="Maximum", period=300, evaluation_periods=1,
        threshold=0, comparison_operator="GreaterThanThreshold", treat_missing_data="notBreaching",
    )  # fmt: skip
    catalog = _catalog()
    for src in catalog.SOURCES:
        if src.freshness_hours:
            alarm(
                f"stale-{src.table}", f"bronze.{src.table} hasn't changed in {src.freshness_hours} h (its SLA)",
                namespace=NAMESPACE, metric_name="DataAgeHours", dimensions={"Source": src.table},
                statistic="Minimum", period=900, evaluation_periods=1, threshold=src.freshness_hours,
                comparison_operator="GreaterThanThreshold", treat_missing_data="breaching",
            )  # fmt: skip
    for name, minutes in catalog.HEARTBEATS.items():
        alarm(
            f"heartbeat-{name}", f"collector {name} hasn't finished a run in {minutes} min",
            namespace=NAMESPACE, metric_name="HeartbeatAgeMinutes", dimensions={"Collector": name},
            statistic="Minimum", period=900, evaluation_periods=1, threshold=minutes,
            comparison_operator="GreaterThanThreshold", treat_missing_data="breaching",
        )  # fmt: skip
    alarm(
        "restatements", "A closed month changed after it was reported (see gold.restatements)",
        namespace=NAMESPACE, metric_name="Restatements", statistic="Maximum", period=300, evaluation_periods=1,
        threshold=0, comparison_operator="GreaterThanThreshold", treat_missing_data="notBreaching",
    )  # fmt: skip
    alarm(
        "azure-sas-expiry", "The Azure export SAS expires within 45 days: move SAS_START/SAS_EXPIRY and pulumi up",
        namespace=NAMESPACE, metric_name="CredentialDaysLeft", dimensions={"Credential": "azure-export-sas"},
        statistic="Minimum", period=3600, evaluation_periods=1, threshold=45,
        comparison_operator="LessThanThreshold", treat_missing_data="notBreaching",
    )  # fmt: skip
    pulumi.export("alerts_topic", topic.arn)
    return topic
