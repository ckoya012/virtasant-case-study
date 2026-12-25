"""Write API key values into AWS Secrets Manager with the AWS CLI.

Pulumi (aws/components/dummy_traffic.py) creates each secret but never its
value, so key values stay out of Pulumi state. These helpers fill them in.
"""

import json
import subprocess


def put(secret_name: str, value: str) -> str:
    """aws secretsmanager put-secret-value, reading the value from stdin so it never hits argv.
    Returns the new version ID."""
    out = subprocess.run(
        [
            "aws", "secretsmanager", "put-secret-value",
            "--secret-id", secret_name,
            "--secret-string", "file:///dev/stdin",
            "--query", "VersionId", "--output", "text",
        ],
        input=value,
        text=True,
        check=True,
        capture_output=True,
    )  # fmt: skip
    return out.stdout.strip()


def get(secret_name: str) -> str:
    """aws secretsmanager get-secret-value: the current SecretString."""
    out = subprocess.run(
        ["aws", "secretsmanager", "get-secret-value", "--secret-id", secret_name,
         "--query", "SecretString", "--output", "text"],
        text=True,
        check=True,
        capture_output=True,
    )  # fmt: skip
    return out.stdout.rstrip("\n")


def has_value(secret_name: str) -> bool:
    """Whether the secret already holds a value (without reading it)."""
    out = subprocess.run(
        ["aws", "secretsmanager", "describe-secret", "--secret-id", secret_name, "--output", "json"],
        text=True,
        check=True,
        capture_output=True,
    )
    return bool(json.loads(out.stdout).get("VersionIdsToStages"))
