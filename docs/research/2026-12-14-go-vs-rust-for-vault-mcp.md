# Go or Rust for the vault MCP server

Date of research: 2026-12-14 (some local probes ran 2026-12-15). Question from the
brief: should the vault MCP server switch from Rust to Go now, while switching is cheap?

## Recommendation

Keep Rust. Do not switch now. The one area where the two languages really differ is
Linux containment, and there Rust's `cap-std` enforces the no-escape rule in the kernel
(`openat2` with `RESOLVE_BENEATH`, Linux 5.6 and newer). Go's `os.Root` reaches the same
escape verdicts in my probe, but it walks paths in user space. Every other criterion is
close, and the switch would cost roughly 8 to 12 hours plus a superseded ADR, for no
measured gain.

## Comparison

| Criterion | Go | Rust | Edge |
|---|---|---|---|
| Official MCP SDK | `modelcontextprotocol/go-sdk` v1.9.1 (2026-12-07), spec 2026-07-28 | `modelcontextprotocol/rust-sdk` `rmcp` 3.14.0 (2026-12-14), spec 2026-07-28 | Tie |
| Community SDK | `mark3labs/mcp-go` v1.9.0 (2026-12-11), spec 2025-11-25 | none needed | n/a |
| stdio server | Yes (`mcp.StdioTransport`) | Yes (`transport::stdio`, feature `transport-io`) | Tie |
| `readOnlyHint` | Yes (`mcp.ToolAnnotations`). Verified | Yes (`annotations(read_only_hint = true)`). Verified | Tie |
| Structured output | Yes (typed `Out` in `mcp.AddTool`). Verified | Yes (`Json<T>` return). Verified | Tie |
| Interop | Go client drove Go server and Rust server over stdio. Verified | Same | Tie |
| Directory containment | `os.Root` (Go 1.24+). User-space walk with `O_NOFOLLOW` on Linux. Probe: escapes rejected; hard link and dotfile accepted | `cap-std` 4.0.3. `openat2` on Linux 5.6+. Probe: same verdicts | Rust on Linux (kernel-enforced); tie on macOS |
| Hard links and dotfiles | Not rejected by `os.Root`. App must check | Not rejected by `cap-std`. App must check | Tie (app code in both) |
| Peer credentials (Linux) | `unix.GetsockoptUcred` (`x/sys`). Verified | `rustix::net::sockopt::socket_peercred`. Verified. Std's `peer_cred` is nightly-only | Tie on Linux (both need one extra module: `x/sys` or `rustix`) |
| Peer credentials (macOS) | `unix.GetsockoptXucred` in `syscall_darwin.go` (source checked; pid retrieval not checked). Not run | No stable std API; `tokio` `UnixStream::peer_cred` is stable; FFI otherwise. Not run | Go, slightly |
| Simple case folding | `unicode.SimpleFold`, `strings.EqualFold`: simple folding | Std `to_lowercase` is full mapping, not simple folding; needs `unicase` (full folding) or a table | Go |
| Bounded UTF-8 window | `utf8.Valid`, `utf8.RuneStart` | `str::floor_char_boundary` (stable on 1.95, verified) | Tie |
| Build cost (this machine) | Not timed | Fresh release build of rmcp + tokio server: 26 s | Unknown |
| Binary size (default release) | 12.1 MB | 4.3 MB | Rust (not a real constraint) |
| Cross-compile to macOS | `GOOS=darwin` with `CGO_ENABLED=0`: verified | Not run (no target installed) | Go (unverified for Rust) |
| Existing repo fit | None. Would replace 41-line validator, 8 tests, Moon tasks, CI job | Already in place: Moon tasks, CI matrix (Ubuntu and macOS), devenv | Rust |
| Switching cost | 8 to 12 hours (estimate, see Q7) | 0 | Rust |

## Q1. MCP SDK maturity

Dates: checked 2026-12-14 through crates.io, the Go module proxy and the GitHub API.

- **`rmcp` (Rust, official).** Latest 3.14.0, published 2026-12-14. Major 3.0.0 published
  2026-07-28 with a migration guide. 78 published versions since 2025-03-16, so churn is high.
  Declares spec 2026-07-28 and backward compatibility with 2025-11-25 and earlier. MSRV 1.88
  in the crate metadata. Repo: 4,230 stars, 87 open issues (GitHub count includes PRs),
  pushed 2026-12-14, license marked `NOASSERTION` by GitHub.
