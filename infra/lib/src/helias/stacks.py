"""Read outputs from the Pulumi stacks in infra/."""

import json
import os
import subprocess
from typing import Any

from helias.registry import infra_root


def output(project: str, name: str, *, show_secrets: bool = False, stack: str = "prod") -> Any:  # noqa: ANN401 - JSON
    """`pulumi stack output <name> --json` in infra/<project>/."""
    out = subprocess.run(
        ["pulumi", "stack", "output", name, "--json", "--stack", stack, *(["--show-secrets"] if show_secrets else [])],
        cwd=infra_root() / project,
        capture_output=True,
        text=True,
        check=True,
        env=os.environ | {"PULUMI_CONFIG_PASSPHRASE": os.environ.get("PULUMI_CONFIG_PASSPHRASE", "")},
    )
    return json.loads(out.stdout)
