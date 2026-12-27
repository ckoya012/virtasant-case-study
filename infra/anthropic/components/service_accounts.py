"""One service account per app per env, a developer in its team env workspace.

    Workspace customer-care--prod
    └─ Service account app2201--care-bot--prod
       └─ API key app2201--care-bot--prod--01    created in the Console

Service accounts need an `ant auth login --scope org:admin` CLI profile rather
than the Admin API key. Set `platforms.anthropic.service_account_profile` to
that profile's name to create them. API keys can't be created through the API:
create each one in its workspace in the Console with the name in
`helias_key_lookup`.
"""

import pulumi
import pulumi_anthropic as anthropic

from helias.registry import Channel, LookupRow, Registry


def build(
    reg: Registry, workspaces: dict[str, anthropic.Workspace]
) -> tuple[dict[str, anthropic.ServiceAccount], pulumi.ResourceOptions | None]:
    """Service accounts by app name (app1401--spend-chat--prod), and the org-admin provider options."""
    lookup: list[LookupRow] = []
    accounts: dict[str, anthropic.ServiceAccount] = {}
    profile = reg.platform("anthropic").get("service_account_profile")
    if not profile:
        pulumi.log.warn(
            "registry platforms.anthropic.service_account_profile is null: skipping Helias service accounts"
        )
    # An explicit provider needs the organization ID too; reuse the stack's anthropic:organizationId.
    org_id = pulumi.Config("anthropic").require("organizationId")
    opts = (
        pulumi.ResourceOptions(provider=anthropic.Provider("helias-org-admin", profile=profile, organization_id=org_id))
        if profile
        else None
    )

    for te in reg.team_envs(Channel.ANTHROPIC):
        for app in te.team.apps_for(Channel.ANTHROPIC):
            lookup.append(te.lookup_row(app, Channel.ANTHROPIC))
            if opts is None:
                continue
            name = te.app_name(app)
            sa = anthropic.ServiceAccount(
                name,
                name=name,
                description=f"{app.name} ({te.env}), {app.id}",
                organization_role="developer",
                deletion_protection=reg.protect_resources,
                opts=opts,
            )
            accounts[name] = sa
            anthropic.WorkspaceServiceAccount(
                f"{name}-membership",
                workspace_id=workspaces[te.slug].id,
                service_account_id=sa.id,
                workspace_role="workspace_developer",
                opts=opts,
            )

    pulumi.export("helias_key_lookup", lookup)
    return accounts, opts
