import subprocess
import tempfile
import unittest
import os
import shutil
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
INSTALLER = ROOT / "scripts/install_hooks.py"
VERIFY = ROOT / "scripts/verify.py"


class InstallHooksTest(unittest.TestCase):
    def test_existing_hook_is_preserved_and_nothing_is_installed(self):
        with tempfile.TemporaryDirectory() as directory:
            subprocess.run(["git", "init", "-q", directory], check=True)
            hooks = Path(directory) / ".git/hooks"
            existing = hooks / "pre-commit"
            existing.write_text("#!/bin/sh\nexit 42\n")
            result = subprocess.run(
                ["python3", str(INSTALLER)], cwd=directory, capture_output=True, text=True
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("already exists", result.stderr)
            self.assertEqual(existing.read_text(), "#!/bin/sh\nexit 42\n")
            self.assertFalse((hooks / "pre-push").exists())

    def test_installed_hook_ignores_unstaged_verifier(self):
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory) / "repo"
            repo.mkdir()
            subprocess.run(["git", "init", "-q", str(repo)], check=True)
            (repo / "scripts").mkdir()
            shutil.copy(VERIFY, repo / "scripts/verify.py")
            subprocess.run(["python3", str(INSTALLER)], cwd=repo, check=True)
            (repo / "example").write_text("staged")
            subprocess.run(["git", "add", "example"], cwd=repo, check=True)
            (repo / "scripts/verify.py").write_text("raise SystemExit(99)\n")
            binary = Path(directory) / "bin"
            binary.mkdir()
            fake = binary / "devenv"
            fake.write_text("#!/bin/sh\nexit 0\n")
            fake.chmod(0o755)
            env = dict(os.environ, PATH=f"{binary}:{os.environ['PATH']}")
            result = subprocess.run([str(repo / ".git/hooks/pre-commit")], cwd=repo,
                                    env=env, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_push_requires_configured_base(self):
        with tempfile.TemporaryDirectory() as directory:
            subprocess.run(["git", "init", "-q", directory], check=True)
            result = subprocess.run(
                ["python3", str(VERIFY), "pre-push", "origin", "unused"],
                cwd=directory, input=f"refs/heads/topic {'1' * 40} refs/heads/topic {'0' * 40}\n",
                capture_output=True, text=True
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("git config", result.stderr)

    def test_deletion_is_reported_without_requiring_a_base(self):
        with tempfile.TemporaryDirectory() as directory:
            subprocess.run(["git", "init", "-q", directory], check=True)
            result = subprocess.run(
                ["python3", str(VERIFY), "pre-push", "origin", "unused"],
                cwd=directory, input=f"(delete) {'0' * 40} refs/heads/old {'1' * 40}\n",
                capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("Deletion", result.stdout)

    def test_multi_ref_push_does_not_ignore_missing_base(self):
        with tempfile.TemporaryDirectory() as directory:
            subprocess.run(["git", "init", "-q", directory], check=True)
            result = subprocess.run(
                ["python3", str(VERIFY), "pre-push", "origin", "unused"],
                cwd=directory,
                input=f"(delete) {'0' * 40} refs/heads/old {'1' * 40}\n"
                      f"refs/heads/topic {'1' * 40} refs/heads/topic {'0' * 40}\n",
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("branch.topic.verificationBase", result.stderr)

    def test_commit_checks_staged_content_not_working_tree(self):
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory) / "repo"
            repo.mkdir()
            subprocess.run(["git", "init", "-q", str(repo)], check=True)
            (repo / "example").write_text("staged")
            subprocess.run(["git", "add", "example"], cwd=repo, check=True)
            (repo / "example").write_text("unstaged")
            binary = Path(directory) / "bin"
            binary.mkdir()
            fake = binary / "devenv"
            fake.write_text('#!/bin/sh\ncat example > "$RESULT"\n')
            fake.chmod(0o755)
            result_path = Path(directory) / "result"
            env = dict(os.environ, PATH=f"{binary}:{os.environ['PATH']}", RESULT=str(result_path))
            result = subprocess.run(
                ["python3", str(VERIFY), "pre-commit"], cwd=repo,
                env=env, capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result_path.read_text(), "staged")

    def test_push_checks_pushed_commit_not_checkout(self):
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory) / "repo"
            repo.mkdir()
            def git(*args):
                return subprocess.check_output(["git", *args], cwd=repo, text=True).strip()
            git("init", "-q", "-b", "topic")
            git("config", "user.name", "Test")
            git("config", "user.email", "test@example.invalid")
            (repo / "scripts").mkdir()
            shutil.copy(ROOT / "scripts/check_pr_changed_paths.py", repo / "scripts")
            shutil.copy(VERIFY, repo / "scripts/verify.py")
            (repo / "example").write_text("base")
            git("add", ".")
            git("commit", "-qm", "base")
            git("branch", "base")
            (repo / "example").write_text("pushed")
            git("commit", "-qam", "pushed")
            pushed = git("rev-parse", "HEAD")
            (repo / "example").write_text("checkout")
            git("commit", "-qam", "checkout")
            git("config", "branch.topic.verificationBase", "refs/heads/base")
            subprocess.run(["python3", str(INSTALLER)], cwd=repo, check=True)
            (repo / "scripts/verify.py").write_text("raise SystemExit(99)\n")
            binary = Path(directory) / "bin"
            binary.mkdir()
            fake = binary / "devenv"
            fake.write_text('#!/bin/sh\ncat example > "$RESULT"\n')
            fake.chmod(0o755)
            result_path = Path(directory) / "result"
            env = dict(os.environ, PATH=f"{binary}:{os.environ['PATH']}", RESULT=str(result_path))
            result = subprocess.run(
                [str(repo / ".git/hooks/pre-push"), "origin", "unused"], cwd=repo,
                input=f"refs/heads/topic {pushed} refs/heads/topic {'0' * 40}\n",
                env=env, capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result_path.read_text(), "pushed")

    def test_multi_ref_push_checks_all_commits_when_check_reads_stdin(self):
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory) / "repo"
            repo.mkdir()

            def git(*args):
                return subprocess.check_output(["git", *args], cwd=repo, text=True).strip()

            git("init", "-q", "-b", "first")
            git("config", "user.name", "Test")
            git("config", "user.email", "test@example.invalid")
            (repo / "scripts").mkdir()
            shutil.copy(ROOT / "scripts/check_pr_changed_paths.py", repo / "scripts")
            (repo / "example").write_text("base")
            git("add", ".")
            git("commit", "-qm", "base")
            git("branch", "base")
            (repo / "example").write_text("first")
            git("commit", "-qam", "first")
            first = git("rev-parse", "HEAD")
            git("checkout", "-qb", "second")
            (repo / "example").write_text("second")
            git("commit", "-qam", "second")
            second = git("rev-parse", "HEAD")
            for branch in ("first", "second"):
                git("config", f"branch.{branch}.verificationBase", "refs/heads/base")
            subprocess.run(["python3", str(INSTALLER)], cwd=repo, check=True)

            binary = Path(directory) / "bin"
            binary.mkdir()
            fake = binary / "devenv"
            fake.write_text('#!/bin/sh\ncat >/dev/null\ncat example >> "$RESULT"\necho >> "$RESULT"\n')
            fake.chmod(0o755)
            result_path = Path(directory) / "result"
            env = dict(os.environ, PATH=f"{binary}:{os.environ['PATH']}", RESULT=str(result_path))
            prefix = f"refs/heads/first {first} refs/heads/"
            suffix = f" {'0' * 40}\n"
            first_line = prefix + "x" * (8192 - len(prefix) - len(suffix)) + suffix
            result = subprocess.run(
                [str(repo / ".git/hooks/pre-push"), "origin", "unused"], cwd=repo,
                input=first_line + f"refs/heads/second {second} refs/heads/second {'0' * 40}\n",
                env=env, capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result_path.read_text().splitlines(), ["first", "second"])


if __name__ == "__main__":
    unittest.main()
