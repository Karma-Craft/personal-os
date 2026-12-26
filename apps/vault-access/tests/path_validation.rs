use vault_access::{validate_path, PathError, MAX_PATH_BYTES, MAX_SEGMENTS};

#[cfg(unix)]
#[test]
fn cli_rejects_non_utf8_without_echoing_arguments() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    use std::process::Command;

    let invalid = OsStr::from_bytes(b"private-\xff");
    for (args, diagnostic) in [
        (vec![invalid], "Invalid path: expected UTF-8.\n"),
        (
            vec![OsStr::new("notes.md"), invalid],
            "Usage: vault-access <relative-path>\n",
        ),
    ] {
        let output = Command::new(env!("CARGO_BIN_EXE_vault-access"))
            .args(args)
            .output()
            .unwrap();
        assert_eq!(output.status.code(), Some(1));
        assert!(output.stdout.is_empty());
        assert_eq!(output.stderr, diagnostic.as_bytes());
    }
}

#[test]
fn validates_lexical_paths_without_checking_existence() {
    assert_eq!(validate_path("notes/example.md"), Ok(()));
    assert_eq!(validate_path("notes/missing.md"), Ok(()));
}

#[test]
fn accepts_colon_and_backslash_in_components() {
    for path in ["meeting: notes.md", "notes\\backup.md"] {
        assert_eq!(validate_path(path), Ok(()), "{path:?}");
    }
}

#[test]
fn rejects_traversal_hidden_and_invalid_components() {
    for path in ["..", "notes/../file", "../file"] {
        assert_eq!(validate_path(path), Err(PathError::Traversal), "{path:?}");
    }
    for path in ["..notes", ".hidden/file", "notes/.private"] {
        assert_eq!(validate_path(path), Err(PathError::Hidden), "{path:?}");
    }
    for path in [
        "",
        "/absolute",
        ".",
        "notes/./file",
        "notes//file",
        "notes/",
        "bad\0name",
    ] {
        assert_eq!(validate_path(path), Err(PathError::Invalid), "{path:?}");
    }
}

// The other limit tests derive from these constants, so pin the contract here.
#[test]
fn path_limits_are_1024_bytes_and_64_segments() {
    assert_eq!(MAX_PATH_BYTES, 1024);
    assert_eq!(MAX_SEGMENTS, 64);
}

#[test]
fn enforces_byte_and_segment_limits() {
    assert_eq!(validate_path(&"a".repeat(MAX_PATH_BYTES)), Ok(()));
    assert_eq!(
        validate_path(&"a".repeat(MAX_PATH_BYTES + 1)),
        Err(PathError::TooLong)
    );
    // Two-byte characters count by bytes, not characters.
    assert_eq!(
        validate_path(&"é".repeat(MAX_PATH_BYTES / 2 + 1)),
        Err(PathError::TooLong)
    );
    assert_eq!(validate_path(&vec!["a"; MAX_SEGMENTS].join("/")), Ok(()));
    assert_eq!(
        validate_path(&vec!["a"; MAX_SEGMENTS + 1].join("/")),
        Err(PathError::TooManySegments)
    );
}

#[test]
fn cli_rejects_traversal_without_reading_a_vault() {
    let output = std::process::Command::new(env!("CARGO_BIN_EXE_vault-access"))
        .arg("../private")
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8(output.stderr)
        .unwrap()
        .contains("Traversal"));
}

#[test]
fn cli_accepts_a_valid_path_without_claiming_containment() {
    let output = std::process::Command::new(env!("CARGO_BIN_EXE_vault-access"))
        .arg("notes/missing.md")
        .output()
        .unwrap();
    assert!(output.status.success());
    assert_eq!(
        output.stdout,
        b"Path is lexically valid; filesystem containment is not checked.\n"
    );
    assert!(output.stderr.is_empty());
}

#[test]
fn cli_requires_exactly_one_path() {
    for args in [&[][..], &["notes/a.md", "notes/b.md"][..]] {
        let output = std::process::Command::new(env!("CARGO_BIN_EXE_vault-access"))
            .args(args)
            .output()
            .unwrap();
        assert!(!output.status.success());
        assert!(output.stdout.is_empty());
        assert_eq!(output.stderr, b"Usage: vault-access <relative-path>\n");
    }
}
