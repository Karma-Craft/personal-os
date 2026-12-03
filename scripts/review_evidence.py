#!/usr/bin/env python3
"""Capture or verify the mechanical evidence for a fixed-revision review."""

import argparse
from functools import partial
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def git(*args, cwd=None, env=None):
    return subprocess.run(
        ["git", *args],
        check=True,
        capture_output=True,
        cwd=cwd,
        env=env,
    ).stdout


def repository_git(repo):
    if not repo.is_absolute():
        raise ValueError("--repo must be an absolute path to the repository root")
    repo = repo.resolve(strict=True)
    version = re.match(rb"git version (\d+)\.(\d+)\b", git("--version"))
    if version is None or tuple(map(int, version.groups())) < (2, 45):
        raise ValueError("Git 2.45 or newer is required to disable lazy fetching")
    local_vars = git("rev-parse", "--local-env-vars").decode("ascii").split()
    env = {**os.environ, "LC_ALL": "C", "GIT_ATTR_NOSYSTEM": "1", "GIT_NO_LAZY_FETCH": "1"}
    for name in (*local_vars, "GIT_ATTR_SOURCE"):
        env.pop(name, None)
    run = partial(
        git, "--no-replace-objects", "-c", "core.attributesFile=/dev/null",
        "-c", "diff.suppressBlankEmpty=false", cwd=repo, env=env,
    )
    root = Path(os.fsdecode(run("rev-parse", "--show-toplevel")[:-1])).resolve(strict=True)
    if root != repo:
        raise ValueError("--repo must be the repository root")
    return run


def commit(git, sha):
    if not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", sha):
        raise ValueError("base and head must be full lowercase commit SHAs")
    try:
        resolved = git("rev-parse", "--verify", "--end-of-options", f"{sha}^{{commit}}")
    except subprocess.CalledProcessError:
        raise ValueError(f"commit unavailable: {sha}") from None
    if resolved.decode("ascii").strip() != sha:
        raise ValueError(f"not a full commit SHA: {sha}")


def evidence(git, base, head, contexts):
    # Git resolves this to the common directory for linked worktrees.
    attributes = git("rev-parse", "--path-format=absolute", "--git-path", "info/attributes")
    path = Path(os.fsdecode(attributes.rstrip(b"\n")))
    try:
        path.lstat()
    except FileNotFoundError:
        pass
    else:
        raise ValueError(f"local Git attributes are not supported: {path}")
    # These built-in behavior overrides can change evidence even with external
    # diff and text conversion disabled. Inspect keys only, following includes.
    keys = git("config", "--includes", "--null", "--name-only", "--list")
    if any(
        re.fullmatch(rb"diff\..*\.(algorithm|binary|funcname|xfuncname)", key, re.DOTALL)
        for key in keys.split(b"\0")
    ):
        raise ValueError("Git diff driver overrides are not supported")
    commit(git, base)
    commit(git, head)
    diff = (
        f"--attr-source={head}", "diff", "--no-ext-diff", "--no-textconv",
        "--no-renames", "--no-color", "--no-relative", "--ignore-submodules=none",
        "--submodule=short", "--src-prefix=a/", "--dst-prefix=b/",
        "--diff-algorithm=myers", "--no-indent-heuristic", "-O/dev/null",
    )
    patch = git(*diff, "--patch", "--unified=3", "--inter-hunk-context=0", base, head, "--")
    stats = git(*diff, "--numstat", "-z", base, head, "--")
    context = []
    for source in sorted(set(contexts)):
        revision, separator, path = source.partition(":")
        if revision not in (base, head) or not separator or not path:
            raise ValueError("each context must be BASE_SHA:path or HEAD_SHA:path")
        if any(part in ("", ".", "..") for part in path.split("/")):
            raise ValueError("context paths must be repository-root relative")
        try:
            content = git("cat-file", "blob", source)
        except subprocess.CalledProcessError:
            raise ValueError(f"context blob unavailable: {source}") from None
        context.append({"revision": revision, "path": path, "text": content.decode("utf-8")})
    return {
        "base": base,
        "head": head,
        "diff": patch.decode("utf-8"),
        "binary_paths": [
            entry[4:].decode("utf-8") for entry in stats.split(b"\0")
            if entry.startswith(b"-\t-\t")
        ],
        "context": context,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", required=True, type=Path, help="absolute repository root")
    parser.add_argument("base")
    parser.add_argument("head")
    parser.add_argument("--context", metavar="SHA:PATH", action="append", default=[])
    parser.add_argument("--verify", metavar="BUNDLE", type=Path)
    args = parser.parse_args()
    try:
        fixed = evidence(repository_git(args.repo), args.base, args.head, args.context)
        bundle = (json.dumps(fixed, indent=2) + "\n").encode()
        if args.verify is None:
            sys.stdout.buffer.write(bundle)
        elif args.verify.read_bytes() != bundle:
            raise ValueError("bundle does not match the requested fixed evidence")
        else:
            print("Fixed evidence matches.")
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        print(f"INCOMPLETE: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
