"""Small helpers for IAM policy JSON."""

import json

type Statement = dict[str, object]


def policy(*statements: Statement) -> str:
    """A policy document with the given statements."""
    return json.dumps({"Version": "2012-10-17", "Statement": list(statements)})


def allow(actions: str | list[str], resources: str | list[str]) -> Statement:
    return {"Effect": "Allow", "Action": actions, "Resource": resources}


def trust(service: str) -> str:
    """Assume-role policy letting an AWS service, e.g. lambda.amazonaws.com, use the role."""
    return policy({"Effect": "Allow", "Principal": {"Service": service}, "Action": "sts:AssumeRole"})
