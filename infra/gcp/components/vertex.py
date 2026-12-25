"""Vertex AI access for each app that uses it, inside its team env project.

    Project trend-studio--prod                       (ID hl--trend-studio--prod)
    ├─ Service account app3101--trend-radar--prod    Vertex AI User on the project
    └─ API key app3101--trend-radar--prod--01        bound to that service account,
                                                     restricted to the Vertex AI API

The org forbids API keys bound to service accounts; each Vertex project gets a
narrow org policy exception for that one constraint.

Apps share their team's project, so Vertex AI splits cost per app by request
label: every call sends cost-center, app-id and env (`helias_vertex_apps`).
The aws/ stack stores each key in Secrets Manager (StackReference) for the
dummy-traffic Lambda.
"""

from typing import TYPE_CHECKING

import pulumi
import pulumi_gcp as gcp

from helias.registry import Channel, Registry

if TYPE_CHECKING:
    from components.hierarchy import Tree

ROLE = "roles/aiplatform.user"
# The org blocks API keys bound to service accounts by default (secure by default).
# Turn that off only on projects that hold a Vertex AI app.
SA_API_KEY_CONSTRAINT = "iam.managed.disableServiceAccountApiKeyCreation"


def build(reg: Registry, tree: Tree, projects: dict[str, gcp.organizations.Project]) -> None:
    apps: dict[str, dict[str, object]] = {}
    keys: dict[str, pulumi.Output[str]] = {}

    for te in reg.team_envs(Channel.VERTEX):
        project = projects[te.slug]
        exception = gcp.orgpolicy.Policy(
            f"vertex-{te.slug}-allow-sa-api-keys",
            name=project.project_id.apply(lambda p: f"projects/{p}/policies/{SA_API_KEY_CONSTRAINT}"),
            parent=project.project_id.apply(lambda p: f"projects/{p}"),
            spec={"rules": [{"enforce": "FALSE"}]},
            opts=tree.opts,
        )
        for app in te.team.apps_for(Channel.VERTEX):
            name, key_name = te.app_name(app), te.key_name(app)
            sa = gcp.serviceaccount.Account(
                f"vertex-{name}",
                project=project.project_id,
                account_id=name,
                display_name=name,
                description=f"{app.name}: Vertex AI caller",
                opts=tree.opts,
            )
            gcp.projects.IAMMember(
                f"vertex-{name}-user",
                project=project.project_id,
                role=ROLE,
                member=sa.email.apply(lambda e: f"serviceAccount:{e}"),
                opts=tree.opts,
            )
            key = gcp.projects.ApiKey(
                f"vertex-{key_name}",
                project=project.project_id,
                name=key_name,
                display_name=key_name,
                service_account_email=sa.email,
                restrictions={"api_targets": [{"service": "aiplatform.googleapis.com"}]},
                opts=pulumi.ResourceOptions.merge(tree.opts, pulumi.ResourceOptions(depends_on=[exception])),
            )
            keys[key_name] = pulumi.Output.secret(key.key_string)
            apps[key_name] = {"project": project.project_id, "labels": te.app_tags(app)}

    # For aws/components/dummy_traffic.py (StackReference).
    pulumi.export("helias_vertex_apps", apps)
    pulumi.export("helias_vertex_keys", keys)
