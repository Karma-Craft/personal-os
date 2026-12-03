import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


REPO = Path(__file__).resolve().parents[2]
GOOD_LCOV = 'SF:src/lib.rs\nDA:1,1\nend_of_record\n'
DRIVER = r'''#!/bin/bash
set -eu
fixture=$(cd -P -- "$(dirname "$0")/.." && pwd -P)
name=${0##*/}
printf '%s\n' "$name" >> "$fixture/calls"
test -z "${AWS_PROFILE+x}${RUSTFLAGS+x}${CARGO_TARGET_DIR+x}${PYTHONPATH+x}"
test "$HOME" = "$TMPDIR/home"
test "$CARGO_HOME" = "$HOME/cargo"
test "$LLVM_COV" = "$fixture/bin/llvm-cov"
test "$LLVM_PROFDATA" = "$fixture/bin/llvm-profdata"
test ! -e build.rs && test ! -e .cargo
case "$name" in
  cargo)
    test "$#" -eq 6
    test "$1 $2 $3 $4 $5" = "llvm-cov --offline --locked --lcov --output-path"
    test ! -e .metrics && test ! -e "$6"
    sed "s|@SOURCE@|$(pwd -P)/src/lib.rs|g" "$fixture/lcov" > "$6"
    ;;
  crapper)
    test "$*" = "--use-existing-coverage src/lib.rs"
    mkdir .metrics
    printf '{}\n' > .metrics/crap.edn
    ;;
  dryer)
    test "$*" = "src/lib.rs"
    test -e "$fixture/no-dry" || printf '{}\n' > .metrics/dry.edn
    ;;
  mutator)
    test "$#" -eq 6
    test "$1 $2 $3 $4" = "--use-existing-coverage --max-workers 1 --test-command"
    test "$5" = "cargo test --offline --locked" && test "$6" = "src/lib.rs"
    if [ ! -e "$fixture/no-mutation" ]; then
      mkdir .metrics/mutate
      printf '{}\n' > .metrics/mutate/vault_access.edn
    fi
    exit "$(cat "$fixture/mutator-status")"
    ;;
  *) exit 99 ;;
esac
'''


