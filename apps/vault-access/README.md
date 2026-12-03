# Vault Access: lexical path validation slice

This independently runnable Rust library validates UTF-8, slash-separated
vault-relative paths. It rejects empty, absolute, dot, hidden and parent
components, NUL, paths longer than 1024 bytes, and paths with more than 64
components. Colon and backslash are allowed within components; only slash
separates them. A component exactly `..` is traversal; `..notes` is hidden
instead. Validating a path does not touch a vault or check existence.

This is **not** a filesystem containment boundary: symlinks, hard links and
races are not addressed. Do not use validation alone to authorize vault reads.
There is no vault read implementation in this slice. Tests exercise lexical
behavior only and have no external dependencies.

The Rust tools are supplied by the repository's locked devenv inputs. From the
repository root, after provisioning the devenv shell:

```sh
devenv shell -- moon run vault-access:format vault-access:lint vault-access:test
```

Before invoking Cargo, `vault-access:test` parses this package's `Cargo.toml`
with Nix and rejects custom harnesses (`harness = false`) on any declared lib,
bin, test, example, or bench target. It uses frozen Cargo commands (`--locked
--offline`). The `path_validation` integration target must list at least one
libtest test. Neither Cargo's default test selection (including unit and
documentation tests) nor the explicit `path_validation` selection may list
ignored tests. Other targets outside those selections are not inventoried.
Cargo runs both selections unfiltered, so `path_validation` still runs with
`test = false`. Both runs use Cargo's exit status and show native diagnostics.
This Check is not network isolation and does not guarantee what a test actually
exercises.
