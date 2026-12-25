"""The original Virtasant case-study Gemini key, in the AI Studio "Default Gemini Project".

Every AI Studio project is a Google Cloud project, and every Gemini API key is a
GCP API key restricted to the Generative Language API.
"""

import pulumi
import pulumi_gcp as gcp


def build() -> gcp.projects.ApiKey:
    key_name = pulumi.Config().get("keyName") or "virtasant-case-study"
    project = gcp.config.project

    # disable_on_destroy=False so `pulumi destroy` never turns these APIs off for
    # keys and apps that Pulumi does not manage.
    services = [
        gcp.projects.Service(name, project=project, service=service, disable_on_destroy=False)
        for name, service in (
            ("apikeys-api", "apikeys.googleapis.com"),
            ("generativelanguage-api", "generativelanguage.googleapis.com"),
        )
    ]
    api_key = gcp.projects.ApiKey(
        key_name,
        project=project,
        name=key_name,
        display_name=key_name,
        restrictions={"api_targets": [{"service": "generativelanguage.googleapis.com"}]},
        opts=pulumi.ResourceOptions(depends_on=services),
    )

    pulumi.export("project", project)
    pulumi.export("api_key_name", api_key.name)
    pulumi.export("api_key_uid", api_key.uid)
    # Read the key value with: pulumi stack output api_key --show-secrets
    pulumi.export("api_key", pulumi.Output.secret(api_key.key_string))
    return api_key
