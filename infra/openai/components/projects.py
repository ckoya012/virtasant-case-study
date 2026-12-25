"""One OpenAI project per team env: the env container.

    Organization (Helias)
    └─ Project storefront--prod

OpenAI has no folders or tags, so department and team live in the name and the
registry. Only teams with an app on OpenAI get projects.
"""

import pulumi
import pulumi_openai as openai

from helias.registry import Channel, Registry


def build(reg: Registry) -> dict[str, openai.Project]:
    """Projects keyed by team env slug."""
    projects = {te.slug: openai.Project(te.slug, name=te.slug) for te in reg.team_envs(Channel.OPENAI)}
    pulumi.export("helias_openai_projects", {slug: p.id for slug, p in projects.items()})
    return projects
