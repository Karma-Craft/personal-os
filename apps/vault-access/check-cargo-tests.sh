#!/bin/sh
set -eu

# A custom harness can print a convincing inventory without running any tests.
# Parse this package's manifest before invoking Cargo, even for omitted targets.
nix eval --impure --raw --expr '
    let
      manifest = builtins.fromTOML (builtins.readFile ./Cargo.toml);
      targets = (if manifest ? lib then [ manifest.lib ] else [])
        ++ builtins.concatMap (kind: manifest.${kind} or []) [ "bin" "test" "example" "bench" ];
    in
      if builtins.all (target: (target.harness or true) == true) targets
      then ""
      else throw "Cargo.toml must use the standard harness for all lib, bin, test, example, and bench targets"
' > /dev/null

inventory=$(mktemp "${TMPDIR:-/tmp}/vault-cargo-inventory.XXXXXX")
trap 'rm -f "$inventory"' EXIT

# A successful Cargo command can list zero tests. Accept only distinct test
# entries from this named integration harness, not benchmarks or other output.
# Check the name structure and label, not the locale's idea of a Rust identifier.
cargo test --frozen --test path_validation -- --list --format terse > "$inventory" ||
    { cat "$inventory" >&2; exit 1; }
if ! LC_ALL=C awk '
    /^[^[:space:][:cntrl:]:]+(::[^[:space:][:cntrl:]:]+)*: test$/ && !seen[$0]++ { next }
    { bad = 1 }
    END { exit (NR == 0 || bad) }
' "$inventory"; then
    printf '%s\n' 'Expected a nonempty path_validation libtest inventory' >&2
    cat "$inventory" >&2
    exit 1
fi

check_no_ignored() {
    cargo test --frozen "$@" -- --list --format terse --ignored > "$inventory" ||
        { cat "$inventory" >&2; exit 1; }
    if [ -s "$inventory" ]; then
        printf '%s\n' 'Expected an empty ignored-test inventory' >&2
        cat "$inventory" >&2
        exit 1
    fi
}

# Default selection includes unit, integration, and documentation tests. The
# explicit selection also covers path_validation if marked test = false.
check_no_ignored
check_no_ignored --test path_validation
cargo test --frozen
cargo test --frozen --test path_validation
