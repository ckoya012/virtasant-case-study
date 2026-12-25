"""helias-gemini-keys: copy the Pulumi-managed Gemini API keys into AWS Secrets Manager.

gemini/ creates the keys (they're Pulumi resources), so their values are in its
stack outputs. This writes each one to its secret, gemini/{key-name}, created by
aws/, and adds the keys' IDs to registry/key-lookup.csv.

Run from infra/ after `pulumi up` in gcp/, gemini/ and aws/:

    uv run helias-gemini-keys
"""

from helias import lookup, secrets, stacks
from helias.registry import ApiKey, Channel, LookupRow, load


def main() -> None:
    reg = load()
    values: dict[str, str] = stacks.output("gemini", "helias_gemini_keys", show_secrets=True)
    ids = {row["key_name"]: row["provider_key_id"] for row in stacks.output("gemini", "helias_key_lookup")}

    rows: list[LookupRow] = []
    for te in reg.team_envs(Channel.GEMINI):
        for app in te.team.apps_for(Channel.GEMINI):
            key = ApiKey(provider=Channel.GEMINI, team_env=te, app=app)
            if not (value := values.get(key.name)):
                print(f"missing  {key.name}: run `pulumi up` in gemini/")
                continue
            secrets.put(key.secret_name, value)
            print(f"stored   {key.secret_name}")
            rows.append(te.lookup_row(app, key.provider, ids.get(key.name)))

    lookup.upsert(rows, close_others_for=Channel.GEMINI)
    print(f"\n{len(rows)} keys stored; lookup rows in {lookup.path()}")


if __name__ == "__main__":
    main()
