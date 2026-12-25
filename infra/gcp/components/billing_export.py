"""Destinations for the Cloud Billing export to BigQuery (the GCP part of the billing raw zone).

    One BigQuery dataset helias_billing per billing account (US multi-region, no
    table expiration), in the project named by the registry
    platforms.gcp.billing_export_projects:

        <main billing account>    -> <admin project>.helias_billing
        <second billing account>  -> hl--ai-platform--prod.helias_billing

The console only offers projects billed to the account being exported, so the
accounts can't share one dataset. Turning the export on is console-only (Billing
-> Billing export -> BigQuery export -> Detailed usage cost), once per account;
Google has no API for it. Each export writes gcp_billing_export_resource_v1_<ACCOUNT>.
"""

from dataclasses import dataclass
from typing import TYPE_CHECKING

import pulumi
import pulumi_gcp as gcp

if TYPE_CHECKING:
    from components.hierarchy import Tree

DATASET = "helias_billing"
# Runs the collector's query jobs and hosts the workload identity pool.
OWNER_PROJECT = "hl--ai-platform--prod"
LABELS = {"app-id": "billing-raw-zone", "team": "ai-platform", "cost-center": "cc-1300", "managed-by": "pulumi"}


@dataclass(frozen=True, slots=True)
class Export:
    owner: gcp.organizations.Project  # the reader's home project (pool, query jobs)
    datasets: dict[str, gcp.bigquery.Dataset]  # billing account -> its export dataset
    primary_account: str  # its dataset is in the owner project and predates the others

    def primary(self, account: str) -> bool:
        """Resources for the primary account keep their original names (no replacement)."""
        return account == self.primary_account


def _dataset(tree: Tree, account: str, project_id: pulumi.Input[str], *, primary: bool) -> gcp.bigquery.Dataset:
    apis = [
        gcp.projects.Service(
            f"billing-export-{name}{'' if primary else f'-{account}'}",
            project=project_id, service=service, disable_on_destroy=False, opts=tree.opts,
        )
        for name, service in (
            ("bigquery", "bigquery.googleapis.com"),
            ("datatransfer", "bigquerydatatransfer.googleapis.com"),  # the console sets the export up as a transfer
        )
    ]  # fmt: skip
    return gcp.bigquery.Dataset(
        # The first dataset keeps its original resource name (no replacement).
        DATASET if primary else f"{DATASET}-{account}",
        project=project_id,
        dataset_id=DATASET,
        friendly_name=f"Helias Cloud Billing export ({account})",
        description=f"Cloud Billing detailed usage cost export of billing account {account}. No table expiration.",
        location="US",  # the export supports US / EU multi-regions and some regions; this can't change later
        delete_contents_on_destroy=False,
        labels=LABELS,
        opts=pulumi.ResourceOptions.merge(tree.opts, pulumi.ResourceOptions(depends_on=apis)),
    )


def build(
    tree: Tree, projects_by_id: dict[str, gcp.organizations.Project], destinations: dict[str, str], admins: list[str]
) -> Export | None:
    """projects_by_id: Helias projects by project ID. A destination outside it (virtasant-case-study)
    is a project Pulumi doesn't manage; its ID is used as is."""
    if not (owner := projects_by_id.get(OWNER_PROJECT)):
        return None
    datasets: dict[str, gcp.bigquery.Dataset] = {}
    primary_account = ""
    for account, project_id in destinations.items():
        primary = project_id == OWNER_PROJECT
        managed = projects_by_id.get(project_id)
        dataset = _dataset(tree, account, managed.project_id if managed else project_id, primary=primary)
        datasets[account] = dataset
        if primary:
            primary_account = account
        if not primary:
            continue  # outside-org projects: the console user already owns them
        # What Google's setup docs require of whoever turns the export on, scoped to this
        # project: BigQuery Admin (transfers, datasets) and resourcemanager.projects.update
        # (in Editor), plus Data Owner on the dataset to grant the export's service account.
        for member in admins:
            who = member.split(":", 1)[1].split("@")[0]
            for role in ("roles/bigquery.admin", "roles/editor"):
                gcp.projects.IAMMember(
                    f"billing-export-{who}-{role.split('/')[1].replace('.', '-')}",
                    project=owner.project_id, role=role, member=member, opts=tree.opts,
                )  # fmt: skip
            gcp.bigquery.DatasetIamMember(
                f"billing-export-{who}-data-owner",
                project=owner.project_id,
                dataset_id=dataset.dataset_id,
                role="roles/bigquery.dataOwner",
                member=member,
                opts=tree.opts,
            )
    pulumi.export(
        "billing_export_datasets",
        pulumi.Output.all(*[pulumi.Output.concat(d.project, ".", d.dataset_id) for d in datasets.values()]),
    )
    return Export(owner=owner, datasets=datasets, primary_account=primary_account)
