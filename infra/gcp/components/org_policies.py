"""Organization policies Pulumi manages for the GCP organization (registry platforms.gcp.org_id).

    iam.managed.allowedPolicyMembers   IAM may name principals from the org, plus the registry's
                                       platforms.gcp.allowed_outside_members (the Gmail account
                                       that runs Pulumi, and Google's billing-export service account)

The org was created with secure-by-default policies; this one replaced domain-restricted
sharing (iam.allowedPolicyMembersDomains) so a consumer Gmail account could be granted
roles. Project-level exceptions live next to what needs them (vertex.py).
"""

import json
from typing import TYPE_CHECKING

import pulumi
import pulumi_gcp as gcp

if TYPE_CHECKING:
    from helias.registry import Registry

ALLOWED_MEMBERS = "iam.managed.allowedPolicyMembers"


def build(reg: Registry, opts: pulumi.ResourceOptions) -> None:
    cfg = reg.platform("gcp")
    org = f"organizations/{cfg['org_id']}"
    parameters = {
        "allowedMemberSubjects": list(cfg.get("allowed_outside_members") or []),
        "allowedPrincipalSets": [f"//cloudresourcemanager.googleapis.com/{org}"],
    }
    gcp.orgpolicy.Policy(
        "allowed-policy-members",
        name=f"{org}/policies/{ALLOWED_MEMBERS}",
        parent=org,
        spec={"rules": [{"enforce": "TRUE", "parameters": json.dumps(parameters)}]},
        # Created by hand during the org setup; Pulumi took it over.
        opts=pulumi.ResourceOptions.merge(opts, pulumi.ResourceOptions(import_=f"{org}/policies/{ALLOWED_MEMBERS}")),
    )
