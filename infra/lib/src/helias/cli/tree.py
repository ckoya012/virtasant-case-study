"""helias-tree: print the department tree with every team env and its API key names."""

from helias.registry import Registry, TeamEnv, load


def render(reg: Registry) -> list[str]:
    lines: list[str] = []
    depth: dict[str, int] = {}
    for d in reg.departments:
        depth[d.slug] = depth[d.parent] + 1 if d.parent else 0
        indent = "  " * depth[d.slug]
        lines.append(f"{indent}{d.name} ({d.node})")
        for t in (t for t in reg.teams if t.department == d.slug):
            lines.append(f"{indent}  {t.name} ({t.node}, {t.cost_center})")
            for env in reg.envs:
                te = TeamEnv(t, env)
                keys = ", ".join(te.key_name(a) for a in t.apps)
                lines.append(f"{indent}    {te.slug}  keys: {keys}")
    return lines


def main() -> None:
    print("\n".join(render(load())))


if __name__ == "__main__":
    main()
