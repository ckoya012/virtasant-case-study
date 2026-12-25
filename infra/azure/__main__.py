"""Helias on Azure: billing-export storage, management groups, team env subscriptions and Foundry apps.

components/storage.py        Storage Account + Blob container for billing exports
components/cost_export.py    Cost Management FOCUS export (daily, Parquet) into that container
components/hierarchy.py      department and team management groups under `helias`
components/subscriptions.py  one subscription per team env (needs a billing scope)
components/foundry.py        per app: resource group + Foundry resource
"""

from components import cost_export, foundry, hierarchy, storage, subscriptions
from helias.registry import load

registry = load()

account, container = storage.build()
cost_export.build(registry.platform("azure")["billing_scope"], account, container)
team_groups = hierarchy.build(registry)
team_subscriptions = subscriptions.build(registry, team_groups)
foundry.build(registry, team_subscriptions)
