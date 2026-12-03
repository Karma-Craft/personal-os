#!/usr/bin/env python3
"""Explicitly install the repository's verification hooks."""

import os
import subprocess
import sys
from pathlib import Path


def main():
    try:
        hooks = Path(subprocess.check_output(
            ["git", "rev-parse", "--git-path", "hooks"], text=True
        ).strip())
        hooks.mkdir(parents=True, exist_ok=True)
        paths = [hooks / "pre-commit", hooks / "pre-push", hooks / "project-verification.py"]
        for path in paths:
            if path.exists() or path.is_symlink():
                raise ValueError(f"{path} already exists; preserve or integrate it manually")
        installed = []
        try:
            for path in paths:
                with path.open("x") as hook:
                    installed.append(path)
                    if path.name == "project-verification.py":
                        hook.write((Path(__file__).parent / "verify.py").read_text())
                        continue
                    hook.write(
                        "#!/bin/sh\n"
                        'cd "$(git rev-parse --show-toplevel)" || exit 1\n'
                        f'exec python3 "$(dirname "$0")/project-verification.py" {path.name} "$@"\n'
                    )
                os.chmod(path, 0o755)
        except (OSError, ValueError):
            for path in installed:
                path.unlink(missing_ok=True)
            raise
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f"Cannot install hooks: {error}", file=sys.stderr)
        return 1
    print("Installed pre-commit and pre-push hooks.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
