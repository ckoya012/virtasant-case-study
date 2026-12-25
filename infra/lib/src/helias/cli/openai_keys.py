"""helias-openai-keys: create the Helias OpenAI API keys that Pulumi can't manage.

The OpenAI Pulumi provider creates projects and service accounts but has no API
key resource, so this creates one key per service account through the Admin
API: POST /v1/organization/projects/{project}/service_accounts/{sa}/api_keys.

Each key is named {app-id}--{short-name}--{env}--{NN}, the same as its service
account plus the app's rotation number. Safe to rerun: service accounts that
already have a key with that name are skipped.

    secrets  -> AWS Secrets Manager, openai/{key-name}   (the secret itself is created
                by `pulumi up` in aws/; this writes its value with the AWS CLI)
                and ~/.config/virtasant/helias-keys.env   (mode 600, local copy)
    key IDs  -> registry/key-lookup.csv                  (lookup table rows, no secrets)

Run from infra/ after `pulumi up` in openai/ and aws/:

    OPENAI_ADMIN_KEY=sk-admin-... uv run helias-openai-keys
"""

import json
import os
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Final

from helias import lookup, secrets, stacks
from helias.registry import ApiKey, Channel, LookupRow, load

API: Final = "https://api.openai.com/v1"
EXPIRES_IN_SECONDS: Final = 90 * 24 * 3600  # same 90 days as the Bedrock keys
LOCAL_SECRETS: Final = Path.home() / ".config" / "virtasant" / "helias-keys.env"

type Json = dict[str, Any]


def call(method: str, api_path: str, body: Json | None = None) -> Json:
    req = urllib.request.Request(
        API + api_path,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {os.environ['OPENAI_ADMIN_KEY']}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as err:
        raise SystemExit(f"{method} {api_path}: {err.code} {err.read().decode()}") from err


def save_local(env_name: str, value: str) -> None:
    LOCAL_SECRETS.parent.mkdir(parents=True, exist_ok=True)
    lines = LOCAL_SECRETS.read_text().splitlines() if LOCAL_SECRETS.exists() else []
    lines = [line for line in lines if not line.startswith(f"{env_name}=")] + [f"{env_name}={value}"]
    LOCAL_SECRETS.write_text("\n".join(lines) + "\n")
    LOCAL_SECRETS.chmod(0o600)


def read_local(env_name: str) -> str | None:
    if not LOCAL_SECRETS.exists():
        return None
    for line in LOCAL_SECRETS.read_text().splitlines():
        name, _, value = line.partition("=")
        if name == env_name:
            return value
    return None


def ensure_key(key: ApiKey, project_id: str, accounts: dict[str, str], existing: dict[str, str]) -> str:
    """The key's ID, creating the key under its service account if it doesn't exist yet."""
    te, sa_name = key.team_env, key.team_env.app_name(key.app)
    if sa_name not in accounts:
        raise SystemExit(f"service account {sa_name} not found in {te.slug}: run `pulumi up` in openai/ first")
    if key_id := existing.get(key.name):
        print(f"exists   {te.slug:20} {key.name}  {key_id}")
        return key_id
    created = call(
        "POST",
        f"/organization/projects/{project_id}/service_accounts/{accounts[sa_name]}/api_keys",
        {"name": key.name, "expires_in_seconds": EXPIRES_IN_SECONDS},
    )
    save_local(lookup.env_var(key.provider, key.name), created["value"])
    print(f"created  {te.slug:20} {key.name}  {created['id']}")
    return created["id"]


def main() -> None:
    reg = load()
    projects = stacks.output("openai", "helias_openai_projects")
    rows: list[LookupRow] = []

    for te in reg.team_envs(Channel.OPENAI):
        project_id = projects[te.slug]
        project_path = f"/organization/projects/{project_id}"
        accounts = {sa["name"]: sa["id"] for sa in call("GET", f"{project_path}/service_accounts?limit=100")["data"]}
        existing = {k["name"]: k["id"] for k in call("GET", f"{project_path}/api_keys?limit=100")["data"]}

        for app in te.team.apps_for(Channel.OPENAI):
            key = ApiKey(provider=Channel.OPENAI, team_env=te, app=app)
            key_id = ensure_key(key, project_id, accounts, existing)
            if value := read_local(lookup.env_var(key.provider, key.name)):
                secrets.put(key.secret_name, value)
                print(f"         stored in Secrets Manager as {key.secret_name}")
            else:
                print(f"         no local copy of {key.name}: rotate it to store a value")
            rows.append(te.lookup_row(app, key.provider, key_id))

    lookup.upsert(rows, close_others_for=Channel.OPENAI)
    print(f"\n{len(rows)} keys. Local copies in {LOCAL_SECRETS}; lookup rows in {lookup.path()}")


if __name__ == "__main__":
    main()
