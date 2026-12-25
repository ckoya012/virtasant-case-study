"""The original Virtasant case-study OpenAI project."""

import pulumi
import pulumi_openai as openai


def build() -> openai.Project:
    name = pulumi.Config().get("projectName") or "virtasant-case-study"
    project = openai.Project(name, name=name)
    pulumi.export("project_id", project.id)
    pulumi.export("project_name", project.name)
    return project
