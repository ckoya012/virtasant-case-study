"""Helias on Google Cloud: billing-export storage, the folder tree, team env projects and AI Studio projects.

components/storage.py     Cloud Storage bucket for billing exports
components/hierarchy.py   department, sub-department and team folders (needs an Organization)
components/org_policies.py  organization policies (allowed IAM members)
components/projects.py    one project per team env, where Vertex AI runs, with a budget
components/ai_studio.py   one project per Gemini app per env
components/vertex.py      per Vertex AI app: service account + API key bound to it
components/billing_export.py  BigQuery datasets the Cloud Billing exports write to (one per billing account)
components/billing_reader.py  keyless (Workload Identity Federation) read access for the AWS collector
"""

from components import ai_studio, billing_export, billing_reader, hierarchy, org_policies, projects, storage, vertex
from helias.registry import load

registry = load()

storage.build()
if tree := hierarchy.build(registry):
    org_policies.build(registry, tree.opts)
    team_projects = projects.build(registry, tree)
    ai_studio.build(registry, tree)
    vertex.build(registry, tree, team_projects)
    gcp_cfg = registry.platform("gcp")
    export = billing_export.build(
        tree,
        {registry.global_name(slug): p for slug, p in team_projects.items()},
        {str(account): project for account, project in (gcp_cfg.get("billing_export_projects") or {}).items()},
        gcp_cfg.get("billing_export_admins") or [],
    )
    if export:
        reader = gcp_cfg["billing_reader"]
        billing_reader.build(tree, export, aws_account=str(reader["aws_account"]), aws_role=reader["aws_role"])
