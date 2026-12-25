"""Helias on AWS: billing-export storage, the Organization tree, Bedrock apps, spend caps, dummy traffic.

components/storage.py        S3 bucket for billing exports
components/organization.py   Organization, department and team OUs, team env accounts
components/bedrock.py        per app: resource group, inference profiles, Bedrock API key
components/spend_caps.py     $ cap per account: budget + action that attaches a deny-Bedrock SCP
components/dummy_traffic.py  API key secrets and the scheduled Lambda that calls them
"""

from components import bedrock, dummy_traffic, local_config, organization, spend_caps, storage
from helias.registry import load

registry = load()

storage.build()
local_config.build()
accounts = organization.build(registry)
bedrock_apps = bedrock.build(registry, accounts)
spend_caps.build(registry, accounts)
dummy_traffic.build(registry, bedrock_apps)
