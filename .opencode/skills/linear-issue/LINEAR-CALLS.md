# Linear calls

Call shapes for Linear's tools as Code Mode exposes them (`tools.linear.<Tool>`).
If a call is rejected or a tool is missing, search for its current signature and
fix this file. IDs always come from a fetch in the current run.

## Fetch

`SuggestIssueProperties({field, scope, limit, skip, query})` lists what exists.
`scope` is `{type: "Team" | "Project" | "Issue", id: <UUID>}`; `limit` is at
most 50.

| `field` | `scope` |
| --- | --- |
| `assignee`, `labels`, `project` | `Team` |
| `milestone` | `Project`; a `Team` scope fails |

- Search: `SearchEntities({entityType: "Issue", queries: ["short words"]})`.
  `queries` takes 1 to 5 strings; there is no `query` field.
- Read: `RetrieveEntities({entities: [{type: "Issue", id: "MIT-1"}]})`, at most
  10. An identifier works for issues and projects.

## Write

`CreateIssue`:

```js
{
  title, description,
  team: {key: "MIT"},
  project: {id}, milestone: {id}, assignee: {id},
  labels: [{id}],
  parent: {id},
  relationships: [{isBlockedBy: id}], // the blocker's UUID
}
```

`UpdateIssue` takes `issue: {id}` (a UUID) plus only the fields you change. Differences
from create:

- `labels: [{type: "add", ids: [id]}]` (or `"remove"`).
- Blockers go in `issueRelations`; search for its shape.
