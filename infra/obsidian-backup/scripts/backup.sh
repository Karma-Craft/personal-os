#!/usr/bin/env bash
# Backs up the Obsidian vault to a restic repository on S3, drops snapshots
# older than 7 days, and checks the repository on Sundays.
#
#   scripts/backup.sh
#   scripts/backup.sh --restic <restic args...>   # e.g. init, snapshots
#
# The second form runs restic with the same validated, literally parsed env
# file and nothing else (no backup, no vault check).
#
# Credentials come from a 0600 env file, never from the command line, and no
# value is printed. The file holds KEY=VALUE lines (no quoting, no `export`):
#
#   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_DEFAULT_REGION
#   RESTIC_REPOSITORY   e.g. s3:https://s3.us-east-2.amazonaws.com/<bucket>
#   RESTIC_PASSWORD
#   OBSIDIAN_VAULT      optional; default below
#
# A variable already set in the environment wins over the file. Other keys in
# the file are ignored. Written for bash 3.2 (macOS): no mapfile, no
# associative arrays, no ${var,,}.
set -euo pipefail

default_vault="/home/mitra/Documents/obsidian/Personal"
env_file="${OBSIDIAN_BACKUP_ENV_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/obsidian-backup/env}"

die() {
  printf 'obsidian-backup: %s\n' "$*" >&2
  exit 1
}

restic_mode=0
if [[ $# -gt 0 ]]; then
  [[ "$1" == --restic && $# -ge 2 ]] || die "usage: backup.sh [--restic <restic args...>]"
  restic_mode=1
  shift
fi

command -v restic >/dev/null 2>&1 || die "restic is not on PATH."

[[ -f "$env_file" ]] || die "env file $env_file is missing."

# Mode as an octal string; GNU stat first, then BSD/macOS stat.
mode="$(stat -c '%a' "$env_file" 2>/dev/null || stat -f '%Lp' "$env_file" 2>/dev/null || true)"
case "$mode" in
  600 | 400) ;;
  *) die "env file $env_file has mode '${mode:-unknown}'; run: chmod 600 '$env_file'" ;;
esac

# Parse instead of sourcing, so the file cannot run code.
while IFS= read -r line || [[ -n "$line" ]]; do
  case "$line" in
    '' | '#'*) continue ;;
  esac
  key="${line%%=*}"
  value="${line#*=}"
  case "$key" in
    AWS_ACCESS_KEY_ID | AWS_SECRET_ACCESS_KEY | AWS_DEFAULT_REGION | RESTIC_REPOSITORY | RESTIC_PASSWORD | OBSIDIAN_VAULT)
      if [[ -z "${!key:-}" ]]; then
        export "$key=$value"
      fi
      ;;
  esac
done <"$env_file"

[[ -n "${RESTIC_REPOSITORY:-}" ]] || die "RESTIC_REPOSITORY is not set in $env_file."
[[ -n "${RESTIC_PASSWORD:-}" ]] || die "RESTIC_PASSWORD is not set in $env_file."
case "$RESTIC_REPOSITORY" in
  s3:*)
    [[ -n "${AWS_ACCESS_KEY_ID:-}" && -n "${AWS_SECRET_ACCESS_KEY:-}" ]] ||
      die "AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be set in $env_file."
    ;;
esac

if [[ "$restic_mode" == 1 ]]; then
  exec restic "$@"
fi

vault="${OBSIDIAN_VAULT:-$default_vault}"
[[ -d "$vault" ]] || die "vault directory $vault does not exist."

printf 'obsidian-backup: backing up %s\n' "$vault"
# Exit 3 means some files were unreadable but the snapshot was created.
backup_status=0
restic backup "$vault" \
  --tag obsidian \
  --exclude "$vault/.trash" \
  --exclude "$vault/.smart-env" \
  --exclude "$vault/.tokensave" \
  --exclude "$vault/.idea" \
  --exclude "$vault/.copilot" \
  --exclude "$vault/.opencode" || backup_status=$?
if [[ "$backup_status" == 3 ]]; then
  printf 'obsidian-backup: warning: some files were unreadable; snapshot created\n' >&2
elif [[ "$backup_status" != 0 ]]; then
  die "restic backup failed."
fi

printf 'obsidian-backup: forgetting snapshots older than 7 days\n'
restic forget --keep-within 7d --group-by '' --prune || die "restic forget failed."

# date +%u: 1 (Monday) to 7 (Sunday). The override is for tests.
if [[ "${OBSIDIAN_BACKUP_DAY_OF_WEEK:-$(date +%u)}" == 7 ]]; then
  printf 'obsidian-backup: weekly repository check\n'
  restic check || die "restic check failed."
fi

printf 'obsidian-backup: done\n'
