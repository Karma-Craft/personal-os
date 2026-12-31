import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "check_links.py"


class CheckLinksTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.repo = Path(temporary.name)
        # Under a Git hook, inherited GIT_* would point at the real repository.
        inherited = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env = {**inherited, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}
        self.run_in_repo("git", "init", "--quiet")

    def run_in_repo(self, *command):
        return subprocess.run(command, cwd=self.repo, env=self.env, capture_output=True, text=True)

    def check(self, files, untracked=None):
        for name, text in {**files, **(untracked or {})}.items():
            path = self.repo / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        self.run_in_repo("git", "add", "--", *files)
        return self.run_in_repo(sys.executable, "-I", str(SCRIPT))

    def assertBroken(self, result, *targets):
        self.assertEqual(result.returncode, 1, result.stderr)
        for target in targets:
            self.assertIn(target, result.stderr)

    def test_valid_links_pass(self):
        result = self.check(
            {
                "docs/a.md": "[b](b.md) [h](b.md#the-code-part-2) [dup](b.md#again-1)\n"
                "[dir](../src) [root](/docs/b.md) [self](#here) [web](https://x.invalid/#no)\n"
                "[ref]: <b.md>\n\n## Here\n",
                "docs/b.md": "## The `code` part, 2\n## Again\n## Again\n",
                "src/x.txt": "x\n",
            }
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_missing_file_and_anchor_fail(self):
        result = self.check({"a.md": "[x](gone.md)\n[y](b.md#nope)\n[ref]: lost.md\n", "b.md": "# B\n"})
        self.assertBroken(result, "a.md:1", "gone.md", "a.md:2", "b.md#nope", "lost.md")

    def test_untracked_target_fails(self):
        result = self.check({"a.md": "[x](new.md)\n"}, untracked={"new.md": "# New\n"})
        self.assertBroken(result, "new.md")

    def test_code_and_comments_are_not_links(self):
        result = self.check(
            {
                "a.md": "`[x](gone.md)` and ``[y](gone.md)``\n\n<!-- [z](gone.md) -->\n\n"
                "````md\n```\n[w](gone.md)\n```\n````\n\n- item\n\n  ```\n  [v](gone.md)\n  ```\n"
            }
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_heading_inside_a_fence_is_not_an_anchor(self):
        result = self.check({"a.md": "[x](#fenced)\n\n```\n## Fenced\n```\n"})
        self.assertBroken(result, "#fenced")


if __name__ == "__main__":
    unittest.main()
