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


    def test_comment_opener_in_code_does_not_hide_links(self):
        result = self.check({"a.md": "`<!--` opens\n[x](gone.md)\n<!-- real -->\n"})
        self.assertBroken(result, "a.md:2", "gone.md")

    def test_inline_triple_backticks_do_not_open_a_fence(self):
        result = self.check({"a.md": "```sh``` is the tag\n[x](gone.md)\n"})
        self.assertBroken(result, "gone.md")

    def test_unclosed_fence_fails(self):
        result = self.check({"a.md": "    ```\n\n[x](gone.md)\n"})
        self.assertBroken(result, "a.md:1", "unclosed code fence")

    def test_every_title_style_is_checked(self):
        result = self.check({"a.md": "[x](one.md 'T')\n[y](two.md (T))\n"})
        self.assertBroken(result, "one.md", "two.md")

    def test_indented_inline_backticks_do_not_open_a_fence(self):
        result = self.check({"a.md": "  ```sh``` is the tag\n[x](gone.md)\n"})
        self.assertBroken(result, "gone.md")
        self.assertNotIn("unclosed", result.stderr)

    def test_protocol_relative_links_are_external(self):
        result = self.check({"a.md": "[x](//x.invalid/y)\n"})
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_line_number_counts_a_leading_blank_line(self):
        self.assertBroken(self.check({"a.md": "\n[x](gone.md)\n"}), "a.md:2")

    def test_git_failure_is_not_a_pass(self):
        self.check({"a.md": "[x](gone.md)\n"})
        (self.repo / ".git" / "index").write_bytes(b"not an index")
        self.assertNotEqual(self.run_in_repo(sys.executable, "-I", str(SCRIPT)).returncode, 0)

    def test_only_markdown_is_checked(self):
        result = self.check({"a.py": "# [x](gone.md)\n"})
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
