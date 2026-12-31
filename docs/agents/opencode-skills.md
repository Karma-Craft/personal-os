# OpenCode skills

Start OpenCode at the repository root. The project-local skills need no
installer, global skills, or model-routing changes. Use the workflow for a
single scoped task; it does not run automatically end to end.

| Stage | Local skill | Handoff |
| --- | --- | --- |
| Clarify | `grill-with-docs` | Owner confirms the design; record resolved terms and ADRs as needed. |
| Specify | `to-spec`, `linear-issue` | Owner approves the draft before publication. |
| Scope | `to-tickets`, `linear-issue` | Owner approves slices and dependencies before publication. |
| Implement and check | `implement`, `tdd`, `diagnosing-bugs`, `codebase-design` | Isolated branch, exact commit, and applicable Check results. |
| Review | `code-review`, `pr` | Independent Standards and Spec results for the exact commit and a PR draft with evidence; the owner decides approval and merge. |
| Retrospect | `retro` | Evidence-backed suggestions for the next run. |

## Provenance and dependencies

The skills in the table below are reviewed copies from
[Matt Pocock's catalog][catalog] at
[`255351f0a1d3a3a1b6fcf87200c1110f5e8c5777`][pin], after the
[`v1.3.2` release][release]. The [MIT notice](../../.opencode/skills/LICENSE) is
retained verbatim. The catalog and [history][history] favor small composable
skills: this revision uses `to-spec`, the `GLOSSARY.md` convention, and
explicit skill calls. Issue bodies come from the local issue template, not
upstream's spec and ticket templates. Keep the single-ticket workflow rather
than importing `implement-spec`, setup, routers, hooks, or installer metadata.

Upstream is reviewed through
[`558baad362af1352fb24c7998d758ba15ed8d581`][adopted]. These changes from that
range were adopted on top of the copies:

- `tdd`: the mock-drift anti-pattern.
- `implement`: fetch a ticket's spec along with the ticket, and load `tdd`
  before any behaviour change.
- `code-review`: no word cap on the reviewers' reports.
- `grilling`: drop the rule to keep asking while a lookup runs; the session
  ends only when every fact is looked up.
- `domain-modeling`: qualify a generic noun that would mean two things.

The other five changes to these skills in that range were reviewed and not
adopted. Two were declined: `code-review` of uncommitted work, which conflicts
with the fixed-revision [review contract](bounded-review.md), and deleting a
superseded ADR, because the [domain guide](domain.md) marks it superseded
instead. Three touch lines the local copies had already replaced, so they do
not apply: `implement` reviewing every commit of the session and committing
fixes on top (the local hand-off already sets that order), a bounded-context
link in `domain-modeling`, and `retro` wording about a `writing-for-agents`
style guide the local copy does not load.

| Local directory | Upstream directory (same name) | Local delta or dependency |
| --- | --- | --- |
| `grill-with-docs` | `skills/engineering` | Read the domain guide; loads `grilling` and `domain-modeling`. |
| `grilling` | `skills/productivity` | Unchanged from upstream; fact lookups use the runtime's sub-agents. |
| `domain-modeling` | `skills/engineering` | Single context; includes `GLOSSARY-FORMAT.md` and `ADR-FORMAT.md`. |
| `to-spec` | `skills/engineering` | Issue tracker, domain, and label guides; approval before publication through `linear-issue`; writes the spec in the issue template. |
| `to-tickets` | `skills/engineering` | Linear workflow; repo guide owns project selection, parent, blockers, and labels; drafts from the issue template and publishes through `linear-issue`. |
| `implement` | `skills/engineering` | Loads `tdd`; repo Check and version-control guides; independent `code-review` handoff. |
| `tdd` | `skills/engineering` | Includes `tests.md` and `mocking.md`; uses local Check boundary and loads `codebase-design` for unsettled interfaces. |
| `codebase-design` | `skills/engineering` | Includes `DEEPENING.md` and `DESIGN-IT-TWICE.md`; respects local project ownership and moon orchestration. |
| `diagnosing-bugs` | `skills/engineering` | Disposable fixture loop; manual fallback replaces the upstream shell template. |
| `code-review` | `skills/engineering` | Linear spec lookup, independent reviewers, read-only by default; runs the change report first and answers its findings. |
| `pr` | `skills/engineering` | Adapts upstream guidance to the existing PR template; includes `CREDITS.md`. |
| `retro` | `skills/engineering` | Evidence and owner approval; no `writing-for-agents` runtime dependency. |

`linear-issue` is local, with no upstream to compare against. It holds the
issue template (`ISSUE-TEMPLATE.md`) and creates or rewrites every Linear
issue, with metadata verified against live Linear data. The template sits
beside the skill, not in `docs/agents/`, because `opencode.json` loads every
`docs/agents/*.md` into every session.

Discovery needs OpenCode only; publishing approved work needs the normal
Linear access. Implementation uses the target project's own tools; review
needs independent reviewer contexts via existing runtime routing.

[catalog]: https://github.com/mattpocock/skills/tree/255351f0a1d3a3a1b6fcf87200c1110f5e8c5777/skills
[pin]: https://github.com/mattpocock/skills/commit/255351f0a1d3a3a1b6fcf87200c1110f5e8c5777
[adopted]: https://github.com/mattpocock/skills/commit/558baad362af1352fb24c7998d758ba15ed8d581
[release]: https://github.com/mattpocock/skills/tree/v1.3.2
[history]: https://github.com/mattpocock/skills/blob/255351f0a1d3a3a1b6fcf87200c1110f5e8c5777/CHANGELOG.md

## Refresh the upstream source for review

From the repo root, run `devenv update matt-skills` to advance only the
upstream source pin. Review `git diff -- devenv.lock`: only the `matt-skills`
node should change. To inspect the locked source without refreshing it:

```sh
source_dir="$(devenv --profile matt-skills shell -- printenv MATT_SKILLS_SOURCE)"
diff -ru .opencode/skills/tdd "$source_dir/skills/engineering/tdd"
diff -u .opencode/skills/LICENSE "$source_dir/LICENSE"
```

Repeat the directory comparison for each selection in the table, including
supporting files. The provenance section above records the revision upstream
is fully reviewed through, so the next review covers only upstream changes
after it. Comparing against that revision keeps earlier decisions from being
repeated and local adaptations from being mistaken for new upstream work.
The source pin is a review candidate, not the provenance of the vendored
copies: refreshing it does not install or change any OpenCode skills. If
adopting selected changes, preserve local workflow boundaries, record the
actual vendored provenance and the new reviewed-through revision, and rerun
the Check below. Do not run a global installer.

## Clean-clone Check

Run from the source checkout with Bash, Git, OpenCode v2.3.0 or later (last
run with v2.6.7), `curl`, and `jq`. The OpenCode CLI has no `debug skill`
subcommand; use the [Skill API][api] via the CLI's private loopback server.
The isolated HOME and XDG directories exclude globally installed skills and
credentials. This lists definitions; it does not invoke a model or publish
anything.

```bash
(
  set -eu
  repo="$(pwd -P)"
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
  env -i PATH="$PATH" HOME="$tmp/home" XDG_CONFIG_HOME="$tmp/config" \
    XDG_DATA_HOME="$tmp/data" XDG_STATE_HOME="$tmp/state" XDG_CACHE_HOME="$tmp/cache" \
    OPENCODE_DISABLE_AUTOUPDATE=true OPENCODE_DISABLE_MODELS_FETCH=true \
    OPENCODE_SERVER_PASSWORD="$password" \
    opencode serve --hostname 127.0.0.1 --port 0 > "$tmp/server.log" 2>&1 &
  pid=$!
  expected='["code-review","codebase-design","diagnosing-bugs","domain-modeling","grill-with-docs","grilling","implement","linear-issue","pr","retro","tdd","to-spec","to-tickets"]'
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
  test "$attempt" -le 50
  git diff-tree --check HEAD^ HEAD
)
```

The Check prints each expected name once, with definitions resolved to the
fresh clone (built-ins may also be present). When changing a skill, follow
its relative Markdown links in that clone and confirm each supporting file
and repo guide exists. Compare the local license against `git show
<pinned-revision>:LICENSE` in an upstream checkout before accepting vendor
updates.

[api]: https://opencode.ai/docs/openapi.json
