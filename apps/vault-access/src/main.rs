use std::process::ExitCode;
use vault_access::validate_path;

fn main() -> ExitCode {
    let mut args = std::env::args();
    let _program = args.next();
    match (args.next(), args.next()) {
        (Some(path), None) => match validate_path(&path) {
            Ok(()) => {
                println!("Path is lexically valid; filesystem containment is not checked.");
                ExitCode::SUCCESS
            }
            Err(error) => {
                eprintln!("Invalid path: {error:?}");
                ExitCode::FAILURE
            }
        },
        _ => {
            eprintln!("Usage: vault-access <relative-path>");
            ExitCode::FAILURE
        }
    }
}
