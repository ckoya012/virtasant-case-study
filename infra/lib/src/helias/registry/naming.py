"""Naming rules shared by every provider.

    department, team  {slug}                                 engineering, search
    env container     {team}--{env}                          storefront--prod
    app in an env     {app-id}--{short-name}--{env}          app2101--storefront--prod
    API key           {app-id}--{short-name}--{env}--{NN}    app2101--storefront--prod--01
    globally unique   {prefix}--{name}                       hl--storefront--prod

"--" splits the parts of every name, and single hyphens stay inside a part.
Names never carry the cost center, because it changes and accounts and project
IDs can't be renamed; it's a tag instead.
"""

import re
from typing import Final

SEP: Final = "--"

COST_CENTER_RE: Final = re.compile(r"^cc-\d{4}$")
APP_ID_RE: Final = re.compile(r"^app\d{4}$")
PREFIX_RE: Final = re.compile(r"^[a-z][a-z0-9]{0,4}$")
# Single hyphens only, so "--" never appears inside a part.
SLUG_RE: Final = re.compile(r"^[a-z][a-z0-9]*(-[a-z0-9]+)*$")
DATE_RE: Final = re.compile(r"^\d{4}-\d{2}-\d{2}$")

GCP_PROJECT_ID_MAX: Final = 30  # also the GCP folder display-name limit
AWS_IAM_USER_MAX: Final = 64


def join(*parts: str) -> str:
    """join("search", "prod") -> "storefront--prod"."""
    return SEP.join(parts)


def bedrock_profile_name(name: str) -> str:
    """Bedrock inference profile names match ([0-9a-zA-Z][ _-]?)+, so "--" is rejected:
    app2201--care-bot--prod--claude-sonnet -> app2201_care-bot_prod_claude-sonnet."""
    return name.replace(SEP, "_")
