#!/usr/bin/env bash
# Runs the Pulumi CLI for one infra project with the stack passphrase from
# 1Password, loaded by SecretSpec (see /secretspec.toml). The passphrase exists
# only in this one process's environment.
# Not run directly: each project's scripts/pulumi stub sets PULUMI_PROJECT_DIR
# and execs this script.
#
#   scripts/pulumi preview                # targets the dev stack
#   STACK=disposable scripts/pulumi up    # or another stack
#   scripts/pulumi up --stack disposable  # or an explicit stack flag
#
# Put the Pulumi command first. To commands that operate on one stack, the
# script adds `--stack "${STACK:-dev}"` before your arguments, so your own
# stack flag wins. It refuses flags that print secrets.
set -euo pipefail

project_dir="${PULUMI_PROJECT_DIR:?run this through scripts/pulumi in an infra project}"
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
project_name="$(basename "$project_dir")"

die() {
  local code="$1"
  shift
  printf 'error: %s\n' "$@" >&2
  exit "$code"
}

args=("$@")
[[ ${#args[@]} -gt 0 && "${args[0]}" != -* ]] ||
  die 64 "put the Pulumi command first, for example: scripts/pulumi preview"

# Commands that operate on one stack, checked against `pulumi <cmd> --help`.
# `stack ls`, `stack init`, `stack select` and `stack rm` are left out: there
# the flag lists, names or deletes a stack rather than picking the one to use.
cmd="${args[0]}"
sub="${args[1]:-}"
if [[ "$sub" == -* ]]; then sub=''; fi
takes_stack=false
case "$cmd" in
  preview | up | refresh | destroy | cancel | import | config) takes_stack=true ;;
  stack)
    case "$sub" in
      '' | output | export | import | history | tag | graph) takes_stack=true ;;
    esac
    ;;
  state)
    case "$sub" in
      delete | edit | protect | rename | repair | taint | unprotect | untaint) takes_stack=true ;;
    esac
    ;;
esac

# Read an explicit stack flag, up to a `--`, for the STACK mismatch guard.
explicit_stack=''
has_stack=false
for ((i = 0; i < ${#args[@]}; i++)); do
  arg="${args[i]}"
  case "$arg" in
    --) break ;;
    --show-secrets | --show-secrets=* | --secrets | --secrets=*)
      die 64 "scripts/pulumi refuses $arg: Moon writes task output to .moon/cache," \
        "so a printed secret would stay on disk. If you must see one, run this" \
        "yourself from infra/$project_name, outside Moon:" \
        "  secretspec run -- pulumi $cmd${sub:+ $sub} --stack <stack> $arg"
      ;;
    -s | --stack)
      has_stack=true
      explicit_stack="${args[i + 1]:-}"
      ((i += 1))
      ;;
    --stack=*)
      has_stack=true
      explicit_stack="${arg#--stack=}"
      ;;
    -s=*)
      has_stack=true
      explicit_stack="${arg#-s=}"
      ;;
    -s?*)
      has_stack=true
      explicit_stack="${arg#-s}"
      ;;
  esac
done

if [[ "$has_stack" == true && -n "${STACK:-}" && "$explicit_stack" != "$STACK" ]]; then
  die 64 "STACK=$STACK disagrees with the explicit stack flag ($explicit_stack). Use one."
fi
if [[ "$takes_stack" == true ]]; then
  # Put the default right after the command and any subcommand, before the
  # user's arguments. Pulumi uses the last stack flag, so an explicit one in any
  # form, including bundled short flags such as -ysdisposable, wins.
  head=1
  case "$cmd" in
    stack | state | config) [[ -n "$sub" ]] && head=2 ;;
  esac
  args=("${args[@]:0:head}" --stack "${STACK:-dev}" "${args[@]:head}")
fi

command -v secretspec >/dev/null 2>&1 ||
  die 69 "secretspec is not on PATH; run this inside the devenv shell."

# Drop any passphrase inherited from the caller's shell so the one in 1Password
# is the only source.
unset PULUMI_CONFIG_PASSPHRASE

# Pulumi runs index.ts, so the root Bun workspace's node_modules must match
# bun.lock. Bun's output goes to stderr to keep stdout clean for commands such
# as `stack output --json`. Under Moon (which sets MOON_PROJECT_ID for every
# task), the Bun toolchain has already installed the workspace once, so skip
# the install: parallel tasks would otherwise race on node_modules.
if [[ -z "${MOON_PROJECT_ID:-}" ]]; then
  bun install --cwd "$repo_root" --frozen-lockfile >&2
fi

# SecretSpec resolves the passphrase from 1Password (desktop-app sign-in, which
# may prompt to unlock) into the child's environment only. It does not pipe
# Pulumi's terminal, so `up` and `destroy` can still prompt. -C runs Pulumi in
# the project directory without changing this shell's, so Pulumi resolves
# relative path arguments from the project directory.
exec secretspec run --file "$repo_root/secretspec.toml" -- pulumi -C "$project_dir" "${args[@]}"
