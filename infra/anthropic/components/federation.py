"""Keyless Claude access for the dashboard's data agent: workload identity federation from AWS.

    Federation issuer aws-sts             the billing AWS account's STS token issuer (outbound web
                                          identity federation, enabled once on the account)
    Federation rule dashboard-chat        tokens STS issues to the dashboard's ECS task role, for
                                          audience https://api.anthropic.com, act as service account
                                          app1401--spend-chat--prod in workspace info-tech--prod,
                                          with inference scope only

No Claude API key exists for the chat, so there is none to leak or rotate: the task asks STS for a
short-lived JWT (sts:GetWebIdentityToken) and Anthropic exchanges it for a short-lived access token.
Spend still lands on the spend-chat service account and workspace, so it is attributed to info-tech.

Stack config (Pulumi.prod.yaml, not in git: the issuer URL and role ARN are account-specific):
    awsStsIssuer      https://<uuid>.tokens.sts.global.api.aws  (aws iam get-outbound-web-identity-federation-info)
    dashboardRoleArn  arn:aws:iam::<account>:role/helias-dashboard--task
"""

import pulumi
import pulumi_anthropic as anthropic

APP: str = "app1401--spend-chat--prod"
TEAM_ENV: str = "info-tech--prod"
AUDIENCE: str = "https://api.anthropic.com"


def build(
    workspaces: dict[str, anthropic.Workspace],
    accounts: dict[str, anthropic.ServiceAccount],
    opts: pulumi.ResourceOptions | None,
) -> None:
    cfg = pulumi.Config()
    issuer_url, role_arn = cfg.get("awsStsIssuer"), cfg.get("dashboardRoleArn")
    if not (issuer_url and role_arn and opts and APP in accounts):
        pulumi.log.warn("awsStsIssuer / dashboardRoleArn not set: no workload identity federation for the chat")
        return
    issuer = anthropic.FederationIssuer(
        "aws-sts",
        name="aws-sts",
        issuer_url=issuer_url,
        jwks={"discovery": {"discovery_base": issuer_url}},  # STS publishes its keys (OIDC discovery)
        max_jwt_lifetime_seconds=900,
        opts=opts,
    )
    rule = anthropic.FederationRule(
        "dashboard-chat",
        name="dashboard-chat",
        description="The dashboard data agent (ECS task role) acts as the spend-chat service account",
        issuer_id=issuer.id,
        # The exact role, nothing broader; and only tokens minted for Anthropic.
        match={"subject_prefix": role_arn, "audience": AUDIENCE},
        target={"service_account": {"service_account_id": accounts[APP].id}},
        workspace_id=workspaces[TEAM_ENV].id,
        oauth_scope="workspace:inference",
        token_lifetime_seconds=600,
        opts=opts,
    )
    pulumi.export(
        "dashboard_chat_federation",
        {
            "federation_rule_id": rule.id,
            "organization_id": pulumi.Config("anthropic").require("organizationId"),
            "service_account_id": accounts[APP].id,
            "workspace_id": workspaces[TEAM_ENV].id,
        },
    )
