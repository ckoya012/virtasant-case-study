"""The Helias AWS Organization: OUs for departments and teams, one account per team env.

    Organization root                          Company (this account is the management account)
    └─ OU ecommerce                             Department
       └─ OU customer-service                          Sub-department
          └─ OU customer-care                       Team
             └─ Account customer-care--prod

Account names carry the team, not the cost center: an account can't be
renamed, but its cost-center tag can change.

Member accounts are off by default (`platforms.aws.create_accounts`): each
needs its own real email address and takes 90 days to close. With them off,
this builds the organization and OUs only.
"""

from dataclasses import dataclass

import pulumi
import pulumi_aws as aws

from helias.registry import Registry, TeamEnv


@dataclass(frozen=True, slots=True)
class TeamAccount:
    """A team env's account, and a provider that acts inside it."""

    team_env: TeamEnv
    account: aws.organizations.Account
    provider: aws.Provider


def build(reg: Registry) -> list[TeamAccount]:
    cfg = reg.platform("aws")
    region: str = cfg.get("region") or "us-east-1"
    create_accounts = bool(cfg.get("create_accounts"))
    if not create_accounts:
        pulumi.log.warn("registry platforms.aws.create_accounts is false: building the organization and OUs only")

    # SCPs back the spend caps (components/spend_caps.py).
    org = aws.organizations.Organization("helias", feature_set="ALL", enabled_policy_types=["SERVICE_CONTROL_POLICY"])

    # Departments and sub-departments. Parents come before children in the registry.
    ous: dict[str, aws.organizations.OrganizationalUnit] = {}
    for dept in reg.departments:
        ous[dept.slug] = aws.organizations.OrganizationalUnit(
            f"ou-{dept.node}",
            name=dept.node,
            parent_id=ous[dept.parent].id if dept.parent else org.roots[0].id,
            tags={"managed-by": "pulumi"},
        )

    team_ous: dict[str, pulumi.Output[str]] = {}
    accounts: list[TeamAccount] = []
    for team in reg.teams:
        team_ou = aws.organizations.OrganizationalUnit(
            f"ou-{team.node}",
            name=team.node,
            parent_id=ous[team.department].id,
            tags={"cost-center": team.cost_center, "team": team.slug, "managed-by": "pulumi"},
        )
        team_ous[team.node] = team_ou.id
        if not create_accounts or not team.cloud_accounts:
            continue

        for env in reg.envs:
            te = TeamEnv(team, env)
            account = aws.organizations.Account(
                te.slug,
                name=te.slug,
                email=cfg["account_email"].format(slug=te.slug),
                parent_id=team_ou.id,
                close_on_deletion=False,
                tags=te.tags,
            )
            # Act inside the new account through the role Organizations creates in it.
            provider = aws.Provider(
                f"aws-{te.slug}",
                region=region,
                # Same credentials as the stack (aws:profile); root can't assume roles.
                profile=aws.config.profile,
                # The role ARN comes from the account's ID, which can still be unknown when
                # the provider is configured; validate when the provider is used instead.
                skip_credentials_validation=True,
                assume_roles=[
                    aws.ProviderAssumeRoleArgs(
                        role_arn=account.id.apply(lambda i: f"arn:aws:iam::{i}:role/OrganizationAccountAccessRole")
                    )
                ],
            )
            accounts.append(TeamAccount(te, account, provider))

    pulumi.export("helias_organization_id", org.id)
    pulumi.export("helias_team_ous", team_ous)
    pulumi.export("helias_accounts", {a.team_env.slug: a.account.id for a in accounts})
    return accounts