class ReportChecks(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.repo = self.root / 'checkout'
        self.app = self.repo / 'apps/vault-access'
        for name in ('Cargo.toml', 'Cargo.lock', 'src/lib.rs', 'src/main.rs', 'tests/path_validation.rs'):
            target = self.app / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(REPO / 'apps/vault-access' / name, target)
        self.script = self.repo / 'scripts/rust-reports.sh'
        self.script.parent.mkdir()
        shutil.copyfile(REPO / 'scripts/rust-reports.sh', self.script)
        self.temp = self.root / 'physical/nested/tmp'
        self.temp.mkdir(parents=True)
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        driver = self.bin / 'driver'
        driver.write_text(DRIVER)
        driver.chmod(0o755)
        for name in ('cargo', 'llvm-cov', 'llvm-profdata', 'crapper', 'dryer', 'mutator'):
            (self.bin / name).symlink_to(driver)
        self.lcov = self.root / 'lcov'
        self.lcov.write_text(GOOD_LCOV)
        self.status = self.root / 'mutator-status'
        self.status.write_text('0')
        self.calls = self.root / 'calls'

    def run_report(self, temp=None):
        self.calls.unlink(missing_ok=True)
        return subprocess.run(
            ['bash', str(self.script)], cwd=self.repo, capture_output=True, text=True,
            env={'TMPDIR': str(temp or self.temp),
                 'PATH': f'{self.bin}:{os.environ["PATH"]}', 'AWS_PROFILE': 'dummy',
                 'RUSTFLAGS': 'dummy', 'CARGO_TARGET_DIR': 'dummy', 'PYTHONPATH': 'dummy'},
        )

    def test_fresh_targeted_evidence_and_advisory_survivor(self):
        stale = self.app / '.metrics/crap.edn'
        stale.parent.mkdir()
        stale.write_text('stale')
        (self.app / 'build.rs').write_text('not reviewed')
        (self.app / '.cargo').mkdir()
        self.lcov.write_text('SF:other/src/lib.rs\nDA:1,0\nend_of_record\n'
                             'SF:@SOURCE@\nDA:1,1,checksum\nend_of_record\n')
        self.status.write_text('3')
        result = self.run_report()
        self.assertEqual(result.returncode, 0, result.stderr)
        paths = dict(line.split(': ', 1) for line in result.stdout.splitlines())
        coverage = Path(paths['Coverage'])
        source = Path(paths['Disposable copy']) / 'project/src/lib.rs'
        self.assertEqual(coverage.read_text(), f'SF:{source}\nDA:1,1,checksum\nend_of_record\n')
        self.assertEqual(self.calls.read_text().splitlines(), ['cargo', 'crapper', 'dryer', 'mutator'])
        self.assertEqual(stale.read_text(), 'stale')

    def test_invalid_lcov_stops_before_advisory_tools(self):
        for text in (
            '', GOOD_LCOV.replace('src/lib.rs', 'other/src/lib.rs'),
            GOOD_LCOV.replace('DA:1,1', 'DA:1,0'),
            GOOD_LCOV.removesuffix('end_of_record\n'),
            'SF:other/src/lib.rs\nDA:1,0\n' + GOOD_LCOV,
            GOOD_LCOV + GOOD_LCOV.replace('src/lib.rs', '@SOURCE@'),
            *(GOOD_LCOV.replace('DA:1,1', 'DA:1,1\n' + invalid) for invalid in (
                'DA:01,0', 'DA:0,1', 'DA:9999,1', 'DA:2,-1', 'DA:nope,1',
                'DA:2,1,', 'DA:2,1,checksum,extra', ' DA:1,0', 'DA:1,0 ',
                '\tDA:1,0', ' SF:src/lib.rs', 'end_of_record ',
            )),
        ):
            with self.subTest(lcov=text):
                self.lcov.write_text(text)
                result = self.run_report()
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn('LCOV' if text else 'native.lcov', result.stderr)
                self.assertEqual(self.calls.read_text().splitlines(), ['cargo'])
        self.assertEqual(list(self.temp.iterdir()), [])

    def test_bad_input_stops_before_cargo(self):
        source = self.app / 'src/lib.rs'
        original = source.read_bytes()
        for problem in ('changed', 'missing', 'file symlink', 'directory symlink', 'app symlink'):
            with self.subTest(problem=problem):
                if problem == 'changed':
                    source.write_bytes(original + b'\n')
                elif problem == 'missing':
                    source.unlink()
                elif problem == 'file symlink':
                    other = self.root / 'reviewed.rs'
                    other.write_bytes(original)
                    source.unlink()
                    source.symlink_to(other)
                else:
                    path = source.parent if problem == 'directory symlink' else self.app
                    other = path.with_name(path.name + '-real')
                    path.rename(other)
                    path.symlink_to(other)
                result = self.run_report()
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn('input', result.stderr)
                self.assertFalse(self.calls.exists())
                if problem == 'file symlink':
                    source.unlink()
                elif problem.endswith('symlink'):
                    path.unlink()
                    other.rename(path)
                source.write_bytes(original)

    def test_checks_physical_ancestors_before_cargo(self):
        tmp_alias = self.root / 'alias'
        tmp_alias.symlink_to(self.temp)
        cfg = self.temp.parents[1] / '.cargo'
        cfg.mkdir()
        for name, symlink in (('config', False), ('config.toml', True)):
            with self.subTest(name=name):
                config = cfg / name
                if symlink:
                    config.symlink_to(self.root / 'missing')  # Reject dangling links too.
                else:
                    config.write_text('# Unexpected Cargo configuration\n')
                result = self.run_report(tmp_alias)
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn(f'refusing inherited Cargo configuration: {config}', result.stderr)
                self.assertFalse(self.calls.exists())
                config.unlink()
        cfg.rmdir()
        cfg.symlink_to(self.root / 'missing')
        self.assertIn('cannot verify absence', self.run_report(tmp_alias).stderr)
        self.assertFalse(self.calls.exists())

    def test_mutator_status_two_is_failure_even_with_snapshot(self):
        self.status.write_text('2')
        result = self.run_report()
        self.assertEqual(result.returncode, 2)
        self.assertIn('mutator exited 2', result.stderr)
        self.assertEqual(list(self.temp.iterdir()), [])

    def test_missing_outputs_are_failures(self):
        for marker, output in (('no-dry', 'dry.edn'), ('no-mutation', 'vault_access.edn')):
            with self.subTest(output=output):
                path = self.root / marker
                path.touch()
                result = self.run_report()
                self.assertEqual(result.returncode, 1)
                self.assertIn(output, result.stderr)
                self.assertNotIn('Advisory reports:', result.stdout)
                path.unlink()
        self.assertEqual(list(self.temp.iterdir()), [])


if __name__ == '__main__':
    unittest.main()
