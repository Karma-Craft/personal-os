#!/usr/bin/env python3
"""Run advisory reports on the isolated vault-access lexical validator."""
import os
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

INPUTS = {
    'Cargo.toml': '8d3cec9389775cfc5d9ad194d34c74a02f5a9f5e463335ba017abe752afb3b5f',
    'Cargo.lock': '92ebf71b4df79e11cfdd9c2225bcfbe7cc53eb336587491c9a265f18e75de86e',
    'src/lib.rs': '569ddd3b03689b9fb14988833b62ae88fc3b5fff2702372c691d8d8fed911efc',
    'src/main.rs': '1491a7fd485feb5c2c2f1f408cf7026ee2b46a26ed1b2b2fe52dcc9bb4ac3ae1',
    'tests/path_validation.rs': '9077370bc791b76e80bc084495125e76bd325fb02545d46e973cfa39808fec7a',
}


def copy_inputs(source, destination):
    # An explicit allowlist prevents copying vaults, credentials, Cargo config,
    # build scripts, stale coverage, or links to anything outside this copy.
    contents = {}
    for name, expected in INPUTS.items():
        path = source
        for component in Path(name).parts:
            path = path / component
            if path.is_symlink():
                raise ValueError(f'symlink input: {path}')
        if not path.is_file():
            raise ValueError(f'missing input: {path}')
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError(f'input changed; review safety before updating digest: {path}')
        contents[name] = data
    destination.mkdir()
    for name, data in contents.items():
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)


def validate_coverage(root, coverage):
    if not coverage.is_file() or not coverage.stat().st_size:
        raise ValueError('missing coverage')
    records = coverage.read_text().split('end_of_record')
    source = (root / 'src/lib.rs').resolve()
    for record in records:
        lines = record.splitlines()
        for line in lines:
            if line.startswith('SF:') and (root / line[3:]).resolve() == source:
                if any(line.startswith('DA:') and int(line.split(',')[1]) > 0 for line in lines):
                    return
    raise ValueError('coverage does not contain hit lines for src/lib.rs')


def check_mutation(status, output):
    if status not in (0, 3):
        raise ValueError(f'mutator failed with exit {status}')
    if not output.is_file() or not output.stat().st_size:
        raise ValueError('missing mutation snapshot')


def run():
    source = Path(__file__).resolve().parents[1] / 'apps/vault-access'
    run_dir = Path(tempfile.mkdtemp(prefix='rust-advisory-'))
    root = run_dir / 'project'
    copy_inputs(source, root)
    home = run_dir / 'home'
    home.mkdir()
    env = {'PATH': os.environ['PATH'], 'HOME': str(home), 'CARGO_HOME': str(home / 'cargo'),
           'TMPDIR': str(run_dir), 'LLVM_COV': shutil.which('llvm-cov') or '',
           'LLVM_PROFDATA': shutil.which('llvm-profdata') or ''}
    def command(*args, check=True):
        print('+', *args, flush=True)
        return subprocess.run(args, cwd=root, env=env, check=check).returncode
    # The copy is new, so coverage cannot be inherited from a prior run.
    coverage = root / 'target/coverage/rust/lcov.info'
    coverage.parent.mkdir(parents=True)
    command('cargo', 'llvm-cov', '--offline', '--locked', '--lcov', '--output-path', str(coverage))
    validate_coverage(root, coverage)
    command('crapper', '--use-existing-coverage', 'src/lib.rs')
    command('dryer', 'src/lib.rs')
    for name in ('crap.edn', 'dry.edn'):
        path = root / '.metrics' / name
        if not path.is_file() or not path.stat().st_size:
            raise ValueError(f'missing report: {path}')
    status = command('mutator', '--use-existing-coverage', '--max-workers', '1',
                     '--test-command', 'cargo test --offline --locked', 'src/lib.rs', check=False)
    check_mutation(status, root / '.metrics/mutate/vault_access.edn')
    print(f'Advisory reports: {root / ".metrics"}\nCoverage: {coverage}\nDisposable copy: {run_dir}')


if __name__ == '__main__':
    try:
        run()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        print(f'Advisory run failed: {error}', file=sys.stderr)
        sys.exit(1)
