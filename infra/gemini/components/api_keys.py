"""Helias Gemini API keys: one per Gemini app per env, in that app's own project.

    Folder storefront                                     from gcp/
    └─ Project app2101--storefront--prod              from gcp/ (ID hl--app2101--storefront--prod)
       └─ API key app2101--storefront--prod--01       key ID and display name

Keys are restricted to the Gemini API, because the API rejects unrestricted
keys. Bump the app's `key_rotation` to rotate: the new key is created before the
old one is deleted.

Deploy gcp/ first. While `platforms.gcp.org_id` is null there are no projects,
so this creates nothing.
"""

import pulumi
import pulumi_gcp as gcp

from helias.registry import Channel, LookupRow, Registry


def build(reg: Registry) -> None:
    if not reg.platform("gcp").get("org_id"):
        pulumi.log.warn("registry platforms.gcp.org_id is null: skipping Helias Gemini API keys (gcp/ has no projects)")
        return

    keys: dict[str, pulumi.Output[str]] = {}
    lookup: list[LookupRow] = []
    for te in reg.team_envs(Channel.GEMINI):
        for app in te.team.apps_for(Channel.GEMINI):
            key_name = te.key_name(app)
            key = gcp.projects.ApiKey(
                key_name,
                project=reg.global_name(te.app_name(app)),
                name=key_name,
                display_name=key_name,
                restrictions={"api_targets": [{"service": "generativelanguage.googleapis.com"}]},
            )
            keys[key_name] = pulumi.Output.secret(key.key_string)
            lookup.append(te.lookup_row(app, Channel.GEMINI, key.uid))

    # Read one with: pulumi stack output helias_gemini_keys --show-secrets
    pulumi.export("helias_gemini_keys", keys)
    pulumi.export("helias_key_lookup", lookup)
