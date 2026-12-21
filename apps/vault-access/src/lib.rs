//! Lexical validation only. This is not a filesystem containment boundary.
//! Symlinks, hard links, and races require a separate safe access design.

/// The longest accepted path, in bytes.
pub const MAX_PATH_BYTES: usize = 1024;
/// The most `/`-separated components an accepted path may have.
pub const MAX_SEGMENTS: usize = 64;

/// The reason a slash-separated vault-relative path was rejected.
#[derive(Debug, PartialEq, Eq)]
pub enum PathError {
    Invalid,
    Traversal,
    Hidden,
    TooLong,
    TooManySegments,
}

/// Validate a UTF-8 vault-relative path without accessing the filesystem.
///
/// Success does not authorize a vault read or guarantee containment.
pub fn validate_path(path: &str) -> Result<(), PathError> {
    if path.len() > MAX_PATH_BYTES {
        return Err(PathError::TooLong);
    }
    if path.contains('\0') {
        return Err(PathError::Invalid);
    }
    // An empty path or a leading '/' yields an empty first component, which the
    // loop below rejects as Invalid, so neither needs its own check.
    let mut count = 0;
    for component in path.split('/') {
        count += 1;
        if count > MAX_SEGMENTS {
            return Err(PathError::TooManySegments);
        }
        if component.is_empty() || component == "." {
            return Err(PathError::Invalid);
        }
        if component == ".." {
            return Err(PathError::Traversal);
        }
        if component.starts_with('.') {
            return Err(PathError::Hidden);
        }
    }
    Ok(())
}
