#!/bin/sh
set -eu
unset CDPATH

check=$(cd "$(dirname "$0")/.." && pwd)/check-cargo-tests.sh
fixtures=$(mktemp -d "${TMPDIR:-/tmp}/vault-cargo-fixtures.XXXXXX")
trap 'rm -rf "$fixtures"' EXIT
unset CARGO_TARGET_DIR

mkdir "$fixtures/mock-bin"
cat > "$fixtures/mock-bin/cargo" <<'EOF'
#!/bin/sh
set -eu
: > cargo-called
if [ -n "${REAL_CARGO:-}" ]; then
    exec "$REAL_CARGO" "$@"
fi
cat cargo-inventory
EOF
chmod +x "$fixtures/mock-bin/cargo"

fixture() {
    mkdir -p "$fixtures/$1/src" "$fixtures/$1/tests"
    cd "$fixtures/$1"
    cat > Cargo.toml <<'EOF'
[package]
name = "wrapper-fixture"
version = "0.1.0"
edition = "2021"
EOF
    : > src/lib.rs
    printf '%s\n' '#[test] fn works() {}' > tests/path_validation.rs
    cargo generate-lockfile --offline
}

run_check() {
    if "$@" sh "$check" > stdout 2> stderr; then
        status=0
    else
        status=$?
    fi
}

expect_failure() {
    if [ "$status" -eq 0 ] || ! grep -Fq "$1" "$2"; then
        printf '%s: expected failure with %s in %s\n' "$PWD" "$1" "$2" >&2
        cat stdout stderr >&2
        exit 1
    fi
}

expect_manifest_failure() {
    run_check env REAL_CARGO="$(command -v cargo)" PATH="$fixtures/mock-bin:$PATH"
    expect_failure "$1" stderr
    if [ -e cargo-called ]; then
        printf '%s: Cargo was invoked before the manifest was rejected\n' "$PWD" >&2
        exit 1
    fi
}

fixture success
run_check
if [ "$status" -ne 0 ]; then
    cat stdout stderr >&2
    exit 1
fi

fixture unicode
cat >> Cargo.toml <<'EOF'

[["test"]]
name = "path_validation"
"harness" = true # harness = false
EOF
printf '%s\n' 'mod pruebas { #[test] fn café() {} }' > tests/path_validation.rs
run_check
if [ "$status" -ne 0 ]; then
    cat stdout stderr >&2
    exit 1
fi

fixture missing
rm tests/path_validation.rs
run_check
expect_failure 'path_validation' stderr

fixture empty
: > tests/path_validation.rs
run_check
expect_failure 'Expected a nonempty path_validation libtest inventory' stderr

fixture ignored-integration
printf '%s\n' '#[test] #[ignore] fn skipped_integration() {}' >> tests/path_validation.rs
run_check
expect_failure 'skipped_integration: test' stderr

fixture ignored-unit
printf '%s\n' '#[test] #[ignore] fn skipped_unit() {}' > src/lib.rs
run_check
expect_failure 'skipped_unit: test' stderr

fixture ignored-doctest
cat > src/lib.rs <<'EOF'
/// ```ignore
/// ignored example
/// ```
pub fn example() {}
EOF
run_check
expect_failure 'example (line 1): test' stderr

fixture forged-harness
cat >> Cargo.toml <<'EOF'

[["test"]]
name = "path_validation"
"harness" = false
EOF
cat > tests/path_validation.rs <<'EOF'
fn main() {
    let args: Vec<_> = std::env::args().collect();
    if args.iter().any(|arg| arg == "--list") && !args.iter().any(|arg| arg == "--ignored") {
        println!("looks_valid: test");
    }
}
EOF
expect_manifest_failure 'Cargo.toml must use the standard harness'

fixture custom-lib
cat >> Cargo.toml <<'EOF'

["lib"]
"harness" = false
EOF
expect_manifest_failure 'Cargo.toml must use the standard harness'

for kind in bin example bench; do
    fixture "custom-$kind"
    # Inline tables must be declared before entering the [package] table.
    {
        printf '"%s" = [{ name = "custom", path = "src/lib.rs", test = false, "harness" = false }]\n' "$kind"
        cat Cargo.toml
    } > manifest
    mv manifest Cargo.toml
    expect_manifest_failure 'Cargo.toml must use the standard harness'
done

fixture invalid-toml
printf '%s\n' '[[test]' >> Cargo.toml
expect_manifest_failure 'TOML'

fixture malformed
for invalid in 'looks_valid: test
unexpected inventory evidence' 'looks_valid: test
looks_valid: test' 'looks_valid: benchmark' '::empty: test' 'has space: test'; do
    printf '%s\n' "$invalid" > cargo-inventory
    run_check env PATH="$fixtures/mock-bin:$PATH"
    expect_failure 'Expected a nonempty path_validation libtest inventory' stderr
    tail -n +2 stderr | cmp - cargo-inventory
done

fixture failure
printf '%s\n' '#[test] fn broken() { panic!("fixture assertion failed"); }' > src/lib.rs
run_check
expect_failure 'fixture assertion failed' stdout
expect_failure 'test result: FAILED' stdout

fixture omitted-by-default
cat >> Cargo.toml <<'EOF'

[[test]]
name = "path_validation"
test = false
EOF
printf '%s\n' '#[test] fn broken() { panic!("explicit suite must run"); }' >> tests/path_validation.rs
run_check
expect_failure 'explicit suite must run' stdout

fixture ignored-and-omitted-by-default
cat >> Cargo.toml <<'EOF'

[[test]]
name = "path_validation"
test = false
EOF
printf '%s\n' '#[test] #[ignore] fn skipped_outside_default_suite() {}' >> tests/path_validation.rs
run_check
expect_failure 'skipped_outside_default_suite: test' stderr

printf '%s\n' 'Cargo test Check fixtures passed.'
