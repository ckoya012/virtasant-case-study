"""helias-local-config: back up or restore the local-only files in AWS Secrets Manager.

    uv run helias-local-config status          which files differ from the stored copy
    uv run helias-local-config push            store every local-only file (replaces the value)
    uv run helias-local-config pull [--force]  write the stored files (after a fresh clone)

See helias/local_config.py for the file list.
"""

import argparse
import sys

from helias import local_config


def main() -> None:
    parser = argparse.ArgumentParser(prog="helias-local-config", description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status", help="compare local files with the stored copy")
    sub.add_parser("push", help="store every local-only file in Secrets Manager")
    pull = sub.add_parser("pull", help="write the stored files")
    pull.add_argument("--force", action="store_true", help="overwrite files that differ (keeps <file>.bak)")
    args = parser.parse_args()

    if args.command == "status":
        for rel, state in local_config.compare().items():
            print(f"{state:12} {rel}")
    elif args.command == "push":
        paths = local_config.push()
        print(f"stored {len(paths)} files in {local_config.SECRET}:")
        for rel in paths:
            print(f"  {rel}")
    else:
        result = local_config.pull(force=args.force)
        for rel in result.written:
            print(f"wrote     {rel}")
        for rel in result.unchanged:
            print(f"unchanged {rel}")
        for rel in result.conflicts:
            print(f"differs   {rel} (kept the local file; --force to overwrite)")
        if result.conflicts:
            sys.exit(1)


if __name__ == "__main__":
    main()
