#!/usr/bin/env bash
# Runs .github/workflows/ci.yml locally with act; see README.md. Static act
# flags live in the root .actrc. This only does what act can't: write the
# pull_request event, give act a plain clone of HEAD (a worktree's .git file
# points outside what act copies), and start a Colima VM.
set -euo pipefail

die() { printf 'act.sh: %s\n' "$1" >&2; exit 1; }

profile=personal-os-act
repo=$(git rev-parse --show-toplevel)
state="$repo/.devenv/act"
# Its own Docker config, so a stale credential helper in ~/.docker can't
# break image pulls and Colima doesn't switch the user's Docker context.
export DOCKER_CONFIG="$state/docker"
mkdir -p "$DOCKER_CONFIG"
cd "$repo"

# The PR base is the merge base with the upstream, else origin/main or main.
for ref in '@{upstream}' origin/main main ''; do
  [[ -n $ref ]] || die "no upstream, origin/main or main to diff against; set one with git branch -u <parent>"
  git rev-parse --verify --quiet "$ref" >/dev/null && break
done
base=$(git merge-base HEAD "$ref")
head=$(git rev-parse HEAD)
printf '{"pull_request":{"base":{"sha":"%s"},"head":{"sha":"%s"}}}\n' "$base" "$head" >"$state/pull_request.json"
printf 'PR event: %s %.12s..%.12s (HEAD)\n' "$(git rev-parse --abbrev-ref "$ref")" "$base" "$head" >&2
if [[ -n $(git status --porcelain) ]]; then
  echo "Uncommitted changes are not included; act runs the committed HEAD." >&2
fi

checkout="$state/checkout"
[[ -d $checkout/.git ]] || git clone --quiet --no-local --no-checkout "$repo" "$checkout"
git -C "$checkout" fetch --quiet "$repo" "$head"
git -C "$checkout" checkout --quiet --force --detach "$head"
git -C "$checkout" clean --quiet -ffdx

# Listing jobs or reading help needs no Docker engine.
for arg in "$@"; do
  case $arg in -l | --list | -h | --help) exec act pull_request -C "$checkout" "$@" ;; esac
done

if ! colima status --profile "$profile" >/dev/null 2>&1; then
  echo "Starting Colima VM '$profile'..." >&2
  # Nix builds in the jobs need more than Colima's 2 GiB default.
  colima start --profile "$profile" --cpu 4 --memory 8 --disk 60 || die "colima start failed"
fi
DOCKER_HOST=$(colima status --profile "$profile" --json | sed -n 's/.*"docker_socket":"\([^"]*\)".*/\1/p')
[[ -n $DOCKER_HOST ]] || die "colima status --profile $profile reports no docker_socket"
export DOCKER_HOST

status=0
# A project .actrc may not set the daemon socket. No job uses Docker, and
# Colima's socket can't be mounted into a job, so mount none.
act pull_request -e "$state/pull_request.json" -C "$checkout" \
  --container-daemon-socket=- "$@" || status=$?
echo "Colima VM '$profile' keeps running. Stop it: colima stop --profile $profile" >&2
exit "$status"