- **`go-sdk` (Go, official).** Latest v1.9.1, published 2026-12-07. First v1.0.0 on
  2025-09-30. Declares spec 2026-07-28 from v1.7.0 on, and 2025-11-25 partially. `go.mod`
  requires Go 1.26.0. Repo: 5,474 stars, 81 open issues, pushed 2026-12-14.
- **`mcp-go` (Go, community, `mark3labs`).** Latest v1.9.0, published 2026-12-11. v1.0.0
  on 2026-09-02. README declares spec 2025-11-25. `go.mod` requires Go 1.25.5. Repo: 9,291
  stars, 82 open issues. Not the official SDK, so I would not pick it here.

Sources: `https://crates.io/api/v1/crates/rmcp` and `.../rmcp/3.14.0`;
`https://proxy.golang.org/github.com/modelcontextprotocol/go-sdk/@latest` and `@v/v1.9.1.info`;
`https://proxy.golang.org/github.com/mark3labs/mcp-go/@latest`;
`https://github.com/modelcontextprotocol/rust-sdk` (README);
`https://github.com/modelcontextprotocol/go-sdk` (README, version table in `README.md`);
`https://github.com/mark3labs/mcp-go` (README); GitHub repo API for stars, issues and push dates.

Read-only annotations and structured output, checked in source:
- Rust: `crates/rmcp/src/model/tool.rs` (`ToolAnnotations.read_only_hint`, `with_output_schema`);
  `crates/rmcp-macros/src/lib.rs` (doc example with `annotations(read_only_hint = true)`);
  `examples/servers/src/common/counter.rs`.
- Go: `mcp/protocol.go` (`type ToolAnnotations`, `ReadOnlyHint`, `OutputSchema`); `mcp/tool.go`
  (`ToolHandlerFor`, `Out` populates `StructuredContent`).
- Go `mcp-go`: `mcp/tools.go` (`ReadOnlyHint`, `StructuredContent`).

Probe (scratchpad only): a read-only `read_probe` tool in each SDK, plus a Go client that
connects to both servers over stdio. Both servers returned `readOnlyHint=true`,
`outputSchema=true`, and the same structured result. This verifies the basic protocol
path only. It does not test the MCP Inspector or OpenCode.

**Verdict.** Both official SDKs are current and cover what the server needs. Pin the exact
version in `Cargo.lock` or `go.sum` either way, because churn is high on both sides.

## Q2. Containment

