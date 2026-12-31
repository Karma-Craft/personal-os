#!/usr/bin/env bash
# Runs the Pulumi CLI for one infra project with that project's passphrase from
# 1Password. The passphrase exists only in this one process's environment.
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

# The vault holding every project's passphrase. It is separate from the vault of
# the stack-managed access key item (the `itemVault` stack config).
passphrase_vault='Cloud Services'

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

# Each project names its own passphrase item in the top-level `passphraseItem` of
# its Pulumi.yaml. Pulumi ignores top-level keys it doesn't know, while a key
# under `config:` would reach every stack's config. There is no default: a
# project must never use another project's passphrase by accident.
passphrase_item="$(sed -n -e 's/[[:space:]]#.*$//' -e 's/[[:space:]]*$//' \
  -e 's/^passphraseItem:[[:space:]]*//p' "$project_dir/Pulumi.yaml")"
[[ -n "$passphrase_item" ]] ||
  die 78 "top-level passphraseItem is missing from $project_dir/Pulumi.yaml. Set it to" \
    "the title of the '$passphrase_vault' 1Password item that holds this project's passphrase."
# Anything else, such as a slash, could point at a different item or field.
[[ "$passphrase_item" =~ ^[A-Za-z0-9._-]+$ ]] ||
  die 78 "passphraseItem must be one unquoted item title of letters, digits, '.', '_'" \
    "or '-' in $project_dir/Pulumi.yaml."
passphrase_ref="op://$passphrase_vault/$passphrase_item/password"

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
        "  PULUMI_CONFIG_PASSPHRASE='$passphrase_ref' op run -- pulumi $cmd${sub:+ $sub} --stack <stack> $arg"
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

if [[ "${PULUMI_CONFIG_PASSPHRASE:-}" == op://* ]]; then
  die 64 "PULUMI_CONFIG_PASSPHRASE is set to an op:// reference in your shell." \
    "Unset it (unset PULUMI_CONFIG_PASSPHRASE); this script resolves the passphrase itself."
fi

command -v op >/dev/null 2>&1 || die 69 "the 1Password CLI (op) is not on PATH."

# Sign op in to the same account as the 1Password provider, which reads
# `onepassword:account` from Pulumi.yaml, the one place the account is set.
account="$(sed -n 's/^[[:space:]]*onepassword:account:[[:space:]]*\([^[:space:]#]*\).*/\1/p' \
  "$project_dir/Pulumi.yaml")"
[[ -n "$account" ]] || die 78 "onepassword:account is missing from $project_dir/Pulumi.yaml."
export OP_ACCOUNT="$account"

# A cheap call that also proves access to the passphrase's vault. It works with
# the desktop-app integration, which may prompt to unlock.
if ! op_err="$(op vault get "$passphrase_vault" --format json 2>&1 >/dev/null)"; then
  printf 'error: %s\n' \
    "sign in to 1Password account $OP_ACCOUNT: unlock the desktop app (with CLI" \
    "integration on) or run 'op signin', then try again. The '$passphrase_vault'" \
    "vault must be readable. op said:" >&2
  printf '  %s\n' "$op_err" >&2
  exit 77
fi

# Pulumi runs index.ts, so the root Bun workspace's node_modules must match
# bun.lock. Bun's output goes to stderr to keep stdout clean for commands such
# as `stack output --json`. Under Moon (which sets MOON_PROJECT_ID for every
# task), the Bun toolchain has already installed the workspace once, so skip
# the install: parallel tasks would otherwise race on node_modules.
if [[ -z "${MOON_PROJECT_ID:-}" ]]; then
  bun install --cwd "$repo_root" --frozen-lockfile >&2
fi

# op run masks only the values it resolved, here the passphrase, which Pulumi
# never prints. Masking also pipes Pulumi's output, so Pulumi sees no terminal
# and refuses to prompt. Commands that confirm or open an editor run unmasked.
masking=()
case "$cmd" in
  up | destroy | refresh | import | cancel | state) masking=(--no-masking) ;;
esac

# With these set, the 1Password provider logs passwords, and Pulumi writes secrets to a file.
unset TF_LOG PULUMI_DEBUG_GRPC

# -C runs Pulumi in the project directory without changing this shell's, so
# Pulumi resolves relative path arguments from the project directory.
export PULUMI_CONFIG_PASSPHRASE="$passphrase_ref"
exec op run ${masking[@]+"${masking[@]}"} -- pulumi -C "$project_dir" "${args[@]}"
