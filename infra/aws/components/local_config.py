"""Secret helias/local-config: the backup of this deployment's local-only files.

Pulumi creates the secret and never its value (so the files stay out of Pulumi state);
`uv run helias-local-config push` stores them, `pull` restores them after a fresh clone.
See lib/src/helias/local_config.py for the file list.
"""

import pulumi
import pulumi_aws as aws

NAME = "helias/local-config"
TAGS = {"app-id": "helias-infra", "team": "ai-platform", "cost-center": "cc-1300", "managed-by": "pulumi"}


def build() -> aws.secretsmanager.Secret:
    secret = aws.secretsmanager.Secret(
        NAME,
        name=NAME,
        description="Backup of the local-only files (helias.local.yaml, key-lookup.csv, Pulumi.prod.yaml); "
        "value set by helias-local-config push",
        recovery_window_in_days=30,
        tags=TAGS,
        opts=pulumi.ResourceOptions(protect=True),
    )
    pulumi.export("local_config_secret", secret.name)
    return secret
