"""One Claude workspace per team env: the env container.

    Organization (Helias)
    └─ Workspace customer-care--prod

Billing stays with the organization; each workspace has its own keys, rate
limits and spend limit. Leave the Default workspace unused. Only teams with an
app on Claude get workspaces. Set workspace spend and rate limits in the
Console: the provider has no resource for them.
"""

import pulumi
import pulumi_anthropic as anthropic

from helias.registry import Channel, Registry


def build(reg: Registry) -> dict[str, anthropic.Workspace]:
    """Workspaces keyed by team env slug."""
    workspaces = {
        te.slug: anthropic.Workspace(te.slug, name=te.slug, tags=te.tags, deletion_protection=reg.protect_resources)
        for te in reg.team_envs(Channel.ANTHROPIC)
    }
    pulumi.export("helias_anthropic_workspaces", {slug: w.id for slug, w in workspaces.items()})
    return workspaces
