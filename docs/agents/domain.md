# Domain docs

Before exploring, read the root `GLOSSARY.md` and any decisions in `docs/adr/`
that apply to the work. If a file or directory is absent, proceed without it.

Use glossary terms in tickets, proposals, and tests. If a needed term is
missing, flag it for domain modeling. If a proposal conflicts with an ADR,
cite the decision and explain why it is worth revisiting.

## Keep decisions and terms current

When a change records an owner decision in a design doc, record it in the
same pull request:

- Add an ADR to `docs/adr/` if the decision is hard to reverse, surprising
  without context and the result of a real trade-off. Otherwise the design's
  own decisions table is enough. Number ADRs sequentially; when a decision
  replaces an earlier one, mark the old ADR `superseded by ADR-NNNN`.
- Add or correct `GLOSSARY.md` terms that the change introduces or redefines.
- When code or a design invalidates a statement in another doc, update that
  doc in the same pull request.

Use the PR template's **Documentation impact** line to list these changes or
explain why none were needed.
