import os
from pathlib import Path
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("check_pr_changed_paths.py")


class ChangedPathsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.com")
        self.git("config", "user.name", "Test")
        self.write(b"seed", b"seed")
        self.base = self.commit()

    def git(self, *args):
        return subprocess.run(
            ["git", *args], cwd=self.repo, check=True, stdout=subprocess.PIPE
        ).stdout.decode().strip()

    def write(self, path, contents=b"content"):
        os.makedirs(os.path.dirname(os.fsencode(self.repo) + b"/" + path), exist_ok=True)
        with open(os.fsencode(self.repo) + b"/" + path, "wb") as f:
            f.write(contents)

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-qm", "test")
        return self.git("rev-parse", "HEAD")

    def check(self, base, head):
        return subprocess.run(
            ["python3", str(SCRIPT), base, head],
            cwd=self.repo,
            capture_output=True,
        )

    def test_thirty_passes_thirty_one_fails_across_repository(self):
        for i in range(30):
            prefix = ("", "apps/example/", "libs/example/")[i % 3]
            self.write(f"{prefix}file-{i}".encode())
        head = self.commit()
        result = self.check(self.base, head)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(b"30 unique paths (limit: 30)", result.stdout)
        self.write(b"one-more")
        head = self.commit()
        result = self.check(self.base, head)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn(b"31 unique paths (limit: 30)", result.stdout)

    def test_mixed_changes_and_rename_count_both_paths(self):
        self.write(b"delete")
        self.write(b"rename")
        base = self.commit()
        os.unlink(self.repo / "delete")
        os.rename(self.repo / "rename", self.repo / "renamed")
        self.write(b"seed", b"modified")
        for i in range(26):
            self.write(f"new-{i}".encode())
        head = self.commit()  # 26 additions + deletion + modification + two rename paths
        self.assertEqual(self.check(base, head).returncode, 0)
        self.write(b"extra")
        self.assertEqual(self.check(base, self.commit()).returncode, 1)

    def test_unusual_and_non_utf8_names(self):
        for i in range(29):
            self.write(f"file-{i}".encode())
        self.git("add", "-A")
        blob = self.git("hash-object", "-w", "--stdin")

        def add_index_path(path):
            subprocess.run(
                ["git", "update-index", "-z", "--index-info"],
                cwd=self.repo,
                input=b"100644 " + blob.encode() + b"\t" + path + b"\0",
                check=True,
            )

        def index_commit():
            tree = self.git("write-tree")
            return self.git("commit-tree", tree, "-p", self.base, "-m", "index")

        add_index_path(b"space \tnewline\n\xff")
        self.assertEqual(self.check(self.base, index_commit()).returncode, 0)
        add_index_path(b"another\nname")
        self.assertEqual(self.check(self.base, index_commit()).returncode, 1)

    def test_uses_merge_base_not_base_tip(self):
        self.write(b"head-change")
        head = self.commit()
        self.git("checkout", "-q", "--detach", self.base)
        for i in range(31):
            self.write(f"base-{i}".encode())
        base_tip = self.commit()
        self.assertEqual(self.check(base_tip, head).returncode, 0)

    def test_ignored_submodule_gitlink_counts(self):
        with tempfile.TemporaryDirectory() as directory:
            subprocess.run(["git", "init", "-q", directory], check=True)
            subprocess.run(
                ["git", "-C", directory, "config", "user.email", "test@example.com"],
                check=True,
            )
            subprocess.run(["git", "-C", directory, "config", "user.name", "Test"], check=True)
            subprocess.run(
                ["git", "-C", directory, "commit", "--allow-empty", "-qm", "first"],
                check=True,
            )
            self.git(
                "-c", "protocol.file.allow=always", "submodule", "add", "-q",
                directory, "sub",
            )
            self.git("config", "-f", ".gitmodules", "submodule.sub.ignore", "all")
            base = self.commit()
            subprocess.run(
                [
                    "git", "-C", str(self.repo / "sub"), "-c", "user.name=Test",
                    "-c", "user.email=test@example.com", "commit", "--allow-empty",
                    "-qm", "second",
                ],
                check=True,
            )
            self.git("add", "-f", "sub")
            for i in range(30):
                self.write(f"file-{i}".encode())
            head = self.commit()
            result = self.check(base, head)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            self.assertIn(b"31 unique paths", result.stdout)

    def test_missing_refs_fail_closed(self):
        self.assertNotEqual(self.check("missing-base", self.base).returncode, 0)
        self.assertNotEqual(self.check(self.base, "missing-head").returncode, 0)

    def test_unrelated_history_fails_closed(self):
        self.git("checkout", "-q", "--orphan", "unrelated")
        self.git("rm", "-q", "-rf", ".")
        self.write(b"other")
        self.assertNotEqual(self.check(self.base, self.commit()).returncode, 0)

    def test_shallow_history_fails_closed(self):
        self.write(b"head-change")
        head = self.commit()
        with tempfile.TemporaryDirectory() as directory:
            subprocess.run(
                ["git", "clone", "-q", "--depth=1", self.repo.as_uri(), directory],
                check=True,
            )
            result = subprocess.run(
                ["python3", str(SCRIPT), head, head],
                cwd=directory,
                capture_output=True,
            )
            self.assertNotEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
