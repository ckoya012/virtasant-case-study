"""Keyless read access to the billing export for the AWS billing collector.

    Workload identity pool helias-aws / provider aws-billing   trusts AWS account <aws_account>
    Service account billing-reader                             Data Viewer on every helias_billing
                                                               dataset, Job User on its own project
    Binding: only the AWS role <aws_role> may impersonate it

The collector Lambda (billing/ stack) signs a GetCallerIdentity request with its own
AWS credentials, exchanges it at Google STS and impersonates billing-reader. No key
is created or stored; the org forbids service account key files anyway. The exported
credential config holds no secrets.
"""

import json
from typing import TYPE_CHECKING

import pulumi
import pulumi_gcp as gcp

if TYPE_CHECKING:
    from components.billing_export import Export
    from components.hierarchy import Tree

POOL = "helias-aws"
PROVIDER = "aws-billing"
# Google's standard AWS mapping: attribute.aws_role is the role ARN without the session name.
AWS_ROLE_MAPPING = (
    "assertion.arn.contains('assumed-role') ? assertion.arn.extract('{account_arn}assumed-role/') + "
    "'assumed-role/' + assertion.arn.extract('assumed-role/{role_name}/') : assertion.arn"
)


def build(tree: Tree, export: Export, aws_account: str, aws_role: str) -> None:
    opts, project = tree.opts, export.owner
    apis = [
        gcp.projects.Service(
            f"billing-reader-{svc.split('.')[0]}", project=project.project_id, service=svc,
            disable_on_destroy=False, opts=opts,
        )
        for svc in ("iam.googleapis.com", "iamcredentials.googleapis.com", "sts.googleapis.com")
    ]  # fmt: skip
    after_apis = pulumi.ResourceOptions.merge(opts, pulumi.ResourceOptions(depends_on=apis))

    pool = gcp.iam.WorkloadIdentityPool(
        POOL,
        project=project.project_id,
        workload_identity_pool_id=POOL,
        display_name="Helias AWS workloads",
        opts=after_apis,
    )
    gcp.iam.WorkloadIdentityPoolProvider(
        PROVIDER,
        project=project.project_id,
        workload_identity_pool_id=pool.workload_identity_pool_id,
        workload_identity_pool_provider_id=PROVIDER,
        display_name="AWS billing collectors",
        aws={"account_id": aws_account},
        attribute_mapping={"google.subject": "assertion.arn", "attribute.aws_role": AWS_ROLE_MAPPING},
        attribute_condition=f"attribute.aws_role == 'arn:aws:sts::{aws_account}:assumed-role/{aws_role}'",
        opts=after_apis,
    )

    sa = gcp.serviceaccount.Account(
        "billing-reader",
        project=project.project_id,
        account_id="billing-reader",
        display_name="billing-reader",
        description="Reads the Cloud Billing export for the AWS billing collector",
        opts=after_apis,
    )
    member = sa.email.apply(lambda e: f"serviceAccount:{e}")
    for account, dataset in export.datasets.items():
        gcp.bigquery.DatasetIamMember(
            # The first grant keeps its original resource name (no replacement).
            "billing-reader-data-viewer" if export.primary(account) else f"billing-reader-data-viewer-{account}",
            project=dataset.project,
            dataset_id=dataset.dataset_id,
            role="roles/bigquery.dataViewer",
            member=member,
            opts=opts,
        )  # fmt: skip
    gcp.projects.IAMMember(
        "billing-reader-job-user", project=project.project_id, role="roles/bigquery.jobUser", member=member, opts=opts
    )
    gcp.serviceaccount.IAMMember(
        "billing-reader-aws-role",
        service_account_id=sa.name,
        role="roles/iam.workloadIdentityUser",
        member=pool.name.apply(
            lambda p: (
                f"principalSet://iam.googleapis.com/{p}/attribute.aws_role/"
                f"arn:aws:sts::{aws_account}:assumed-role/{aws_role}"
            )
        ),
        opts=opts,
    )

    config = pulumi.Output.all(project.number, sa.email).apply(
        lambda a: json.dumps(
            {
                "type": "external_account",
                "audience": (
                    f"//iam.googleapis.com/projects/{a[0]}/locations/global"
                    f"/workloadIdentityPools/{POOL}/providers/{PROVIDER}"
                ),
                "subject_token_type": "urn:ietf:params:aws:token-type:aws4_request",
                "service_account_impersonation_url": (
                    f"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/{a[1]}:generateAccessToken"
                ),
                "token_url": "https://sts.googleapis.com/v1/token",
                "credential_source": {
                    "environment_id": "aws1",
                    "regional_cred_verification_url": "https://sts.{region}.amazonaws.com?Action=GetCallerIdentity&Version=2011-06-15",
                },
            }
        )
    )  # fmt: skip
    # For billing/components/collectors.py (StackReference). No secrets in it.
    pulumi.export("billing_reader_credential_config", config)
    # Query jobs run (and bill) in the reader's own project; the datasets may be elsewhere.
    pulumi.export("billing_reader_job_project", project.project_id)
    pulumi.export(
        "billing_export_tables_datasets",
        pulumi.Output.all(
            *[pulumi.Output.concat(d.project, ".", d.dataset_id) for d in export.datasets.values()]
        ).apply(",".join),
    )
