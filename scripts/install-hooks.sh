#!/usr/bin/env bash
# Install or refresh the Git hooks now, so a new checkout has them before its
# first Moon task. Afterwards `vcs.sync: true` regenerates them on every Moon
# task, including when a hook command in .moon/workspace.yml changes.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

moon sync vcs-hooks >/dev/null
