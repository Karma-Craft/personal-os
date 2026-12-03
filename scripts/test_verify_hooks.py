import subprocess
import tempfile
import unittest
import os
import shutil
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
INSTALLER = ROOT / "scripts/install_hooks.py"
VERIFY = ROOT / "scripts/verify.py"


def write_fake_devenv(path, run_command):
    path.write_text(
        '#!/bin/sh\n'
        'if [ "$4" = query ]; then\n'
        '  echo \'{"projects":[{"id":"fixture"}]}\'\n'
        '  exit 0\n'
        'fi\n'
        + run_command + '\n'
    )
    path.chmod(0o755)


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
            write_fake_devenv(fake, "exit 0")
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
            write_fake_devenv(fake, 'cat example > "$RESULT"')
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
            write_fake_devenv(fake, 'cat example > "$RESULT"')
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
            write_fake_devenv(fake, 'cat >/dev/null\ncat example >> "$RESULT"\necho >> "$RESULT"')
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

    def test_each_project_needs_every_task_required_by_the_check(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            repo = root / "repo"
            repo.mkdir()

            def git(*args):
                return subprocess.check_output(["git", *args], cwd=repo, text=True).strip()

            git("init", "-q", "-b", "fixtures")
            git("config", "user.name", "Test")
            git("config", "user.email", "test@example.invalid")
            (repo / ".moon").mkdir()
            (repo / ".moon/workspace.yml").write_text("projects: ['apps/*/moon.yml']\n")
            (repo / "scripts").mkdir()
            shutil.copy(ROOT / "scripts/check_pr_changed_paths.py", repo / "scripts")
            for project in ("complete", "partial"):
                source = repo / "apps" / project
                source.mkdir(parents=True)
                (source / project).touch()
            tasks = ("format", "lint", "test")

            def configure(project, names):
                (repo / f"apps/{project}/moon.yml").write_text(
                    "tasks:\n" + "".join(
                        f"  {task}:\n    command: 'test -f {project}'\n" for task in names
                    )
                )
                git("add", ".")

            configure("complete", tasks)
            git("commit", "-qm", "base")
            base = git("rev-parse", "HEAD")

            # Keep the real Moon scheduler; only bypass provisioning for this synthetic repo.
            binary = root / "bin"
            binary.mkdir()
            fake = binary / "devenv"
            fake.write_text('#!/bin/sh\nshift 2\nexec "$@"\n')
            fake.chmod(0o755)
            env = dict(os.environ, PATH=f"{binary}:{os.environ['PATH']}")

            for missing in tasks:
                with self.subTest(missing=missing):
                    configure("partial", [task for task in tasks if task != missing])
                    staged = subprocess.run(
                        ["python3", str(VERIFY), "pre-commit"], cwd=repo, env=env,
                        capture_output=True, text=True,
                    )
                    if missing == "format":
                        self.assertNotEqual(staged.returncode, 0, staged.stdout)
                        self.assertIn("Unknown task format for project partial", staged.stderr)
                    else:
                        self.assertEqual(staged.returncode, 0, staged.stderr)
                    git("commit", "-qm", f"missing {missing}")
                    head = git("rev-parse", "HEAD")
                    result = subprocess.run(
                        ["python3", str(VERIFY), "ci", base, head], cwd=repo, env=env,
                        capture_output=True, text=True,
                    )
                    self.assertNotEqual(result.returncode, 0, result.stdout)
                    self.assertIn(f"Unknown task {missing} for project partial", result.stderr)

            configure("partial", tasks)
            git("commit", "-qm", "complete")
            result = subprocess.run(
                ["python3", str(VERIFY), "ci", base, git("rev-parse", "HEAD")],
                cwd=repo, env=env, capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            for project in ("complete", "partial"):
                for task in tasks:
                    self.assertIn(f"{project}:{task}", result.stdout)


if __name__ == "__main__":
    unittest.main()
