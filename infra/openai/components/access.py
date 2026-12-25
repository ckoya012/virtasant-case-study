"""App service accounts and the least-privilege role they get, per project.

    Group storefront--prod--apps                       the env's app service accounts
    Project storefront--prod
    ├─ Role app-inference                         custom, least privilege; granted to the group
    └─ Service account app2101--search--prod       one per app, member of the group

The provider creates service accounts with no project role and can't create API
keys. So, following OpenAI's Terraform guide, each project gets a custom role
granted to a group holding its service accounts. `uv run helias-openai-keys`
then creates the keys and stores them in AWS Secrets Manager.
"""

import pulumi
import pulumi_openai as openai

from helias.registry import Channel, LookupRow, Registry, join

# Enough to list models and make small chat / responses calls.
APP_PERMISSIONS = ["api.model.read", "api.model.request", "api.responses.write"]


def _app_group(slug: str, project: openai.Project) -> openai.Group:
    """A group whose members get the app-inference role on the project."""
    role = openai.ProjectRole(
        f"{slug}--app-inference",
        project_id=project.id,
        role_name="app-inference",
        description="Model inference for app service accounts",
        permissions=APP_PERMISSIONS,
    )
    group = openai.Group(f"{slug}--apps", name=join(slug, "apps"))
    openai.ProjectGroupRole(f"{slug}--apps-role", project_id=project.id, group_id=group.group_id, role_id=role.role_id)
    return group


def build(reg: Registry, projects: dict[str, openai.Project]) -> None:
    lookup: list[LookupRow] = []
    for te in reg.team_envs(Channel.OPENAI):
        project = projects[te.slug]
        group = _app_group(te.slug, project)
        for app in te.team.apps_for(Channel.OPENAI):
            name = te.app_name(app)
            sa = openai.ProjectServiceAccount(name, project_id=project.id, name=name)
            openai.GroupUser(f"{name}-in-group", group_id=group.group_id, user_id=sa.id)
            lookup.append(te.lookup_row(app, Channel.OPENAI))
    pulumi.export("helias_key_lookup", lookup)
