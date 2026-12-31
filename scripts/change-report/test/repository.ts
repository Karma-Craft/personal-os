// A throwaway repository with invented code, and the report on its changes.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as Path from "node:path";
import { inject, test } from "vitest";
import { changeReport } from "../change-report.ts";

export type Files = Record<string, string | null>;

/** A Python project whose tests import its modules. */
export const python: Files = {
  ".moon/workspace.yml": "projects: ['apps/*']\n",
  "apps/shop/moon.yml": `
tasks:
  test:
    command: 'python3 -m unittest discover'
  coverage:
    script: 'coverage run --data-file=.cache/data -m unittest discover && coverage lcov --data-file=.cache/data -o .cache/coverage/lcov.info'
`,
  "apps/shop/test_smoke.py": `
import unittest

class Smoke(unittest.TestCase):
    def test_arithmetic(self):
        self.assertEqual(1 + 1, 2)
`,
};

// Under a Git hook, GIT_DIR would point these commands at the real repository.
// Under Mutator, MUTANT_FILE would make `hangingTest` hang during the Checks.
const clean = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^(GIT_|MOON_|MUTANT_|VITEST|NODE_)/.test(name)),
);

export class Repository {
  // The real path, because macOS's temporary folder is behind a symlink.
  readonly scratch = realpathSync(mkdtempSync(Path.join(tmpdir(), "change-report-test-")));
  readonly root = Path.join(this.scratch, "repo");
  readonly env: NodeJS.ProcessEnv;

  /** `main` holds `files`; the branch checked out starts there. */
  constructor(files: Files) {
    mkdirSync(Path.join(this.scratch, "tmp"));
    mkdirSync(this.root);
    this.env = {
      ...clean,
      PATH: inject("toolsPath"),
      // Anything the report leaves behind shows up here.
      TMPDIR: Path.join(this.scratch, "tmp"),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    };
    this.git("init", "--quiet", "--initial-branch=main");
    this.git("config", "core.hooksPath", "/dev/null");
    this.git("config", "user.name", "Test");
    this.git("config", "user.email", "test@example.invalid");
    this.commit(files);
    this.git("update-ref", "refs/remotes/origin/main", "HEAD");
    this.git("switch", "--quiet", "--create", "change");
  }

  git(...args: string[]): string {
    return execFileSync("git", args, { cwd: this.root, env: this.env, encoding: "utf8" }).trim();
  }

  write(files: Files): void {
    for (const [name, text] of Object.entries(files)) {
      const path = Path.join(this.root, name);
      if (text === null) rmSync(path);
      else {
        mkdirSync(Path.dirname(path), { recursive: true });
        writeFileSync(path, text);
      }
    }
  }

  commit(files: Files): string {
    this.write(files);
    this.git("add", "--all");
    this.git("commit", "--quiet", "--allow-empty", "--message", "snapshot");
    return this.git("rev-parse", "HEAD");
  }

  /** Puts a shell script before the real `name` on PATH. */
  stub(name: string, script: string): void {
    const bin = Path.join(this.scratch, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(Path.join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    if (!this.env.PATH!.startsWith(bin)) this.env.PATH = `${bin}:${this.env.PATH}`;
  }

  /** Exists once a test from `hangingTest` runs. */
  get hanging(): string {
    return Path.join(this.scratch, "hanging");
  }

  /** A Python test that hangs, with several child processes, if `variable` is set. */
  hangingTest(variable: string): string {
    return `import os, pathlib, subprocess, sys, unittest

# The path only makes the process recognizable to \`leftovers\`.
NAP = [sys.executable, "-c", "import time; time.sleep(97)", "${this.scratch}"]

class Hanging(unittest.TestCase):
    def test_hangs(self):
        if "${variable}" in os.environ:
            subprocess.Popen(NAP, start_new_session=True)
            # Its parent ends at once, so only its process group leads to it.
            subprocess.run(["sh", "-c", '"$@" &', "sh", *NAP])
            pathlib.Path("${this.hanging}").touch()
            subprocess.run(NAP)
`;
  }

  /** The files and processes that the report left behind. */
  leftovers(): string[] {
    const processes = execFileSync("ps", ["-A", "-o", "args="], { encoding: "utf8" });
    return [
      ...readdirSync(this.env.TMPDIR!),
      ...processes.split("\n").filter((args) => args.includes(this.scratch)),
    ];
  }

  /** Runs the report in this process, and returns its exit code and output. */
  async report(
    options: { root?: string; base?: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal } = {},
  ) {
    const lines: string[] = [];
    const code = await changeReport({
      root: options.root ?? this.root,
      base: options.base,
      env: { ...this.env, ...options.env },
      signal: options.signal ?? new AbortController().signal,
      print: (text) => lines.push(text),
    });
    return { code, output: lines.join("\n") };
  }
}

/** `it`, with a function that makes throwaway repositories. */
// oxlint-disable-next-line no-empty-pattern -- Vitest requires a pattern here
export const it = test.extend("repository", async ({}, { onCleanup }) => {
  const made: Repository[] = [];
  onCleanup(() => {
    for (const { scratch } of made) rmSync(scratch, { recursive: true, force: true });
  });
  return (files: Files) => {
    const repository = new Repository(files);
    made.push(repository);
    return repository;
  };
});
