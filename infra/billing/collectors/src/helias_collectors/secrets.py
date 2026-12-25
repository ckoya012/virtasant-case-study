"""Read API credentials from AWS Secrets Manager."""

from functools import cache

import boto3


@cache
def get(name: str) -> str:
    return boto3.client("secretsmanager").get_secret_value(SecretId=name)["SecretString"].strip()
