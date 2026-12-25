"""Hard monthly spend caps on every team env account.

    Budget payments--prod   COST, linked account = that account, limit = the team's monthly_budget_usd
    ├─ email alerts at 80% and 100% (actual)
    └─ budget action at 100%: attach the SCP below to the account, automatically
       SCP deny-bedrock-over-budget   denies Bedrock inference, which stops the account's
                                      Bedrock API key and inference profiles

Each account holds one Bedrock app and key, so the account cap is also the key cap.
Budgets alert after the fact (AWS bills update a few times a day), so spend can
overshoot slightly before the SCP lands. Detach the SCP, or wait for the next
month, to restore access.
"""

from typing import TYPE_CHECKING

import pulumi
import pulumi_aws as aws

from components import iam

if TYPE_CHECKING:
    from components.organization import TeamAccount
    from helias.registry import Registry

DENY_ACTIONS = ["bedrock:InvokeModel*", "bedrock:Converse*", "bedrock:CallWithBearerToken"]


def build(reg: Registry, accounts: list[TeamAccount]) -> None:
    if not accounts:
        return
    scp = aws.organizations.Policy(
        "deny-bedrock-over-budget",
        name="deny-bedrock-over-budget",
        description="Attached by an AWS Budgets action when an account reaches its monthly cap",
        type="SERVICE_CONTROL_POLICY",
        content=iam.policy({"Effect": "Deny", "Action": DENY_ACTIONS, "Resource": "*"}),
    )
    role = aws.iam.Role(
        "budgets-actions",
        name="helias-budgets-actions",
        assume_role_policy=iam.trust("budgets.amazonaws.com"),
        tags={"managed-by": "pulumi"},
    )
    aws.iam.RolePolicyAttachment(
        "budgets-actions-scp",
        role=role.name,
        policy_arn="arn:aws:iam::aws:policy/AWSBudgetsActionsWithAWSResourceControlAccess",
    )

    for a in accounts:
        te, limit = a.team_env, a.team_env.monthly_budget_usd
        if not limit:
            continue
        emails = reg.alert_emails(te.team)
        budget = aws.budgets.Budget(
            f"budget-{te.slug}",
            name=te.slug,
            budget_type="COST",
            limit_amount=str(limit),
            limit_unit="USD",
            time_unit="MONTHLY",
            cost_filters=[{"name": "LinkedAccount", "values": [a.account.id]}],
            notifications=[
                {
                    "comparison_operator": "GREATER_THAN",
                    "threshold": pct,
                    "threshold_type": "PERCENTAGE",
                    "notification_type": "ACTUAL",
                    "subscriber_email_addresses": emails,
                }
                for pct in (80, 100)
            ],
            tags=te.tags,
        )
        aws.budgets.BudgetAction(
            f"cap-{te.slug}",
            budget_name=budget.name,
            action_type="APPLY_SCP_POLICY",
            approval_model="AUTOMATIC",
            notification_type="ACTUAL",
            action_threshold={"action_threshold_type": "PERCENTAGE", "action_threshold_value": 100},
            definition={"scp_action_definition": {"policy_id": scp.id, "target_ids": [a.account.id]}},
            execution_role_arn=role.arn,
            subscribers=[{"address": e, "subscription_type": "EMAIL"} for e in emails],
        )
    pulumi.export("helias_spend_cap_scp", scp.id)
