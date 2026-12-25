"""Helias folders: departments, sub-departments and teams under the Organization.

    Organization                                Company
    └─ Folder ecommerce                          Department
       └─ Folder customer-service                       Sub-department
          └─ Folder customer-care                    Team

Folders need an Organization resource (a Cloud Identity or Workspace domain).
While `platforms.gcp.org_id` is null, `build` returns None and nothing is created.
"""

from dataclasses import dataclass
from typing import TYPE_CHECKING

import pulumi
import pulumi_gcp as gcp

if TYPE_CHECKING:
    from helias.registry import Registry

# APIs the quota project must have for this stack's admin calls.
QUOTA_PROJECT_SERVICES = (
    "cloudresourcemanager.googleapis.com",  # folders and projects
    "cloudbilling.googleapis.com",  # linking projects to the billing account
    "billingbudgets.googleapis.com",  # budgets
    "serviceusage.googleapis.com",  # enabling APIs in the new projects
    "apikeys.googleapis.com",  # the Vertex AI API keys (vertex.py)
    "orgpolicy.googleapis.com",  # the per-project org policy exception (vertex.py)
)


@dataclass(frozen=True, slots=True)
class Tree:
    """What the project modules need: team folders and the options to create resources with."""

    team_folders: dict[str, gcp.organizations.Folder]  # keyed by team slug
    protect: bool
    billing_account: str
    billed_projects: frozenset[str] | None  # None: every project gets billing
    extra_billing: dict[str, str]  # project ID -> another billing account
    opts: pulumi.ResourceOptions

    def billing_for(self, project_id: str) -> str | None:
        """The billing account to link, or None while the accounts' project quotas are full."""
        if extra := self.extra_billing.get(project_id):
            return extra
        if self.billed_projects is None or project_id in self.billed_projects:
            return self.billing_account
        return None


def build(reg: Registry) -> Tree | None:
    cfg = reg.platform("gcp")
    if not (org_id := cfg.get("org_id")):
        pulumi.log.warn(
            "registry platforms.gcp.org_id is null: skipping the Helias folders and projects. "
            "Folders need a Google Cloud Organization (Cloud Identity or Workspace domain)."
        )
        return None

    # Resource Manager and Billing Budgets reject user credentials without a quota project.
    provider = gcp.Provider(
        "helias-org",
        project=cfg["quota_project"],
        billing_project=cfg["quota_project"],
        user_project_override=True,
    )
    quota_apis = [
        gcp.projects.Service(
            f"quota-{svc.split('.')[0]}",
            project=cfg["quota_project"],
            service=svc,
            disable_on_destroy=False,
        )
        for svc in QUOTA_PROJECT_SERVICES
    ]
    opts = pulumi.ResourceOptions(provider=provider, depends_on=quota_apis)

    # Departments and sub-departments. Parents come before children in the registry.
    folders: dict[str, gcp.organizations.Folder] = {}
    for dept in reg.departments:
        folders[dept.slug] = gcp.organizations.Folder(
            f"folder-{dept.node}",
            display_name=dept.node,
            parent=folders[dept.parent].name if dept.parent else f"organizations/{org_id}",
            deletion_protection=reg.protect_resources,
            opts=opts,
        )

    team_folders = {
        team.slug: gcp.organizations.Folder(
            f"folder-{team.node}",
            display_name=team.node,
            parent=folders[team.department].name,
            deletion_protection=reg.protect_resources,
            opts=opts,
        )
        for team in reg.teams
    }
    billed = cfg.get("billed_projects")
    if billed is not None:
        pulumi.log.warn(f"registry platforms.gcp.billed_projects is set: only {len(billed)} projects get billing")
    return Tree(
        team_folders=team_folders,
        protect=reg.protect_resources,
        billing_account=cfg["billing_account"],
        billed_projects=frozenset(billed) if billed is not None else None,
        extra_billing={
            project: account
            for account, projects in (cfg.get("extra_billing_accounts") or {}).items()
            for project in projects
        },
        opts=opts,
    )
