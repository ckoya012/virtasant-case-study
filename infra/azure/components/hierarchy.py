"""Helias management groups: departments and teams under the hand-made `helias` group.

Tenant Root Group
└─ Management group helias                    Company (created by hand; referenced)
   └─ Management group ecommerce               Department
      └─ Management group customer-service            Sub-department
         └─ Management group customer-care         Team
"""

from typing import TYPE_CHECKING

import pulumi
from pulumi_azure_native import management

if TYPE_CHECKING:
    from helias.registry import Registry

MG_PREFIX = "/providers/Microsoft.Management/managementGroups/"


def _mg(group_id: str, display_name: str, parent_id: pulumi.Input[str]) -> management.ManagementGroup:
    return management.ManagementGroup(
        f"mg-{group_id}",
        group_id=group_id,
        display_name=display_name,
        details={"parent": {"id": parent_id}},
    )


def build(reg: Registry) -> dict[str, management.ManagementGroup]:
    """Team management groups, keyed by team slug."""
    root_id = MG_PREFIX + reg.platform("azure")["root_management_group"]

    # Departments and sub-departments. Parents come before children in the registry.
    groups: dict[str, management.ManagementGroup] = {}
    for dept in reg.departments:
        groups[dept.slug] = _mg(dept.node, dept.name, groups[dept.parent].id if dept.parent else root_id)

    teams = {team.slug: _mg(team.node, team.name, groups[team.department].id) for team in reg.teams}
    pulumi.export("helias_team_management_groups", {slug: mg.name for slug, mg in teams.items()})
    return teams
