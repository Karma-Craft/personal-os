#!/bin/sh
set -eu

case "${1:-}" in
    cachix|devenv) tool=$1 ;;
    *) echo "Usage: $0 cachix|devenv" >&2; exit 2 ;;
esac

rev=$(jq -er '.nodes["nixpkgs-src"].locked.rev | select(test("^[0-9a-f]{40}$"))' devenv.lock)
profile="${RUNNER_TEMP:?}/personal-os-ci"
nix profile add --profile "$profile" "github:NixOS/nixpkgs/$rev#$tool"
printf '%s\n' "$profile/bin" >> "${GITHUB_PATH:?}"
