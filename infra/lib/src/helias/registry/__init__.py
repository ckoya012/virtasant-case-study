"""The Helias team registry: `load()` it, then build names and tags from the objects."""

from helias.registry.loader import RegistryError, find_registry, infra_root, load
from helias.registry.model import (
    KEY_PROVIDERS,
    ApiKey,
    App,
    Channel,
    Department,
    LookupRow,
    Registry,
    Tags,
    Team,
    TeamEnv,
)
from helias.registry.naming import bedrock_profile_name, join

__all__ = [
    "KEY_PROVIDERS",
    "ApiKey",
    "App",
    "Channel",
    "Department",
    "LookupRow",
    "Registry",
    "RegistryError",
    "Tags",
    "Team",
    "TeamEnv",
    "bedrock_profile_name",
    "find_registry",
    "infra_root",
    "join",
    "load",
]
