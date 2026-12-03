import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from scripts.vault_cargo_test import main, valid_summary


WRAPPER = Path(__file__).with_name("vault_cargo_test.py")


class VaultCargoTest(unittest.TestCase):
    def run_project(self, source, *, target=True, unit_source=""):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "src").mkdir()
            (root / "tests").mkdir()
            (root / "Cargo.toml").write_text(
                '[package]\nname = "wrapper-fixture"\nversion = "0.1.0"\nedition = "2021"\n'
            )
            (root / "src/lib.rs").write_text(unit_source)
            if target:
                (root / "tests/path_validation.rs").write_text(source)
            env = os.environ.copy()
            env.pop("CARGO_TARGET_DIR", None)
            subprocess.run(
                ["cargo", "generate-lockfile", "--offline"],
                cwd=root, env=env, check=True, capture_output=True,
            )
            return subprocess.run(
                ["python3", str(WRAPPER)], cwd=root, env=env,
                text=True, capture_output=True,
            )

    def test_success(self):
        result = self.run_project("#[test] fn works() {}")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_zero_tests(self):
        self.assertNotEqual(self.run_project("").returncode, 0)

    def test_ignored_test(self):
        self.assertNotEqual(
            self.run_project(
                "#[test] fn works() {} #[test] #[ignore] fn skipped() {}"
            ).returncode, 0
        )

    def test_ignored_unit_test_fails_full_suite(self):
        result = self.run_project(
            "#[test] fn works() {}",
            unit_source="#[test] #[ignore] fn skipped() {}",
        )
        self.assertNotEqual(result.returncode, 0, result.stdout)

    def test_ignored_doctest_fails_full_suite(self):
        result = self.run_project(
            "#[test] fn works() {}",
            unit_source="/// ```ignore\n/// ignored example\n/// ```\npub fn example() {}",
        )
        self.assertNotEqual(result.returncode, 0, result.stdout)

    def test_full_suite_output_fails_closed(self):
        good = "running 1 test\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n"
        for output in ("", "unexpected output", good + "test result: malformed\n",
                       good.replace("0 filtered out", "1 filtered out")):
            with self.subTest(output=output), patch(
                "scripts.vault_cargo_test.subprocess.run",
                return_value=subprocess.CompletedProcess([], 0, stdout=output),
            ):
                self.assertNotEqual(main(), 0)

    def test_failure(self):
        result = self.run_project('#[test] fn broken() { panic!("fixture assertion failed"); }')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("fixture assertion failed", result.stdout)
        self.assertIn("test result: FAILED", result.stdout)
        self.assertIn("Cargo test failed", result.stderr)

    def test_missing_target(self):
        self.assertNotEqual(self.run_project("", target=False).returncode, 0)

    def test_malformed_and_duplicate_summaries(self):
        summary = "running 1 test\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s"
        self.assertTrue(valid_summary(summary))
        self.assertFalse(valid_summary(summary + "\n" + summary))
        self.assertTrue(valid_summary(summary + "\n" + summary, named_target=False))
        zero = summary.replace("running 1 test", "running 0 tests").replace("1 passed", "0 passed")
        self.assertTrue(valid_summary(zero + "\n" + summary, named_target=False))
        self.assertFalse(valid_summary(zero))
        self.assertFalse(valid_summary(summary.replace("0 ignored", "unknown ignored")))
        self.assertFalse(valid_summary(summary.replace("0 filtered out", "1 filtered out")))


if __name__ == "__main__":
    unittest.main()
