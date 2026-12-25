"""Helias on the OpenAI API Platform: one project per team env, app service accounts, spend controls.

Uses OpenAI's official Terraform provider (openai/openai), bridged into Pulumi.
`pulumi install` generates its Python SDK into sdks/openai from the `packages`
entry in Pulumi.yaml. The provider authenticates with an Admin API key from the
OPENAI_ADMIN_KEY environment variable.

    components/case_study_project.py   the original case-study project
    components/projects.py             one project per team env
    components/access.py               app service accounts, custom role, group
    components/spending.py             hard spend limit and alerts per project
"""

from components import access, case_study_project, projects, spending
from helias.registry import load

registry = load()

case_study_project.build()
team_projects = projects.build(registry)
access.build(registry, team_projects)
spending.build(registry, team_projects)
