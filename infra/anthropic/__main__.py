"""Helias on the Claude Platform: one workspace per team env, one service account per app.

The provider authenticates with an Anthropic Admin API key from the
ANTHROPIC_API_KEY environment variable, and the organization ID in
Pulumi.prod.yaml (`anthropic:organizationId`).

    components/case_study_workspace.py   the original case-study workspace
    components/workspaces.py             one workspace per team env
    components/service_accounts.py       one service account per app per env
    components/federation.py             keyless Claude access for the dashboard chat (AWS STS)
"""

from components import case_study_workspace, federation, service_accounts, workspaces
from helias.registry import load

registry = load()

case_study_workspace.build()
team_workspaces = workspaces.build(registry)
accounts, admin = service_accounts.build(registry, team_workspaces)
federation.build(team_workspaces, accounts, admin)
