#!/usr/bin/env python3
"""Shared verification entry point."""

import json
import os
import subprocess
import sys
import tempfile


def snapshot_check(commit, full=False, base=None):
    # Git exposes repository-specific variables to hooks; do not let them
    # redirect checkout or checks back into the caller's repository.
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    # Global hooks and checkout filters must not run in the temporary clone.
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1",
               GIT_NO_REPLACE_OBJECTS="1")
    with tempfile.TemporaryDirectory(prefix="project-verification-") as directory:
        subprocess.run(
            ["git", "clone", "--quiet", "--shared", "--no-checkout", ".", directory],
            check=True, env=env, stdin=subprocess.DEVNULL,
        )
        subprocess.run(
            ["git", "-c", "core.hooksPath=/dev/null", "checkout", "--quiet", "--detach", commit],
            cwd=directory, check=True, env=env, stdin=subprocess.DEVNULL,
        )
        if full:
            subprocess.run(
                [sys.executable, "scripts/check_pr_changed_paths.py", base, commit],
                cwd=directory, check=True, env=env, stdin=subprocess.DEVNULL,
            )
        # Moon reads these even for explicit targets in CI. The temporary
        # checkout may not have Moon's default branch or the runner's merge ref.
        env.update(MOON_BASE=base or commit, MOON_HEAD=commit)
        moon = [os.environ.get("PERSONAL_OS_DEVENV", "devenv"), "shell", "--", "moon"]
        graph = subprocess.check_output(
            [*moon, "query", "projects", "--cache", "off"],
            cwd=directory, env=env, stdin=subprocess.DEVNULL, text=True,
        )
        projects = json.loads(graph)["projects"]
        if not projects:
            raise ValueError("Moon discovered no projects to verify")
        tasks = ("format", "lint", "test") if full else ("format",)
        # Workspace-wide :task selectors silently omit projects missing that task.
        # Explicit targets let Moon reject omissions and still own task execution.
        targets = [f"{project['id']}:{task}" for project in projects for task in tasks]
        return subprocess.run(
            [*moon, "run", *targets, "--cache", "off"],
            cwd=directory, env=env, stdin=subprocess.DEVNULL,
        ).returncode


def staged_check():
    tree = subprocess.check_output(["git", "write-tree"], text=True).strip()
    env = dict(os.environ, GIT_AUTHOR_NAME="Verification", GIT_AUTHOR_EMAIL="verify@invalid",
               GIT_COMMITTER_NAME="Verification", GIT_COMMITTER_EMAIL="verify@invalid")
    commit = subprocess.check_output(
        ["git", "commit-tree", tree], input="Staged verification\n", text=True, env=env
    ).strip()
    return snapshot_check(commit)


def resolve_push(base, sha, *, ref_required=True):
    if subprocess.check_output(["git", "rev-parse", "--is-shallow-repository"], text=True).strip() != "false":
        raise ValueError("repository history is shallow")
    if ref_required:
        subprocess.run(["git", "check-ref-format", base], check=True, stdout=subprocess.DEVNULL)
        if not base.startswith("refs/"):
            raise ValueError("base must be a full ref")
    if len(sha) not in (40, 64) or any(c not in "0123456789abcdef" for c in sha):
        raise ValueError("invalid pushed object ID")
    resolved = [
        subprocess.check_output(
            ["git", "rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}"],
            text=True,
        ).strip()
        for ref in (base, sha)
    ]
    merge_bases = subprocess.check_output(
        ["git", "merge-base", "--all", *resolved], text=True
    ).splitlines()
    if len(merge_bases) != 1:
        raise ValueError("expected one unambiguous merge base")
    return resolved


def main():
    # Inspect the actual staged/pushed objects even if local replace refs exist.
    os.environ["GIT_NO_REPLACE_OBJECTS"] = "1"
    if len(sys.argv) == 4 and sys.argv[1] == "ci":
        try:
            base, head = resolve_push(sys.argv[2], sys.argv[3], ref_required=False)
            return snapshot_check(head, full=True, base=base)
        except (OSError, ValueError, subprocess.CalledProcessError) as error:
            print(f"CI verification failed: {error}", file=sys.stderr)
            return 2
    if len(sys.argv) == 2 and sys.argv[1] == "pre-commit":
        try:
            return staged_check()
        except (OSError, ValueError, subprocess.CalledProcessError) as error:
            print(f"Staged verification failed: {error}", file=sys.stderr)
            return 2
    if len(sys.argv) >= 2 and sys.argv[1] == "pre-push":
        refs = []
        for line in sys.stdin.readlines():
            fields = line.split()
            if len(fields) != 4:
                print("Invalid pre-push input", file=sys.stderr)
                return 2
            local_ref, local_sha, remote_ref, _ = fields
            if local_ref.startswith("refs/tags/") or remote_ref.startswith("refs/tags/"):
                print(
                    "Tag pushes are not supported by verification. "
                    "For a branch-only push, omit tag refspecs and use git push --no-follow-tags.",
                    file=sys.stderr,
                )
                return 2
            if set(local_sha) == {"0"}:
                print("Deletion: no project checks to run.")
                continue
            if not local_ref.startswith("refs/heads/"):
                print("Push a named local branch to select its PR base.", file=sys.stderr)
                return 2
            branch = local_ref.removeprefix("refs/heads/")
            if subprocess.run(
                ["git", "check-ref-format", "--branch", branch],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            ).returncode:
                print("Invalid local branch", file=sys.stderr)
                return 2
            key = f"branch.{branch}.verificationBase"
            result = subprocess.run(
                ["git", "config", "--local", "--get-all", key],
                capture_output=True, text=True,
            )
            if result.returncode or not result.stdout.strip():
                print(
                    f"Set the intended PR base: git config --local {key} refs/remotes/origin/main",
                    file=sys.stderr,
                )
                return 2
            bases = result.stdout.splitlines()
            if len(bases) != 1:
                print(f"Configure exactly one {key}", file=sys.stderr)
                return 2
            try:
                base, head = resolve_push(bases[0], local_sha)
                refs.append((base, head))
            except (OSError, ValueError, subprocess.CalledProcessError) as error:
                print(f"Push verification failed: {error}", file=sys.stderr)
                return 2
        for base, head in refs:
            try:
                result = snapshot_check(head, full=True, base=base)
                if result:
                    return result
            except (OSError, ValueError, subprocess.CalledProcessError) as error:
                print(f"Push verification failed: {error}", file=sys.stderr)
                return 2
        return 0
    print("Unsupported verification mode.", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
