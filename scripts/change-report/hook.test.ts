// Pushes to a local bare repository, through the real scripts/hook.sh.
import { spawn } from "node:child_process";
import { cpSync, existsSync, globSync, mkdirSync, writeFileSync } from "node:fs";
import * as Path from "node:path";
import { describe } from "vitest";
import { it, python, type Repository } from "./test/repository.ts";

const weak = {
  "apps/shop/age.py": "def adult(age):\n    return age >= 18\n",
  "apps/shop/test_age.py": `import unittest
from age import adult

class Age(unittest.TestCase):
    def test_adults(self):
        self.assertTrue(adult(30))
        self.assertFalse(adult(3))
`,
};

function withHook(repo: Repository): void {
  const scripts = Path.join(import.meta.dirname, "..");
  const copied = [
    "hook.sh",
    "check_links.py",
    "change-report.sh",
    ...globSync("change-report/*", { cwd: scripts }),
  ];
  for (const name of copied.filter(
    (path) => /\.(ts|sh|py)$/.test(path) && !/\.test\./.test(path),
  )) {
    cpSync(Path.join(scripts, name), Path.join(repo.root, "scripts", name));
  }
  repo.commit({ ".gitignore": ".cache/\n.moon/cache/\n__pycache__/\n" });
  repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
  repo.git("init", "--quiet", "--bare", `${repo.scratch}/remote.git`);
  const hooks = Path.join(repo.scratch, "hooks");
  repo.git("config", "core.hooksPath", hooks);
  mkdirSync(hooks);
  // As Moon generates it, with a path relative to the worktree pushed from.
  const hook = "#!/bin/sh\nexec bash scripts/hook.sh pre-push\n";
  writeFileSync(Path.join(hooks, "pre-push"), hook, { mode: 0o755 });
  repo.env.DEVENV_ROOT = repo.root;
}

/** `git push`, and whether the remote then has the branch. */
async function push(repo: Repository, options: { cwd?: string; interruptWhen?: string } = {}) {
  const git = spawn("git", ["push", `${repo.scratch}/remote.git`, "HEAD:refs/heads/change"], {
    cwd: options.cwd ?? repo.root,
    env: repo.env,
    detached: true,
  });
  let output = "";
  for (const stream of [git.stdout, git.stderr]) stream.on("data", (text) => (output += text));
  const poll = setInterval(() => {
    // Ctrl-C signals the whole foreground process group.
    if (options.interruptWhen && existsSync(options.interruptWhen)) {
      clearInterval(poll);
      process.kill(-git.pid!, "SIGINT");
    }
  }, 20);
  await new Promise((resolve) => git.on("close", resolve));
  clearInterval(poll);
  const pushed = existsSync(`${repo.scratch}/remote.git/refs/heads/change`);
  return { output, pushed };
}

describe("git push", () => {
  it("shows the findings after the Checks, and pushes", async ({ repository, expect }) => {
    const repo = repository(python);
    withHook(repo);
    repo.commit(weak);
    const { output, pushed } = await push(repo);
    expect(output).toContain("apps/shop/age.py:2:16  adult: `>=` changed to `>`");
    expect(output.indexOf("Change report")).toBeGreaterThan(output.indexOf("shop:test"));
    expect(pushed).toBe(true);
  });

  it("does not start the report when a Check fails", async ({ repository, expect }) => {
    const repo = repository(python);
    withHook(repo);
    repo.commit({ ...weak, "apps/shop/test_age.py": "raise SystemExit(1)\n" });
    const { output, pushed } = await push(repo);
    expect(output).not.toContain("Change report");
    expect(pushed).toBe(false);
  });

  it("stops on a broken Markdown link", async ({ repository, expect }) => {
    const repo = repository(python);
    withHook(repo);
    repo.commit({ "apps/shop/README.md": "[gone](gone.md)\n" });
    const { output, pushed } = await push(repo);
    expect(output).toContain("no tracked file at gone.md");
    expect(pushed).toBe(false);
  });

  it("stops when the report could not run", async ({ repository, expect }) => {
    const repo = repository(python);
    withHook(repo);
    repo.commit(weak);
    repo.stub("dryer", "exit 1");
    const { output, pushed } = await push(repo);
    expect(output).toContain("Change report FAILED");
    expect(output).toContain("CHANGE_REPORT_SECONDS=0 git push");
    expect(pushed).toBe(false);
  });

  it("works from a linked worktree", async ({ repository, expect }) => {
    const repo = repository(python);
    withHook(repo);
    repo.commit(weak);
    repo.git("switch", "--quiet", "main");
    const linked = Path.join(repo.scratch, "linked");
    repo.git("worktree", "add", "--quiet", linked, "change");
    const { output, pushed } = await push(repo, { cwd: linked });
    expect(output).toContain("apps/shop/age.py:2");
    expect(existsSync(Path.join(linked, ".cache/change-reports"))).toBe(true);
    expect(existsSync(Path.join(repo.root, ".cache/change-reports"))).toBe(false);
    expect(pushed).toBe(true);
  });

  it("leaves nothing behind after Ctrl-C", async ({ repository, expect }) => {
    const repo = repository(python);
    withHook(repo);
    repo.commit({
      ...weak,
      "apps/shop/test_hanging.py": repo.hangingTest("MUTANT_FILE"),
    });
    const { pushed } = await push(repo, { interruptWhen: repo.hanging });
    expect(pushed).toBe(false);
    // Git ends at once; the report needs a moment to clean up.
    await expect.poll(() => repo.leftovers(), { timeout: 60_000 }).toEqual([]);
  });
});
