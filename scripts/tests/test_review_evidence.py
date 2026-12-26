import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "review_evidence.py"


class ReviewEvidenceTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.repo = Path(temporary.name)
        # Drop inherited GIT_* variables: under a Git hook, GIT_DIR would point
        # these commands at the real repository instead of the throwaway one.
        inherited = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env = {**inherited, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}
        self.git("init", "--quiet")
        self.git("config", "core.hooksPath", os.devnull)
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.invalid")
        self.guide = self.repo / "guide.md"
        self.guide.write_text("before\n")
        self.base = self.snapshot()
        self.guide.write_text("after\n")
        (self.repo / "data.bin").write_bytes(b"\x00new\n")
        self.head = self.snapshot()
        self.args = (
            self.base, self.head, "--context", f"{self.head}:guide.md",
            "--context", f"{self.base}:guide.md",
        )

    def git(self, *args):
        return subprocess.check_output(
            ["git", *args], cwd=self.repo, env=self.env, text=True
        ).strip()

    def snapshot(self):
        self.git("add", ".")
        self.git("commit", "--quiet", "-m", "snapshot")
        return self.git("rev-parse", "HEAD")

    def helper(self, *args, repo=None, env=None):
        return subprocess.run(
            [sys.executable, "-I", str(SCRIPT), "--repo", str(repo or self.repo), *args],
            cwd=SCRIPT.parent, env={**self.env, **(env or {})}, capture_output=True,
        )

    def assertIncomplete(self, result, detail):
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn(b"INCOMPLETE:", result.stderr)
        self.assertIn(detail, result.stderr)
        self.assertEqual(result.stdout, b"")

    def test_capture_and_verify_ignore_dirty_checkout(self):
        captured = self.helper(*self.args)
        self.assertEqual(captured.returncode, 0, captured.stderr)
        evidence = json.loads(captured.stdout)
        self.assertEqual((evidence["base"], evidence["head"]), (self.base, self.head))
        self.assertIn("-before\n+after\n", evidence["diff"])
        self.assertEqual(evidence["binary_paths"], ["data.bin"])
        self.assertEqual(
            {entry["revision"]: entry["text"] for entry in evidence["context"]},
            {self.head: "after\n", self.base: "before\n"},
        )
        bundle = self.repo / "evidence.json"
        bundle.write_bytes(captured.stdout)
        self.guide.write_text("dirty\n")
        (self.repo / ".gitattributes").write_text("*.bin diff\n")
        verified = self.helper(*self.args, "--verify", str(bundle))
        self.assertEqual(verified.returncode, 0, verified.stderr)

    def test_rejects_missing_and_mismatched_bundles(self):
        captured = self.helper(*self.args)
        self.assertEqual(captured.returncode, 0, captured.stderr)
        bundle = self.repo / "evidence.json"
        self.assertIncomplete(self.helper(*self.args, "--verify", str(bundle)), b"evidence.json")
        bundle.write_bytes(captured.stdout)
        self.assertIncomplete(
            self.helper(*self.args[:4], "--verify", str(bundle)), b"does not match",
        )
        bundle.write_bytes(captured.stdout[:-15])
        self.assertIncomplete(self.helper(*self.args, "--verify", str(bundle)), b"does not match")

    def test_rejects_local_attributes_during_capture_and_verify(self):
        captured = self.helper(*self.args)
        self.assertEqual(captured.returncode, 0, captured.stderr)
        bundle = self.repo / "evidence.json"
        bundle.write_bytes(captured.stdout)
        attributes = self.repo / ".git/info/attributes"
        attributes.write_text("*.bin diff\n")
        self.assertIncomplete(self.helper(*self.args), b"local Git attributes")
        self.assertIncomplete(
            self.helper(*self.args, "--verify", str(bundle)), b"local Git attributes",
        )
        self.assertEqual(attributes.read_text(), "*.bin diff\n")

    def test_linked_worktree_uses_common_attributes_path(self):
        linked = self.repo / "linked"
        self.git("worktree", "add", "--quiet", "--detach", str(linked), self.head)
        captured = self.helper(*self.args, repo=linked)
        self.assertEqual(captured.returncode, 0, captured.stderr)
        bundle = self.repo / "evidence.json"
        bundle.write_bytes(captured.stdout)
        (self.repo / ".git/info/attributes").write_text("*.bin diff\n")
        self.assertIncomplete(
            self.helper(
                *self.args, "--verify", str(bundle), repo=linked,
                env={"GIT_COMMON_DIR": str(linked)},
            ),
            b"local Git attributes",
        )

    def test_rejects_included_diff_driver_binary_override_during_capture_and_verify(self):
        driver = "review.fixture"
        (self.repo / ".gitattributes").write_text(f"*.bin diff={driver}\n")
        head = self.snapshot()
        args = (self.base, head)
        captured = self.helper(*args)
        self.assertEqual(captured.returncode, 0, captured.stderr)
        evidence = json.loads(captured.stdout)
        self.assertEqual(evidence["binary_paths"], ["data.bin"])

        config = self.repo / ".git/fixture-config"
        self.git("config", "--file", str(config), f"diff.{driver}.binary", "false")
        self.git("config", "--file", str(config), "http.extraHeader", "Authorization: synthetic")
        self.git("config", "include.path", config.name)

        # Build the altered bundle that would match on both invocations if they
        # honored the override. The fixture is now classified as text by Git.
        diff = (f"--attr-source={head}", "diff", "--no-ext-diff", "--no-textconv")
        self.assertIn("1\t0\tdata.bin", self.git(*diff, "--numstat", *args))
        evidence["diff"] = self.git(*diff, "--patch", *args) + "\n"
        self.assertIn("+\x00new\n", evidence["diff"])
        evidence["binary_paths"] = []
        bundle = self.repo / "evidence.json"
        bundle.write_text(json.dumps(evidence, indent=2) + "\n")

        for helper_args in (args, (*args, "--verify", str(bundle))):
            with self.subTest(verify="--verify" in helper_args):
                result = self.helper(*helper_args)
                self.assertIncomplete(result, b"Git diff driver overrides")
                self.assertNotIn(driver.encode(), result.stderr)
                self.assertNotIn(b"Authorization: synthetic", result.stderr)

    def test_rejects_other_diff_driver_overrides(self):
        for setting, value in (
            ("algorithm", "histogram"),
            ("funcname", "^fixture"),
            ("xfuncname", "^fixture"),
        ):
            with self.subTest(setting=setting):
                key = f"diff.fixture.{setting}"
                self.git("config", key, value)
                try:
                    self.assertIncomplete(self.helper(*self.args), b"Git diff driver overrides")
                finally:
                    self.git("config", "--unset", key)

    def test_explicit_repo_ignores_git_routing_environment(self):
        result = self.helper(
            *self.args, env={"GIT_DIR": str(self.repo / "missing"), "GIT_WORK_TREE": "/"},
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["head"], self.head)
        nested = self.repo / "nested"
        nested.mkdir()
        self.assertIncomplete(
            self.helper(*self.args, repo=nested), b"--repo must be the repository root",
        )

    def test_requires_git_with_no_lazy_fetch_support(self):
        bin_dir = self.repo / "bin"
        bin_dir.mkdir()
        git = bin_dir / "git"
        git.write_text(
            '#!/bin/sh\n'
            'if [ "$*" = "--version" ]; then\n'
            '    printf "%s\\n" "git version 2.44.3"\n'
            'else\n'
            '    exit 99\n'
            'fi\n'
        )
        git.chmod(0o755)
        self.assertIncomplete(
            self.helper(*self.args, env={"PATH": str(bin_dir)}), b"Git 2.45 or newer",
        )

    def test_rejects_unavailable_commit_or_context(self):
        self.assertIncomplete(self.helper(self.base, "a" * 40), b"commit unavailable")
        self.assertIncomplete(self.helper(self.base, "HEAD"), b"full lowercase commit")
        self.assertIncomplete(
            self.helper(self.base, self.head, "--context", f"{self.head}:missing.md"),
            b"context blob unavailable",
        )
        other = self.snapshot_after_edit()
        self.assertIncomplete(
            self.helper(self.base, self.head, "--context", f"{other}:guide.md"),
            b"each context must be",
        )

    def snapshot_after_edit(self):
        self.guide.write_text("another revision\n")
        return self.snapshot()


if __name__ == "__main__":
    unittest.main()
