#!/usr/bin/env python3
"""Enforce the pull request changed-path limit."""

import subprocess
import sys


def git(*args):
    return subprocess.run(
        ["git", *args], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE
    ).stdout


def main():
    if len(sys.argv) != 3:
        print("Usage: check_pr_changed_paths.py BASE HEAD", file=sys.stderr)
        return 2
    try:
        if git("rev-parse", "--is-shallow-repository").strip() != b"false":
            raise ValueError("repository history is shallow")
        base, head = (
            git("rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}")
            .strip()
            .decode("ascii")
            for ref in sys.argv[1:]
        )
        merge_base = git("merge-base", base, head).strip().decode("ascii")
        if not merge_base:
            raise ValueError("no merge base")
        output = git(
            "diff", "--ignore-submodules=none", "--no-renames", "--name-only",
            "-z", merge_base, head, "--"
        )
        paths = set(output.split(b"\0")) - {b""}
    except (subprocess.CalledProcessError, ValueError, UnicodeError) as error:
        print(f"Unable to check changed paths: {error}", file=sys.stderr)
        return 2
    print(f"Pull request changes {len(paths)} unique paths (limit: 30).")
    return 0 if len(paths) <= 30 else 1


if __name__ == "__main__":
    sys.exit(main())
