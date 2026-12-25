"""The original Virtasant case-study Claude workspace."""

import pulumi
import pulumi_anthropic as anthropic


def build() -> anthropic.Workspace:
    name = pulumi.Config().get("workspaceName") or "virtasant-case-study"
    workspace = anthropic.Workspace(
        name,
        name=name,
        tags={"project": pulumi.get_project(), "stack": pulumi.get_stack(), "managed-by": "pulumi"},
    )
    pulumi.export("workspace_id", workspace.id)
    pulumi.export("workspace_name", workspace.name)
    return workspace
