---
status: accepted
---

# Build the vault MCP server in Rust

The vault MCP server is a Rust app in this monorepo, built with `rmcp`. An earlier TypeScript decision was withdrawn. Its containment blockers still apply: Rust's descriptor-relative file operations help, but they do not prove containment or writer exclusion.

Decided in the signed Remargin sources, which aren't in this repo; the date isn't recorded here.
