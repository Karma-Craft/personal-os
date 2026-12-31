#!/usr/bin/env bash
# Check that OpenCode discovers every project skill in a clean clone of HEAD.
# Run as `moon run scripts:skills`. Needs Git, OpenCode v2.3.0 or later, curl
# and jq. The isolated HOME and XDG directories exclude global skills and
# credentials; it invokes no model and publishes nothing.
set -eu

repo="$(git rev-parse --show-toplevel)"
cd "$repo"
if [ -n "$(git status --porcelain)" ]; then
  echo "check-skills: commit first. This checks a clean clone of HEAD, so it cannot see uncommitted work." >&2
  exit 1
fi
commit="$(git rev-parse HEAD)"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/personal-os-skills.XXXXXX")"
pid=
trap '[ -z "$pid" ] || { kill "$pid" 2>/dev/null || :; wait "$pid" 2>/dev/null || :; }; rm -rf "$tmp"' EXIT
git clone --quiet --no-local "$repo" "$tmp/repo"
git -C "$tmp/repo" checkout --quiet --detach "$commit"
cd "$tmp/repo"
test "$(git rev-parse HEAD)" = "$commit"
test -z "$(git status --porcelain)"
mkdir "$tmp/home"
opencode --version
password=disposable-local-check
# Every skill directory in the clone must be discovered.
expected="$(for dir in .opencode/skills/*/; do basename "$dir"; done |
  LC_ALL=C sort | jq -Rsc 'split("\n") | map(select(. != ""))')"
env -i PATH="$PATH" HOME="$tmp/home" XDG_CONFIG_HOME="$tmp/config" \
  XDG_DATA_HOME="$tmp/data" XDG_STATE_HOME="$tmp/state" XDG_CACHE_HOME="$tmp/cache" \
  OPENCODE_DISABLE_AUTOUPDATE=true OPENCODE_DISABLE_MODELS_FETCH=true \
  OPENCODE_SERVER_PASSWORD="$password" \
  opencode serve --hostname 127.0.0.1 --port 0 > "$tmp/server.log" 2>&1 &
pid=$!
discovered() {
  jq -er --arg root "$(pwd -P)/.opencode/skills/" --argjson expected "$expected" '
    [.data[] | select(.path | startswith($root))] |
    select((map(.id) | sort) == $expected and
      all(.[]; .path == ($root + .id + "/SKILL.md"))) | .[].id
  ' "$tmp/skills.json"
}
# Definitions register asynchronously. Wait for the full set, not HTTP 200.
for ((attempt = 1; attempt <= 50; attempt++)); do
  url="$(sed -n 's/^server listening on \(http:\/\/127\.0\.0\.1:[0-9]*\)$/\1/p' "$tmp/server.log")"
  if [ -n "$url" ] &&
    curl -fsSG --max-time 2 -u "opencode:$password" \
      --data-urlencode "location[directory]=$(pwd -P)" "$url/api/skill" \
      > "$tmp/skills.json" && discovered; then
    break
  fi
  kill -0 "$pid"
  sleep 0.2
done
if [ "$attempt" -gt 50 ]; then
  echo "check-skills: not every skill was discovered." >&2
  echo "expected: $(jq -r 'join(" ")' <<<"$expected")" >&2
  echo "found: $(jq -r --arg root "$(pwd -P)/.opencode/skills/" \
    '[.data[] | select(.path | startswith($root)) | .id] | sort | join(" ")' "$tmp/skills.json")" >&2
  exit 1
fi
git diff-tree --check HEAD^ HEAD
