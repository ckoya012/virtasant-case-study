"""Google AI Studio projects: one labelled GCP project per Gemini app per env.

    Folder storefront
    └─ Project app2101--search--prod        ID hl--app2101--search--prod,
                                             labels cost-center / app-id / env

The Gemini API bill stops at the project, so each Gemini app gets its own
project, in its team's folder. The gemini/ stack adds the API keys.
"""

from typing import TYPE_CHECKING

import pulumi

from components.projects import budget, project
from helias.registry import Channel, Registry

if TYPE_CHECKING:
    from components.hierarchy import Tree

GEMINI_SERVICES = ["generativelanguage.googleapis.com", "apikeys.googleapis.com"]


def build(reg: Registry, tree: Tree) -> None:
    app_projects: dict[str, pulumi.Output[str]] = {}
    for te in reg.team_envs(Channel.GEMINI):
        for app in te.team.apps_for(Channel.GEMINI):
            name = te.app_name(app)
            created = project(
                tree=tree,
                team=te.team.slug,
                name=name,
                project_id=reg.global_name(name),
                labels=te.app_tags(app),
                services=GEMINI_SERVICES,
            )
            app_projects[name] = created.project_id
            if te.monthly_budget_usd and (account := tree.billing_for(reg.global_name(name))):
                budget(name=name, amount=te.monthly_budget_usd, created=created, billing_account=account, tree=tree)
    pulumi.export("helias_gemini_app_projects", app_projects)
