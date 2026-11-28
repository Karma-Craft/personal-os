# Issue tracker

Use the Multica CLI for issues. The default project for this repo is Personal OS
(`c57a06b5`). GitHub is for code; Multica is the source of truth for tickets.

Scope issue searches to Personal OS. Before creating a ticket, check for an
existing one. If it exists, update it by ID; otherwise, create it in Personal OS.
This default applies only to this repo, not to the whole Multica workspace.

## Child tickets

Use the verified workspace and project explicitly:

```sh
workspace=8f182397-3bec-4534-876c-a81809946e6c
project=c57a06b5-4555-4d6d-a255-03226132b48d
multica --workspace-id "$workspace" issue list --project "$project" --limit 100 --output json
```

Check this project-scoped inventory for duplicates, including closed issues.
If `has_more` is true, repeat with `--offset` advanced by the number returned.
`issue search` has no project filter; filter its results by `project_id` before
using them.

When splitting an existing issue, publish approved slices in dependency order.
Set `parent_id` to the source issue's UUID and `parent_title` to its title.
Include both in every child body as well as setting the native parent:

```sh
multica --workspace-id "$workspace" issue create \
  --project "$project" --parent "$parent_id" --title "$child_title" \
  --description-stdin <<EOF
## Parent
$parent_title ($parent_id)

## What to build
$outcome

## Acceptance criteria
- [ ] $acceptance_criterion

## Blocked by
$blockers
EOF
```

Set `blockers` to the titles and real IDs of prerequisite tickets, or
`None (can start immediately)`. CLI 0.7.1 exposes no native blocking relationship
command or flag; use this textual fallback. If a later CLI supports native
blocking links, prefer those and omit the body section. A parent link alone
does not express a blocking dependency. Leave the parent unchanged.

## Labels

Label names use lowercase words separated by dashes; this convention does not
apply to custom field option names.
Use the exact names and meanings in [triage-labels.md](triage-labels.md).
For `/to-tickets`, apply `ready-for-agent` to each approved slice unless instructed
otherwise. Resolve its label UUID in the same workspace, then attach it to the
new child's returned issue ID (creation has no label flag):

```sh
multica --workspace-id "$workspace" label list --resource-type issue --output json
multica --workspace-id "$workspace" issue label add "$child_id" "$label_id"
```
