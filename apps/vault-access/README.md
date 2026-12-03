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

The test task runs `python3 ../../scripts/vault_cargo_test.py` from this
directory. It runs `cargo test --offline --locked` for the full suite, then
`cargo test --offline --locked --test path_validation` and requires a positive
passed count with no ignored or filtered tests in that target. The second run
fails closed if Cargo's test summary cannot be parsed. This is not network
isolation and does not guarantee that tests are meaningful.
