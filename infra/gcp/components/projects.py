"""Team env projects: one GCP project per team per env, where Vertex AI runs.

    Folder customer-care
    └─ Project customer-care--prod    Vertex AI runs here; apps send request labels

Vertex AI splits cost by request label, so apps share the team's env project and
send cost-center, app-id and env on every call (`helias_vertex_request_labels`).
Project IDs are unique across all of Google Cloud, so the ID gets the org
prefix; the display name doesn't.
"""

from typing import TYPE_CHECKING

import pulumi
import pulumi_gcp as gcp

from helias.registry import Channel, Registry, Tags

if TYPE_CHECKING:
    from components.hierarchy import Tree

# Vertex AI, plus API Keys for the per-app keys in vertex.py.
VERTEX_SERVICES = ["aiplatform.googleapis.com", "apikeys.googleapis.com"]


def project(
    *, tree: Tree, team: str, name: str, project_id: str, labels: Tags, services: list[str]
) -> gcp.organizations.Project:
    """A labelled project in a team folder, with the given APIs turned on."""
    created = gcp.organizations.Project(
        project_id,
        project_id=project_id,
        name=name,
        folder_id=tree.team_folders[team].folder_id,
        billing_account=tree.billing_for(project_id),
        labels=labels,
        # True means "don't delete the default network". Deleting it needs the Compute API,
        # which needs billing; these projects never enable Compute, so no network is created.
        auto_create_network=True,
        deletion_policy="PREVENT" if tree.protect else "DELETE",
        opts=tree.opts,
    )
    for svc in services:
        gcp.projects.Service(
            f"{project_id}-{svc.split('.')[0]}",
            project=created.project_id,
            service=svc,
            disable_on_destroy=False,
            opts=tree.opts,
        )
    return created


def budget(*, name: str, amount: int, created: gcp.organizations.Project, billing_account: str, tree: Tree) -> None:
    """A budget on one project, on the billing account the project bills to. Alerts only:
    GCP budgets never stop spend; the Gemini hard stop is the AI Studio project spend cap."""
    gcp.billing.Budget(
        f"budget-{name}",
        billing_account=billing_account,
        display_name=name,
        budget_filter={"projects": [created.number.apply(lambda n: f"projects/{n}")]},
        # Budgets must use the billing account's currency (CAD here), so leave it unset.
        # The registry's monthly_budget_usd is used as-is in that currency.
        amount={"specified_amount": {"units": str(amount)}},
        threshold_rules=[{"threshold_percent": p} for p in (0.5, 0.8, 1.0)],
        opts=tree.opts,
    )


def build(reg: Registry, tree: Tree) -> dict[str, gcp.organizations.Project]:
    """Team env projects keyed by team env slug."""
    projects: dict[str, pulumi.Output[str]] = {}
    created_projects: dict[str, gcp.organizations.Project] = {}
    request_labels: dict[str, dict[str, object]] = {}

    for te in reg.team_envs():
        if not te.team.cloud_accounts:
            continue  # direct-API-only team: no project (project links are quota-limited)
        created = project(
            tree=tree,
            team=te.team.slug,
            name=te.slug,
            project_id=reg.global_name(te.slug),
            labels=te.tags,
            services=VERTEX_SERVICES if te.team.uses(Channel.VERTEX) else [],
        )
        projects[te.slug] = created.project_id
        created_projects[te.slug] = created
        for app in te.team.apps_for(Channel.VERTEX):
            request_labels[te.app_name(app)] = {"project": created.project_id, "labels": te.app_tags(app)}
        if te.monthly_budget_usd and (account := tree.billing_for(reg.global_name(te.slug))):
            budget(name=te.slug, amount=te.monthly_budget_usd, created=created, billing_account=account, tree=tree)

    pulumi.export("helias_projects", projects)
    # Labels each Vertex AI app must send on every request (labels field, or the
    # X-Vertex-AI-Labels header for partner models). Only PayGo reaches billing.
    pulumi.export("helias_vertex_request_labels", request_labels)
    return created_projects