Sources:
- Go `os.Root`: Go 1.24 release notes, `https://go.dev/doc/go1.24` ("Directory-limited
  filesystem access"). Source checked at `https://github.com/golang/go` master:
  `src/os/root.go` (documented limits), `src/os/root_openat.go` (`doInRoot`),
  `src/os/root_unix.go` (`openRootInRoot` with `unix.Openat` and `O_NOFOLLOW`, `checkSymlink`).
  No `openat2` source file exists in `src/internal/syscall/unix` on master (checked by listing
  the directory).
- `os.Root` documented limits (verbatim in `root.go`): on Unix, `Chmod`, `Chown` and `Chtimes`
  race when a regular file becomes a symlink mid-operation. Bind mounts, `/proc` and device
  files are not blocked.
- Rust `cap-std`: README at `https://github.com/bytecodealliance/cap-std` ("On Linux 5.6 and
  newer, `cap-std` uses `openat2` to implement `Dir::open`... Otherwise, `cap-std` opens each
  component of a path individually"). Latest 4.0.3. `rustix` 1.1.6 docs for `openat2` and
  `ResolveFlags::BENEATH`.

Probe. Fixture under scratchpad: `vault/notes/a.md`, `vault/.hidden/secret.md`, an in-root
symlink, an absolute symlink out, a relative `..` symlink out, a directory symlink out, a
hard link to a file outside the root, and a FIFO. The same paths went through `os.Root` (Go
1.27.5) and `cap-std` 4.0.3 (Rust 1.95).

| Path | Go `os.Root` | Rust `cap-std` |
|---|---|---|
| `notes/a.md` | opened | opened |
| `link_inside.md` (in-root symlink) | opened | opened |
| `link_abs.md` (absolute symlink out) | rejected: "path escapes from parent" | rejected: "a path led outside of the filesystem" |
| `link_rel_escape.md` (`../`) | rejected | rejected |
| `dir_escape/secret.txt` (dir symlink out) | rejected | rejected |
| `notes/../../outside/secret.txt` | rejected | rejected |
| `hardlink_out.md` (hard link out, nlink=2) | **opened** | **opened** |
| `.hidden/secret.md` | opened | opened |
| `fifo.md` | not opened (lstat only) | not run |

What this shows:
- Both reject every escape I tried through symlinks and `..`.
- Both accept a hard link to an outside file. The server must check `nlink == 1` after
  open (MIT-99 already asks for this).
- Both accept dot names. The server must hide them (ADR-0003 rule).
- Both need app code for special files. Check file type before open.

Where they differ. Rust's `cap-std` on Linux 5.6+ asks the kernel to refuse any escape
in the same `openat2` call. Go walks component by component with `O_NOFOLLOW` and checks
each step. Both designs are sound against the symlink escapes I tested. I did not run an
`strace` to confirm `cap-std` makes the `openat2` call on this kernel (Linux 7.3.7); that
is from the README. I did not test races (ancestor swap, rename during walk) for either.
Those are still open, and MIT-86 is the review that must settle them.

**Verdict.** Rust gives the stronger Linux guarantee, with less app code for the escape
case. On macOS, both use the component walk, so the two are equal there. The production
host is NixOS (Linux), so the Linux result matters most.

## Q3. Bounded UTF-8 reads, literal search, pagination

- **Bounded windows.** Rust: `str::floor_char_boundary` is available on stable 1.95 (verified
  by compile and run). Go: `utf8.RuneStart` and `utf8.Valid` in the standard library. Both
  are idiomatic.
- **Literal search.** Rust: `str::find` / `match_indices` are literal. Go: `bytes.Index` and
  `strings.Index` are literal. Both avoid regex without effort.
- **Case folding (MIT-100 requires Unicode simple case folding).** Go has it in the standard
  library: `unicode.SimpleFold` and `strings.EqualFold` use simple folding (verified from
  `pkg.go.dev`). Rust std's `char::to_lowercase` is full mapping (the docs example
  `'İ'.to_lowercase()` yields two characters). Simple folding needs the `unicase` crate
  (which documents full folding) or a small table. This is the clearest standard-library gap
  in favor of Go.
- **Pagination with opaque cursors.** Both are straightforward. The cursor must bind path,
  offset and a file fingerprint; that is app code in either language.

**Verdict.** Go is slightly easier here, mainly because of case folding. Rust needs a
crate or a table, and the table is a correctness risk to test.

## Q4. IPC to the writer as another Unix user

Writer design is still open (see the design doc, "Local interface"). Peer credentials are
the usual way to authenticate a local caller over a Unix socket.

- **Go, Linux (verified).** `unix.GetsockoptUcred(fd, unix.SOL_SOCKET, unix.SO_PEERCRED)`
  from `golang.org/x/sys/unix` (`syscall_linux.go`). Probe on a socketpair returned the real
  pid, uid and gid.
- **Go, macOS (not run).** `unix.GetsockoptXucred(fd, SOL_LOCAL, LOCAL_PEERCRED)` in
  `syscall_darwin.go` (source checked). Gives uid and groups. I did not check how to get the pid on macOS.
- **Rust, Linux (verified).** `rustix::net::sockopt::socket_peercred` (rustix 1.1.6,
  `linux_kernel` feature). Probe returned the same pid, uid and gid. `tokio::net::UnixStream::peer_cred`
  is stable and works if the server is async.
- **Rust std, stable (verified).** `std::os::unix::net::UnixStream::peer_cred` is nightly-only.
  Stable 1.95 fails with E0658 (`peer_credentials_unix_socket`).
- **Rust, macOS (not run).** No stable std or rustix path I checked; I would use `libc`
  FFI (`getpeereid`) with `unsafe`. This is untested.

**Verdict.** Both work on Linux. Go is a little simpler on macOS. Rust needs `rustix` or
`tokio`, and macOS needs an FFI path that I did not run.

## Q5. Developer and agent experience

- **Build speed.** Rust: fresh release build of the probe (rmcp 3.14 with macros, tokio,
  schemars): 26 s on this machine. Go: builds were fast, not timed. I did not compare
  equal workloads.
- **Lint and format.** Rust: `cargo fmt` and `clippy` are in the repo's devenv. They were
  not on this shell's PATH, so I could not run them here. Go: `go vet` ran clean on the
  probe; `gofmt` and `golangci-lint` are not checked here.
- **Test tooling.** Both have built-in test runners. The existing Rust slice passes 8 of 8
  tests in a copy outside the repo (`cargo test --frozen`, 0.4 s).
- **Error handling.** Rust forces `Result` handling at compile time, which helps containment
  code. Go's `error` values are explicit and simpler for a TypeScript engineer. Trade-off,
  not a clear winner.
- **Learning curve for a TypeScript engineer.** Go is usually the easier first backend
  language. Rust's borrow checker costs more iterations at first.
- **AI coding agents.** I did not measure agent reliability. Judgment only: agents write
  both well, and Go's smaller surface may mean fewer wrong turns. The compiler strictness of
  Rust may catch what an agent misses in containment code. No trial was run.

**Verdict.** Go is easier to learn and possibly quicker to iterate. Rust catches more at
compile time, which matters here. The difference is not decisive without an agent trial.

## Q6. Packaging and ops

- **Nix packaging.** Go: `pkgs.buildGoModule` with a `vendorHash`. Rust: `pkgs.rustPlatform`
  (`buildRustPackage` with `cargoLock`) or crane. Both are standard in nixpkgs (manual
  checked at `https://nixos.org/manual/nixpkgs/stable/`). I did not run either Nix build.
- **devenv.** Repo `devenv.nix` lists `rustc`, `cargo`, `rustfmt`, and `clippy` from
  nixpkgs. Go is `languages.go.enable` (devenv docs). Both available.
- **Moon.** Moon documents Go as a toolchain (`https://moonrepo.dev/docs/config/toolchain`).
  Rust is documented in the Rust handbook. Moon tasks in this repo just run shell commands,
  so either language works without Moon changes beyond the command strings.
- **CI on macOS and Ubuntu.** Current job already runs both (`ci.yml`, `vault-access` matrix
  `ubuntu-24.04` and `macos-15`). Go would need the same matrix; no change in principle.
- **Binary size.** Rust release probe: 4.3 MB. Go default build: 12.1 MB. Not a constraint
  for this server.
- **Cross-compile.** Go to `darwin/arm64` and `darwin/amd64` with `CGO_ENABLED=0` built
  cleanly (verified). Rust cross-compile to macOS was not run (no target installed here). CI
  builds natively on macOS anyway.

**Verdict.** Both are workable. Rust's packaging is already in place. Go's is simpler on
paper, but nothing here forces a move.

## Q7. Switching cost now

Current state (checked in repo, read-only): `apps/vault-access/` is a 41-line lexical
validator with 8 tests and no dependencies yet. `rmcp` is not in `Cargo.toml`.

If the owner chooses Go anyway, these files change:

| File or record | Change | Estimate |
|---|---|---|
| `apps/vault-access/` (Cargo files, `src/`, `tests/`, `README.md`, `moon.yml`) | Port validator and 8 tests; new Go module; Moon commands | 3 to 5 h |
| `devenv.nix` | Replace `rustc`, `cargo`, `rustfmt`, `clippy` with Go | 15 min |
| `.github/workflows/ci.yml` | Job name "Vault Access Rust checks" and step name "Run Rust checks" | 15 min |
| `docs/adr/0006-build-the-vault-mcp-server-in-rust.md` | Mark superseded; new ADR (per `docs/agents/domain.md`) | 1 h |
| `docs/designs/obsidian-vault-mcp.md` (lines 7 to 10, 93, 134) | Replace Rust, rmcp and containment wording | 30 min |
| `docs/advisory-checks.md` (lines 86 to 122) | Rust coverage check uses `cargo llvm-cov` | 1 h |
| `docs/README.md` (line 86) | CI description | 10 min |
| Linear MIT-38, MIT-98 (and any ticket text saying Rust) | Owner edits; I did not write to Linear | 1 h |

Total: about 8 to 12 hours, plus the Nix packaging change, which I did not run. This is an
estimate from the file list, not a timed exercise.

## Q8. Risks and what would change the recommendation

Risks of staying with Rust:
- `rmcp` churn: 78 versions, a major release on 2026-07-28. Pin the version and test a real
  client on each bump.
- Simple case folding needs a crate or a table (MIT-100).
- macOS peer credentials need `libc` FFI (untested).
- Learning curve for a TypeScript engineer.

Risks of switching to Go:
- `os.Root` walks in user space. Its guarantee is weaker than `openat2` on Linux.
- `os.Root` does not reject hard links, dot names or special files. The app code is the same as in Rust.
- Go SDK is v1.x with 81 open issues (GitHub count, includes PRs).
- Rewrite cost now, while there is little code to lose, but it still resets the ADR and the
  Linear wording.

What would change the recommendation:
- `rmcp` breaks `readOnlyHint`, structured output or stdio on a pinned version, or the
  official SDK sits without a release for about 90 days.
- The NixOS host runs a kernel older than 5.6, or seccomp blocks `openat2`. `cap-std` would
  fall back to the component walk, and the Linux advantage disappears.
- `cap-std` cannot express the walk or `read_dir` checks the design needs without `unsafe`.
- A timed trial of the stage 2 slice in Go shows clearly faster progress with equal tests.
- The owner's learning goal moves to Go.

## Open questions

- Should the local writer IPC use `LOCAL_PEERPID` on macOS? Needs a test on macOS.
- MIT-100 says simple case folding. Is `unicase` (full folding) acceptable, or does the owner
  want a small simple-fold table?
- Should containment review (MIT-86) include a race test for ancestor swaps on both OSes?
- Keep or drop the "Rust" wording in MIT-38 and MIT-98. No change needed if we stay.

## Probes run (scratchpad only, not in the repo)

Scratchpad root: `/tmp/claude-1000/-home-mitra-Documents-projects-personal-os/c56dcf66-8034-443f-9057-5bbca03dca58/scratchpad/go-vs-rust/`.
It may be cleared. Contents:

- `toolchain/go`: Go 1.27.5 linux/amd64, downloaded from `https://go.dev/dl/go1.27.5.linux-amd64.tar.gz`.
  SHA-256 matched Go's JSON index (`174b28ea…ff91`).
- `fixture/` plus `probe-go/` (`go vet` clean, `go build` clean) and `probe-rs/` (`cargo build --release`
  with `CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER=clang`, since no `cc` is installed):
  containment table in Q2.
- `probe-api/`: `rustc 1.95.0` compiles `peer_cred` (E0658 on stable) and `floor_char_boundary` (runs).
- `probe-peer-go/` (`x/sys/unix` `GetsockoptUcred`) and `probe-peer-rs/` (`rustix` `socket_peercred`):
  both ran on Linux and printed their own pid, uid and gid.
- `mcp-rs/` (rmcp 3.14.0, `cargo build --release`, 26 s from scratch) and `mcp-go/`
  (go-sdk v1.9.1; `server/`, `client/`): client run result
  `go-server` and `rust-server` both reported `readOnlyHint=true`, `outputSchema=true`, and the
  same structured result. Go cross-builds: `darwin/arm64` and `darwin/amd64` with `CGO_ENABLED=0`.
- `vault-access-copy/` (copy of `apps/vault-access`, not the repo): `cargo test --frozen`
  passed 8 of 8. `cargo fmt --check` and `cargo clippy` could not run here because
  those tools are not installed in this shell (devenv provides them).

Not run, so unverified:
- macOS peer credentials for either language.
- Rust cross-compile to macOS.
- Nix builds for either language.
- `cap-std` `openat2` trace (`strace`).
- Race tests (ancestor swap, rename during walk) for either language.
- Agent reliability in either language.
- MCP Inspector and OpenCode client runs.
