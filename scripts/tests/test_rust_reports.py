import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('rust_reports', Path(__file__).resolve().parents[1] / 'rust-reports.py')
reports = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reports)


class ReportChecks(unittest.TestCase):
    def test_runner_refuses_ancestor_cargo_configuration_before_running_tools(self):
        script = Path(reports.__file__)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config_dir = root / '.cargo'
            config_dir.mkdir()
            temp_dir = root / 'nested' / 'tmp'
            temp_dir.mkdir(parents=True)
            tools = root / 'bin'
            tools.mkdir()
            marker = root / 'cargo-ran'
            cargo = tools / 'cargo'
            cargo.write_text('#!/bin/sh\n: > "${0%/*}/../cargo-ran"\n')
            cargo.chmod(0o755)
            for name in ('config', 'config.toml'):
                with self.subTest(name=name):
                    config = config_dir / name
                    config.write_text('# harmless Cargo config\n')
                    result = subprocess.run(
                        [sys.executable, str(script)], cwd=root,
                        env={**os.environ, 'TMPDIR': str(temp_dir), 'PATH': str(tools)},
                        capture_output=True, text=True,
                    )
                    self.assertEqual(result.returncode, 1)
                    self.assertIn('refusing inherited Cargo configuration', result.stderr)
                    self.assertIn(f'.cargo/{name}', result.stderr)
                    self.assertFalse(marker.exists())
                    config.unlink()

    def test_coverage_requires_exact_source_and_hit(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'src').mkdir()
            (root / 'src/lib.rs').write_text('fn x() {}\n')
            coverage = root / 'lcov.info'
            for text in ['', 'SF:src/other.rs\nDA:1,1\nend_of_record\n',
                         'SF:src/lib.rs\nDA:1,0\nend_of_record\n']:
                coverage.write_text(text)
                with self.assertRaises(ValueError):
                    reports.validate_coverage(root, coverage)
            coverage.write_text('SF:src/lib.rs\nDA:1,1\nend_of_record\n')
            reports.validate_coverage(root, coverage)

    def test_coverage_rejects_malformed_matching_records(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'src').mkdir()
            (root / 'src/lib.rs').write_text('fn x() {}\n')
            coverage = root / 'lcov.info'
            for data in ('DA:1,1\n', 'DA:nope,1\nend_of_record\n',
                         'DA:0,1\nend_of_record\n', 'DA:1,-1\nend_of_record\n',
                         'DA:1,1\nDA:2,nope\nend_of_record\n',
                         'DA:1,1,checksum,extra\nend_of_record\n'):
                with self.subTest(data=data):
                    coverage.write_text('SF:src/lib.rs\n' + data)
                    with self.assertRaises(ValueError):
                        reports.validate_coverage(root, coverage)
            coverage.write_text('SF:src/lib.rs\nDA:1,1,checksum\nend_of_record\n')
            reports.validate_coverage(root, coverage)
            (root / 'src/lib.rs').unlink()
            with self.assertRaises(ValueError):
                reports.validate_coverage(root, coverage)

    def test_coverage_rejects_duplicate_matching_records(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'src').mkdir()
            source = root / 'src/lib.rs'
            source.write_text('fn x() {}\n')
            coverage = root / 'lcov.info'
            for counts in ((1, 0), (0, 1)):
                with self.subTest(counts=counts):
                    coverage.write_text(
                        f'SF:src/lib.rs\nDA:1,{counts[0]}\nend_of_record\n'
                        f'SF:{source}\nDA:1,{counts[1]}\nend_of_record\n'
                    )
                    with self.assertRaises(ValueError):
                        reports.validate_coverage(root, coverage)

    def test_coverage_rejects_duplicate_lines_in_matching_record(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'src').mkdir()
            (root / 'src/lib.rs').write_text('fn x() {}\n')
            coverage = root / 'lcov.info'
            for first, second in ((1, 0), (0, 1), (1, 1)):
                with self.subTest(first=first, second=second):
                    coverage.write_text(
                        f'SF:src/lib.rs\nDA:1,{first}\nDA:01,{second}\nend_of_record\n'
                    )
                    with self.assertRaisesRegex(ValueError, 'duplicate coverage line'):
                        reports.validate_coverage(root, coverage)
            (root / 'src/lib.rs').write_text('one\ntwo\n')
            coverage.write_text(
                'SF:src/other.rs\nDA:1,1\nDA:1,0\nend_of_record\n'
                'SF:src/lib.rs\nDA:1,1\nDA:2,0\nend_of_record\n'
            )
            reports.validate_coverage(root, coverage)

    def test_coverage_rejects_whitespace_around_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'src').mkdir()
            (root / 'src/lib.rs').write_text('fn x() {}\n')
            coverage = root / 'lcov.info'
            for field in (' DA:1,0', 'DA:1,0 ', '\tDA:1,0',
                          ' SF:src/lib.rs', 'end_of_record '):
                with self.subTest(field=field):
                    coverage.write_text(
                        f'SF:src/lib.rs\nDA:1,1\n{field}\nend_of_record\n'
                    )
                    with self.assertRaises(ValueError):
                        reports.validate_coverage(root, coverage)

    def test_coverage_line_numbers_must_exist_in_source(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'src').mkdir()
            source = root / 'src/lib.rs'
            coverage = root / 'lcov.info'
            for contents, last_line in ((b'', 0), (b'one\n', 1), (b'one', 1),
                                        (b'one\n\n', 2), (b'one\r\ntwo', 2)):
                with self.subTest(contents=contents):
                    source.write_bytes(contents)
                    if last_line:
                        coverage.write_text(f'SF:src/lib.rs\nDA:{last_line},1\nend_of_record\n')
                        reports.validate_coverage(root, coverage)
                    coverage.write_text(f'SF:src/lib.rs\nDA:{last_line + 1},1\nend_of_record\n')
                    with self.assertRaises(ValueError):
                        reports.validate_coverage(root, coverage)

    def test_mutation_status_and_output(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'result.edn'
            for status in (0, 3):
                with self.assertRaises(ValueError):
                    reports.check_mutation(status, output)
                output.write_text('{}')
                reports.check_mutation(status, output)
                output.unlink()
            output.write_text('{}')
            with self.assertRaises(ValueError):
                reports.check_mutation(2, output)

    def test_rejects_symlink_source(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'src').mkdir()
            (root / 'src/lib.rs').symlink_to('/dev/null')
            with patch.object(reports, 'INPUTS', {'src/lib.rs': ''}):
                with self.assertRaisesRegex(ValueError, 'symlink input'):
                    reports.copy_inputs(root, root / 'copy')

if __name__ == '__main__':
    unittest.main()
