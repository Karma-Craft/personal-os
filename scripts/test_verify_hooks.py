import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
VERIFY = ROOT / "scripts/verify.py"
ZERO = "0" * 40


class VerificationTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.example = self.repo / "example"
        self.result = self.root / "result"
        self.devenv = self.root / "devenv"
        self.env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
        self.env.update(
            GIT_CONFIG_GLOBAL=str(self.root / "gitconfig"),
            GIT_CONFIG_NOSYSTEM="1",
            PERSONAL_OS_DEVENV=str(self.devenv),
            RESULT=str(self.result),
        )
        self.git("init", "-q", "-b", "first", "--object-format=sha1")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.invalid")
        scripts = self.repo / "scripts"
        scripts.mkdir()
        shutil.copy(ROOT / "scripts/check_pr_changed_paths.py", scripts)
        shutil.copy(VERIFY, scripts)
        self.example.write_text("base")
        self.base = self.commit("base")
        self.blob = self.git("rev-parse", "HEAD:scripts/verify.py")
        self.git("branch", "base")

    def git(self, *args, check=True):
        result = subprocess.run(
            ["git", *args], cwd=self.repo, env=self.env, check=check,
            capture_output=True, text=True,
        )
        return result.stdout.strip() if check else result

    def commit(self, message):
        self.git("add", ".")
        self.git("commit", "-qm", message)
        return self.git("rev-parse", "HEAD")

    def opt_in(self, blob=None):
        # Run the actual documented config rather than duplicating the bootstrap in tests.
        guide = (ROOT / "docs/README.md").read_text()
        stanza = guide.split("```gitconfig\n", 1)[1].split("```", 1)[0]
        config = self.repo / ".git/config"
        with config.open("a") as stream:
            stream.write(stanza.replace("REVIEWED_BLOB", blob or self.blob))

    def fake_moon(self, run_command):
        self.devenv.write_text(
            '#!/bin/sh\n'
            'test "$1 $2 $3" = "shell -- moon" || exit 91\n'
            'test -z "$(cat)" || exit 92\n'
            'if [ "$4" = query ]; then\n'
            '  echo \'{"projects":[{"id":"fixture"}]}\'\n'
            '  exit 0\n'
            'fi\n'
            + run_command + '\n'
        )
        self.devenv.chmod(0o755)

    def run_push_hook(self, refs):
        stdin = self.root / "refs"
        stdin.write_text(refs)
        return self.git(
            "hook", "run", f"--to-stdin={stdin}", "pre-push", "--", "origin", "unused",
            check=False,
        )

    def verifier(self, *args):
        return subprocess.run(
            ["python3", str(VERIFY), *args], cwd=self.repo, env=self.env,
            capture_output=True, text=True, stdin=subprocess.DEVNULL,
        )

    def test_commit_uses_reviewed_blob_and_staged_tree_without_shadowing_legacy_hook(self):
        # Use an effective global hooksPath, not merely an unused .git/hooks file.
        hooks = self.root / "legacy hooks"
        hooks.mkdir()
        legacy = hooks / "pre-commit"
        script = '#!/bin/sh\nprintf legacy >> "$RESULT"\n'
        legacy.write_text(script)
        legacy.chmod(0o755)
        self.git("config", "--global", "core.hooksPath", str(hooks))
        self.opt_in()
        listed = self.git("hook", "list", "--show-scope", "pre-commit")
        self.assertIn("personal-os-verify-commit", listed)
        self.assertIn("hook from hookdir", listed)
        self.fake_moon('cat example >> "$RESULT"')

        self.example.write_text("staged")
        verifier = self.repo / "scripts/verify.py"
        verifier.write_text("raise SystemExit(99)\n")
        replacement = self.git("hash-object", "-w", "scripts/verify.py")
        self.git("replace", self.blob, replacement)
        self.git("add", ".")
        self.example.write_text("unstaged")
        result = self.git("commit", "-qm", "snapshot", check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.result.read_text(), "stagedlegacy")
        self.assertEqual(legacy.read_text(), script)
        self.assertEqual(self.git("config", "get", "core.hooksPath"), str(hooks))

    def test_missing_reviewed_blob_fails_closed(self):
        self.opt_in("1" * 40)
        result = self.git("hook", "run", "pre-commit", check=False)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("cat-file", result.stderr)

    def test_later_file_hook_can_stage_changes_outside_the_verified_snapshot(self):
        legacy = self.repo / ".git/hooks/pre-commit"
        legacy.write_text("#!/bin/sh\nprintf later > example\ngit add -- example\n")
        legacy.chmod(0o755)
        self.opt_in()
        self.fake_moon('cat example > "$RESULT"')
        self.example.write_text("staged")
        self.git("add", "example")

        self.git("commit", "-qm", "index changed by file hook")
        self.assertEqual(self.result.read_text(), "staged")
        self.assertEqual(self.git("show", "HEAD:example"), "later")

    def test_push_requires_one_base_and_skips_deletions(self):
        self.opt_in()
        deleted = f"(delete) {ZERO} refs/heads/old {self.base}\n"
        result = self.run_push_hook(deleted)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Deletion", result.stdout + result.stderr)
        first = f"refs/heads/first {self.base} refs/heads/first {ZERO}\n"
        result = self.run_push_hook(deleted + first)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("branch.first.verificationBase", result.stderr)
        for name in ("base", "first"):
            self.git("config", "--add", "branch.first.verificationBase", f"refs/heads/{name}")
        result = self.run_push_hook(first)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Configure exactly one branch.first.verificationBase", result.stderr)

    def test_native_push_checks_each_exact_oid_against_its_own_base(self):
        self.example.write_text("first")
        first = self.commit("first")
        self.git("switch", "-qc", "second-base", "base")
        for index in range(31):
            (self.repo / f"base-file-{index}").touch()
        self.commit("second base")
        self.git("switch", "-qc", "second")
        self.example.write_text("second")
        second = self.commit("second")
        self.example.write_text("other checkout")
        other = self.commit("not the pushed commit")
        # The named local branches and working tree need not match the advertised OIDs.
        self.git("branch", "-f", "first", other)
        self.git("replace", second, other)
        self.git("config", "branch.first.verificationBase", "refs/heads/base")
        self.git("config", "branch.second.verificationBase", "refs/heads/second-base")
        self.opt_in()
        self.fake_moon('cat example >> "$RESULT"\necho >> "$RESULT"')
        legacy_input = self.root / "legacy-input"
        legacy = self.repo / ".git/hooks/pre-push"
        legacy.write_text(f'#!/bin/sh\ncat > "{legacy_input}"\n')
        legacy.chmod(0o755)
        prefix = f"refs/heads/first {first} refs/heads/"
        suffix = f" {ZERO}\n"
        refs = prefix + "x" * (8192 - len(prefix) - len(suffix)) + suffix
        refs += f"refs/heads/second {second} refs/heads/second {ZERO}\n"

        result = self.run_push_hook(refs)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.result.read_text().splitlines(), ["first", "second"])
        self.assertEqual(legacy_input.read_text(), refs)

        self.git("config", "branch.second.verificationBase", "refs/heads/base")
        result = self.run_push_hook(refs)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("32", result.stdout + result.stderr)

    def test_native_branch_push_with_follow_tags_requires_branch_only_opt_out(self):
        self.git("tag", "-am", "release", "release")
        remote = self.root / "remote.git"
        self.git("init", "-q", "--bare", "--object-format=sha1", str(remote))
        self.git("config", "branch.first.verificationBase", "refs/heads/base")
        self.git("config", "push.followTags", "true")
        self.opt_in()
        self.fake_moon('cat example >> "$RESULT"')

        result = self.git("push", str(remote), "first", check=False)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Tag pushes are not supported", result.stderr)
        self.assertIn("git push --no-follow-tags", result.stderr)
        self.assertFalse(self.result.exists())
        self.assertEqual(self.git("-C", str(remote), "for-each-ref"), "")

        self.git("push", "--no-follow-tags", str(remote), "first")
        self.assertEqual(self.result.read_text(), "base")
        self.assertEqual(self.git("-C", str(remote), "for-each-ref", "--format=%(refname)"),
                         "refs/heads/first")

    def test_push_rejects_explicit_tag_source_destination_and_deletion(self):
        self.git("tag", "release")
        self.opt_in()
        for local_ref, local_sha, remote_ref, remote_sha in (
            ("refs/tags/release", self.base, "refs/heads/other", ZERO),
            ("refs/heads/first", self.base, "refs/tags/release", ZERO),
            ("(delete)", ZERO, "refs/tags/release", self.base),
        ):
            with self.subTest(local_ref=local_ref, remote_ref=remote_ref):
                result = self.run_push_hook(f"{local_ref} {local_sha} {remote_ref} {remote_sha}\n")
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Tag pushes are not supported", result.stderr)
                self.assertIn("git push --no-follow-tags", result.stderr)

    def test_each_project_needs_every_task_required_by_the_check(self):
        (self.repo / ".moon").mkdir()
        (self.repo / ".moon/workspace.yml").write_text("projects: ['apps/*/moon.yml']\n")
        tasks = ("format", "lint", "test")

        def configure(project, names):
            source = self.repo / "apps" / project
            source.mkdir(parents=True, exist_ok=True)
            (source / project).touch()
            (source / "moon.yml").write_text(
                "tasks:\n" + "".join(f"  {task}:\n    command: 'test -f {project}'\n" for task in names)
            )
            self.git("add", ".")

        configure("complete", tasks)
        base = self.commit("complete project")
        # Use the actual Moon scheduler, without provisioning the synthetic repo.
        self.devenv.write_text('#!/bin/sh\nshift 2\nexec "$@"\n')
        self.devenv.chmod(0o755)

        for missing in tasks:
            with self.subTest(missing=missing):
                configure("partial", [task for task in tasks if task != missing])
                staged = self.verifier("pre-commit")
                if missing == "format":
                    self.assertNotEqual(staged.returncode, 0, staged.stdout)
                    self.assertIn("Unknown task format for project partial", staged.stderr)
                else:
                    self.assertEqual(staged.returncode, 0, staged.stderr)
                result = self.verifier("ci", base, self.commit(f"missing {missing}"))
                self.assertNotEqual(result.returncode, 0, result.stdout)
                self.assertIn(f"Unknown task {missing} for project partial", result.stderr)

        configure("partial", tasks)
        result = self.verifier("ci", base, self.commit("complete"))
        self.assertEqual(result.returncode, 0, result.stderr)
        for project in ("complete", "partial"):
            for task in tasks:
                self.assertIn(f"{project}:{task}", result.stdout)


if __name__ == "__main__":
    unittest.main()
