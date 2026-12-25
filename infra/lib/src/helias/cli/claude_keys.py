"""helias-claude-keys: store the Claude API keys created in the Console.

Claude keys can't be created through the API or the `ant` CLI. Create each one
in the Console (API keys -> Create key), scoped to its team env workspace and
linked to its service account, with the name this command prints. Then run:

    ANTHROPIC_API_KEY=sk-ant-admin-... uv run helias-claude-keys

For each key it finds by name in its workspace, it asks for the value (hidden
input), writes it to AWS Secrets Manager as anthropic/{key-name}, and adds the
key ID to registry/key-lookup.csv. Keys already stored are skipped; pass
--force to replace them.

Non-interactive: pass --from-stdin and pipe lines of `{short-name}: {value}` (or
`{key-name}: {value}`), e.g. `uv run helias-claude-keys --from-stdin < keys.txt`.
"""

import argparse
import getpass
import json
import os
import sys
import urllib.request
from typing import Any, Final

from helias import lookup, secrets, stacks
from helias.registry import ApiKey, Channel, LookupRow, load

API: Final = "https://api.anthropic.com/v1/organizations/api_keys"


def keys_in(workspace_id: str) -> dict[str, str]:
    """Key name -> key ID for the active keys in a workspace (Admin API)."""
    req = urllib.request.Request(
        f"{API}?workspace_id={workspace_id}&status=active&limit=100",
        headers={"x-api-key": os.environ["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01"},
    )
    with urllib.request.urlopen(req) as resp:
        data: list[dict[str, Any]] = json.load(resp)["data"]
    return {k["name"]: k["id"] for k in data}


def read_stdin_values() -> dict[str, str]:
    """`short-name: value` lines -> {name: value}. Names may be short names or key names."""
    values: dict[str, str] = {}
    for line in sys.stdin:
        name, sep, value = line.partition(":")
        if sep and value.strip():
            values[name.strip()] = value.strip()
    return values


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--force", action="store_true", help="replace values already in Secrets Manager")
    parser.add_argument("--from-stdin", action="store_true", help="read `short-name: value` lines from stdin")
    args = parser.parse_args()
    piped = read_stdin_values() if args.from_stdin else {}

    reg = load()
    workspaces: dict[str, str] = stacks.output("anthropic", "helias_anthropic_workspaces")
    rows: list[LookupRow] = []
    missing: list[ApiKey] = []

    for te in reg.team_envs(Channel.ANTHROPIC):
        found = keys_in(workspaces[te.slug])
        for app in te.team.apps_for(Channel.ANTHROPIC):
            key = ApiKey(provider=Channel.ANTHROPIC, team_env=te, app=app)
            if not (key_id := found.get(key.name)):
                missing.append(key)
                continue
            rows.append(te.lookup_row(app, key.provider, key_id))
            if secrets.has_value(key.secret_name) and not args.force:
                print(f"stored   {key.secret_name}  ({key_id})")
                continue
            if args.from_stdin:
                value = piped.get(app.short_name) or piped.get(key.name) or ""
            else:
                value = getpass.getpass(f"value for {key.name} ({te.slug}): ").strip()
            if value:
                secrets.put(key.secret_name, value)
                print(f"stored   {key.secret_name}  ({key_id})")

    lookup.upsert(rows, close_others_for=Channel.ANTHROPIC)
    if missing:
        print("\nNot created yet. In the Console, create these keys (workspace -> service account -> name):")
        for key in missing:
            print(f"  {key.team_env.slug:22} {key.team_env.app_name(key.app):28} {key.name}")
    print(f"\n{len(rows)} of {len(rows) + len(missing)} keys found; lookup rows in {lookup.path()}")


if __name__ == "__main__":
    main()
