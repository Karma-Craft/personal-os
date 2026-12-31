import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { symlinkSync } from "node:fs";
import * as Path from "node:path";
import { describe } from "vitest";
import { type Files, it, python, type Repository } from "./test/repository.ts";

// `>` could become `>=` without a test noticing: none tries 100.
const discount = `def discount(total):
    if total > 100:
        return total - 10
    return total
`;
const discountTests = `import unittest
from discount import discount

class Discount(unittest.TestCase):
    def test_large_and_small_orders(self):
        self.assertEqual(discount(200), 190)
        self.assertEqual(discount(50), 50)
`;

// Two functions with the same structure and different names.
const addPaid = `def add_paid(orders):
    total = 0
    for order in orders:
        if order > 0:
            total += order * 2
    return total
`;
const sumPositive = addPaid
  .replace("add_paid", "sum_positive")
  .replaceAll("order", "amount")
  .replaceAll("total", "result");

/** A file of this repository, to test with the tasks its own projects use. */
const ours = (path: string) => readFileSync(Path.join(import.meta.dirname, "../..", path), "utf8");
const runs = (repo: Repository, commit: string) => {
  const folder = Path.join(repo.root, ".cache/change-reports", commit);
  return readdirSync(folder)
    .toSorted()
    .map((run) => Path.join(folder, run));
};
const saved = (repo: Repository, commit: string) => runs(repo, commit).at(-1)!;

describe("findings", () => {
  it("shows a change that no test notices, with its file and line", async ({
    repository,
    expect,
  }) => {
    const repo = repository(python);
    repo.commit({
      "apps/shop/discount.py": discount,
      "apps/shop/test_discount.py": discountTests,
    });
    const { code, output } = await repo.report();
    expect(output).toContain("apps/shop/discount.py:2:14  discount: `>` changed to `>=`");
    expect(output).not.toContain("discount.py:3");
    expect(code).toBe(0);
  });

  it("runs the changed code when a test finds it by its real path", async ({
    repository,
    expect,
  }) => {
    const repo = repository(python);
    repo.commit({
      "apps/shop/tool.py": `import sys

def main():
    if len(sys.argv) > 2:
        return "many"
    return "few"

print(main())
`,
      // As scripts/tests/test_review_evidence.py does. Mutator tests a change in
      // a tree of symlinks, where this path leads back to the original file.
      "apps/shop/test_tool.py": `import pathlib, subprocess, sys, unittest

TOOL = pathlib.Path(__file__).resolve().parent / "tool.py"

class Tool(unittest.TestCase):
    def run_tool(self, *args):
        return subprocess.check_output([sys.executable, TOOL, *args], text=True).strip()

    def test_counts_arguments(self):
        self.assertEqual(self.run_tool("a"), "few")
        self.assertEqual(self.run_tool("a", "b"), "many")
`,
      "apps/shop/.coveragerc": "[run]\npatch = subprocess\nparallel = true\n",
      "apps/shop/moon.yml": `
tasks:
  test:
    command: 'python3 -m unittest discover'
  coverage:
    script: 'coverage run -m unittest discover && coverage combine && coverage lcov -o .cache/coverage/lcov.info'
`,
    });
    const { output } = await repo.report();
    // The tests notice every change to \`main\`.
    expect(output).toContain("no findings in 1 changed function.");
  });

  it("shows nothing about functions that did not change", async ({ repository, expect }) => {
    const repo = repository({
      ...python,
      "apps/shop/discount.py": discount,
      "apps/shop/test_discount.py": discountTests,
    });
    repo.commit({
      "apps/shop/discount.py": `${discount}\ndef double(total):\n    return total + total\n`,
      "apps/shop/test_double.py": `import unittest
from discount import double

class Double(unittest.TestCase):
    def test_doubles(self):
        self.assertEqual(double(4), 8)
`,
    });
    const { output } = await repo.report();
    expect(output).toContain("no findings in 1 changed function.");
  });

  it.for([
    ["the last line of the first", "a > 1", "a > 10", "several.py:1  first:"],
    ["the first line of the second", "second(a)", "second(a, b=0)", "several.py:3  second:"],
  ])(
    "tells adjacent functions apart: %s changed",
    async ([, from, to, one], { repository, expect }) => {
      const code =
        "def first(a):\n    return a > 1\ndef second(a):\n    return a > 2\ndef third(a):\n    return a > 3\n";
      const repo = repository({ ...python, "apps/shop/several.py": code });
      repo.commit({ "apps/shop/several.py": code.replace(from, to) });
      const { output } = await repo.report();
      expect(output.match(/several\.py:.*?:/g)).toEqual([one]);
    },
  );

  it("gives the column, also past the first lines", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({ ...weakTests, "apps/shop/discount.py": `\n\n\n${discount}` });
    expect((await repo.report()).output).toContain("discount.py:5:14  discount: `>`");
  });

  it("counts no function when a line between two goes", async ({ repository, expect }) => {
    const [first, second] = [
      "def first(a):\n    return a > 1\n",
      "def second(a):\n    return a > 2\n",
    ];
    const repo = repository({ ...python, "apps/shop/several.py": `${first}\n${second}` });
    repo.commit({ "apps/shop/several.py": first + second });
    expect((await repo.report()).output).toContain("no findings in 0 changed functions");
  });

  it("lists the worst first, and at most ten of each tool", async ({ repository, expect }) => {
    const repo = repository(python);
    const simple = Array.from(
      { length: 10 },
      (_, index) => `def f${index}(a):\n    return a > 1\n`,
    );
    const commit = repo.commit({
      "apps/shop/many.py": `${simple.join("")}def worst(a):\n    return a > 1 or a < -1\n`,
    });
    const { output } = await repo.report();
    const listed = [...output.matchAll(/many\.py:\d+  (\w+): \d of/g)].map(([, name]) => name);
    expect(listed).toEqual(["worst", "f0", "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8"]);
    expect(output).toContain("... and 1 more");
    const summary = readFileSync(Path.join(saved(repo, commit), "summary.txt"), "utf8");
    expect(summary).toContain("f9:");
    expect(summary).not.toContain(" more");
  });

  it("counts complexity 5 without tests as complex", async ({ repository, expect }) => {
    const repo = repository(python);
    const ifs = [1, 2, 3, 4].map((n) => `    if size == ${n}:\n        return "${n}"\n`);
    repo.commit({ "apps/shop/label.py": `def label(size):\n${ifs.join("")}    return ""\n` });
    // Uncovered, the CRAP score is 5 * 5 + 5, and 30 is the usual limit.
    expect((await repo.report()).output).toContain("label: complexity 5, 0% covered, score 30");
  });

  it("shows the worst of several functions with one name", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({
      "apps/shop/box.py": `class Box:
    @property
    def size(self):
        return self._size

    @size.setter
    def size(self, value):
        if value > 1 and value < 100:
            self._size = value
        elif value == 0 or value == 5:
            self._size = 1
        elif value == -1:
            self._size = 2
`,
    });
    // The setter: three ifs, an `and` and an `or`, plus one.
    expect((await repo.report()).output).toContain("size: complexity 6, 0% covered, score 42");
  });

  it("shows a complex function that no test runs", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({
      "apps/shop/shipping.py": `def shipping(country, weight, express, gift):
    if country == "invented" and weight > 10:
        return 20
    if express or gift:
        return 15 if weight > 5 else 12
    return 5
`,
    });
    const { code, output } = await repo.report();
    // Two ifs, an `and`, an `or` and a ternary, plus one: complexity 6.
    // Uncovered, the CRAP score is 6 * 6 + 6.
    expect(output).toContain(
      "apps/shop/shipping.py:1  shipping: complexity 6, 0% covered, score 42",
    );
    expect(code).toBe(0);
  });

  it("shows a simple function that no test runs", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({ "apps/shop/discount.py": discount });
    const { output } = await repo.report();
    expect(output).toContain(
      "apps/shop/discount.py:1  discount: 2 of 2 possible changes are on lines no test runs",
    );
  });

  it("shows a new copy of old code", async ({ repository, expect }) => {
    const repo = repository({ ...python, "apps/shop/paid.py": addPaid });
    repo.commit({ "apps/shop/positive.py": `\n${sumPositive}` });
    const { code, output } = await repo.report();
    expect(output).toContain("apps/shop/positive.py:2  100% like apps/shop/paid.py:1\n");
    expect(output).toContain("Answer each finding");
    expect(code).toBe(0);
  });

  it("shows one finding for a helper copied into several test folders", async ({
    repository,
    expect,
  }) => {
    const repo = repository({ ...python, "apps/shop/tests/helper.py": addPaid });
    repo.commit({
      "apps/shop/test/helper.py": sumPositive,
      "apps/shop/tests/more/other.py": sumPositive,
    });
    const { output } = await repo.report();
    expect(output.match(/% like /g)).toHaveLength(1);
    expect(output).toContain("100% like apps/shop/tests/helper.py:1 and 1 more");
  });

  it("says when it found nothing", async ({ repository, expect }) => {
    const repo = repository({ ...python, "apps/shop/paid.py": addPaid });
    repo.commit({
      "apps/shop/discount.py": discount,
      "apps/shop/test_discount.py": discountTests.replace(
        "(50), 50)",
        "(50), 50)\n        self.assertEqual(discount(100), 100)",
      ),
    });
    const [base, head] = [repo.git("rev-parse", "main"), repo.git("rev-parse", "HEAD")];
    const { code, output } = await repo.report();
    expect(output.split("\n")).toEqual([
      "Checking 2 changed files...",
      `Change report for ${head.slice(0, 9)}, compared with ${base.slice(0, 9)}: no findings in 1 changed function.`,
      "",
      expect.stringContaining(`Full reports: .cache/change-reports/${head}/`),
    ]);
    expect(code).toBe(0);
  });
});

const weakTests: Files = {
  "apps/shop/discount.py": discount,
  "apps/shop/test_discount.py": discountTests,
};

describe("a report that could not run", () => {
  // What the real tools were seen to do: crash, or exit 0 without a report.
  const nothing = 'echo "No source files to analyze."';
  it.for([
    ["Dryer crashes", "dryer", "echo boom >&2; exit 1", "Dryer failed (exit 1)"],
    ["Dryer is killed", "dryer", "kill -9 $$", "Dryer failed"],
    ["Dryer writes nothing", "dryer", nothing, "Dryer wrote no report"],
    ["Crapper crashes", "crapper", "echo boom >&2; exit 1", "Crapper failed (exit 1)"],
    ["Crapper writes nothing", "crapper", nothing, "Crapper wrote no report"],
    ["Mutator crashes", "mutator", "echo boom >&2; exit 1", "Mutator failed (exit 1)"],
    [
      "Mutator leaves out one function",
      "mutator",
      'echo "Skipping test file $PWD/test_discount.py"',
      "Mutator wrote no report on discount",
    ],
    ["a copy can't be made", "cp", "echo boom >&2; exit 1", "Copying the commit failed: boom"],
    ["Mutator writes nothing", "mutator", nothing, "Mutator wrote no report on discount"],
  ])("fails when %s", async ([, tool, script, message], { repository, expect }) => {
    const repo = repository(python);
    repo.commit(weakTests);
    repo.stub(tool, script);
    const { code, output } = await repo.report();
    expect(output).toContain(message);
    expect(output).toContain("To fix: ");
    expect(output).toContain("Change report FAILED");
    expect(output).not.toContain("Only top-level code");
    expect(code).toBe(1);
  });

  it("fails when Mutator stops writing after it listed the functions", async ({
    repository,
    expect,
  }) => {
    const repo = repository(python);
    repo.commit(weakTests);
    const mutator = repo.env.PATH!.split(":").find((dir) => existsSync(`${dir}/mutator`));
    repo.stub(
      "mutator",
      `case "$*" in *--test-command*) exit 0;; esac; exec ${mutator}/mutator "$@"`,
    );
    const { code, output } = await repo.report();
    expect(output).toContain("Mutator wrote no full report on discount");
    expect(code).toBe(1);
  });

  it("still shows what the other tools found", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit(weakTests);
    repo.stub("dryer", "exit 1");
    const { output } = await repo.report();
    expect(output).toContain("apps/shop/discount.py:2:14  discount: `>` changed to `>=`");
  });

  it("fails when a tool is missing", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit(weakTests);
    // `devenv` answers, but its shell has no report tools either.
    repo.stub("devenv", 'shift 5; exec "$@"');
    const paths = repo.env.PATH!.split(":").filter((dir) => !existsSync(`${dir}/mutator`));
    const { code, output } = await repo.report({ env: { PATH: paths.join(":") } });
    expect(output).toContain("mutator is not installed");
    expect(output).toContain("devenv --profile reports shell -- true");
    expect(code).toBe(1);
  });

  it("fails when the tests already fail", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({
      ...weakTests,
      "apps/shop/test_discount.py": discountTests.replace("190", "1"),
    });
    const { code, output } = await repo.report();
    expect(output).toContain("The coverage task of shop fails in a clean copy of the commit");
    expect(output).toContain("AssertionError: 190 != 1");
    expect(output).toContain("moon run shop:coverage");
    expect(code).toBe(1);
  });

  it("runs them again also when they fail under Mutator", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({
      ...weakTests,
      "apps/shop/test_flaky.py": `import os, pathlib, unittest

class Flaky(unittest.TestCase):
    def test_passes_the_second_time(self):
        ran = pathlib.Path("${repo.scratch}/ran")
        first = "MUTANT_FILE" in os.environ and not ran.exists()
        if first:
            ran.touch()
        self.assertFalse(first)
`,
    });
    const { code, output } = await repo.report();
    expect(output).toContain("discount.py:2:14");
    expect(code).toBe(0);
  });

  it("fails when a change can't be put in place", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit(weakTests);
    const cp = repo.env.PATH!.split(":").find((dir) => existsSync(`${dir}/cp`));
    // The first copy in a worker's folder is Mutator's trial without a change.
    repo.stub(
      "cp",
      `case "$PWD" in */mutation-workers/*)
  mkdir "${repo.scratch}/trial" 2>/dev/null || { echo full >&2; exit 1; }
esac
exec ${cp}/cp "$@"`,
    );
    const { code, output } = await repo.report();
    expect(output).toContain("Change report FAILED");
    expect(output).toContain("A change to discount.py could not be put in place");
    expect(code).toBe(1);
  });

  it("names code in a folder that the tools skip", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({ ...weakTests, "apps/shop/build/plan.py": addPaid });
    const { code, output } = await repo.report();
    expect(output).toContain("Change report INCOMPLETE");
    expect(output).toContain("apps/shop/build/plan.py: Mutator skips folders named build");
    expect(output).toContain("discount.py:2:14");
    expect(code).toBe(0);
  });

  it("runs failing tests again, in case the machine was busy", async ({ repository, expect }) => {
    const repo = repository(python);
    const ran = Path.join(repo.scratch, "ran");
    repo.commit({
      ...weakTests,
      "apps/shop/test_flaky.py": `import pathlib, unittest

class Flaky(unittest.TestCase):
    def test_passes_the_second_time(self):
        ran = pathlib.Path("${ran}")
        first = not ran.exists()
        ran.touch()
        self.assertFalse(first)
`,
    });
    const { code, output } = await repo.report();
    expect(output).toContain("discount.py:2:14");
    expect(code).toBe(0);
  });

  it("says once that tests fail only while Mutator runs them", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({
      ...weakTests,
      "apps/shop/paid.py": addPaid,
      "apps/shop/test_paid.py": `import os, unittest
from paid import add_paid

class Paid(unittest.TestCase):
    def test_adds(self):
        self.assertEqual(add_paid([1, 2]), 6)
        self.assertNotIn("MUTANT_FILE", os.environ)
`,
    });
    const { code, output } = await repo.report();
    expect(output.match(/The test task of shop fails/g)).toHaveLength(1);
    expect(code).toBe(1);
  });

  it("runs a task with its own environment variables", async ({ repository, expect }) => {
    const repo = repository(python);
    const tasks = python["apps/shop/moon.yml"]!;
    repo.commit({
      ...weakTests,
      "apps/shop/moon.yml": tasks.replaceAll(
        /^( +)(command|script):/gm,
        "$1env: { SHOP: open }\n$&",
      ),
      "apps/shop/test_open.py": "import os\nassert os.environ['SHOP'] == 'open'\n",
    });
    const { code, output } = await repo.report();
    expect(output).toContain("discount.py:2:14");
    expect(code).toBe(0);
  });

  it("fails when the coverage task writes no coverage", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({
      ...weakTests,
      "apps/shop/moon.yml": python["apps/shop/moon.yml"]!.replace(/script: .*/, "command: 'true'"),
    });
    const { code, output } = await repo.report();
    expect(output).toContain("The coverage task of shop wrote no coverage");
    expect(code).toBe(1);
  });

  it("saves the whole output, and prints the end of it", async ({ repository, expect }) => {
    const repo = repository(python);
    const commit = repo.commit(weakTests);
    repo.stub("dryer", "seq 100 150; exit 1");
    const { output } = await repo.report();
    expect(output).toContain("| 150");
    expect(output).not.toContain("| 100");
    const summary = readFileSync(Path.join(saved(repo, commit), "summary.txt"), "utf8");
    expect(summary).toContain("| 100");
  });

  it("names a project without a coverage task, and lets the push go on", async ({
    repository,
    expect,
  }) => {
    const repo = repository(python);
    repo.commit({ ...weakTests, "apps/shop/moon.yml": "tasks: { test: { command: 'true' } }\n" });
    const { code, output } = await repo.report();
    expect(output).toContain("Change report INCOMPLETE");
    expect(output).toContain("apps/shop: add a task to apps/shop/moon.yml: coverage\n");
    expect(code).toBe(0);
  });

  it("asks the innermost project that contains the file", async ({ repository, expect }) => {
    const repo = repository({
      ...python,
      ".moon/workspace.yml": "projects: ['apps', 'apps/*']\n",
      "apps/moon.yml": "tasks: { test: { command: 'false' }, coverage: { command: 'false' } }\n",
    });
    repo.commit(weakTests);
    const { code, output } = await repo.report();
    expect(output).toContain("discount.py:2:14");
    expect(code).toBe(0);
  });

  it("names a file outside any project, and lets the push go on", async ({
    repository,
    expect,
  }) => {
    const repo = repository(python);
    repo.commit({ "loose.py": addPaid });
    const { code, output } = await repo.report();
    expect(output).toContain("Change report INCOMPLETE");
    expect(output).toContain("loose.py: in no project that .moon/workspace.yml lists");
    expect(code).toBe(0);
  });
});

describe("the time limit", () => {
  it("lets the push go on, and names what was not checked", async ({ repository, expect }) => {
    const repo = repository({ ...python, "apps/shop/paid.py": addPaid });
    repo.commit({
      ...weakTests,
      "apps/shop/positive.py": sumPositive,
      "apps/shop/test_hanging.py": repo.hangingTest("PATH"),
    });
    const started = performance.now();
    const { code, output } = await repo.report({ env: { CHANGE_REPORT_SECONDS: "12" } });
    expect(performance.now() - started).toBeLessThan(40_000);
    expect(output).toContain("Change report INCOMPLETE");
    expect(output).toContain("Not checked");
    expect(output).toContain("apps/shop: Crapper and Mutator");
    expect(output).toContain("12 seconds");
    // What finished in time is still shown.
    expect(output).toContain("100% like apps/shop/paid.py:1");
    expect(code).toBe(0);
    expect(repo.leftovers()).toEqual([]);
  });

  it("also stops Mutator, and what its tests started", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({
      ...weakTests,
      "apps/shop/test_hanging.py": repo.hangingTest("MUTANT_FILE"),
    });
    const { code, output } = await repo.report({ env: { CHANGE_REPORT_SECONDS: "12" } });
    expect(output).toContain("Change report INCOMPLETE");
    expect(output).toContain("apps/shop/discount.py: Mutator, 2 possible changes");
    expect(code).toBe(0);
    expect(repo.leftovers()).toEqual([]);
  });

  it("lets the push go on when failing tests had no time to run again", async ({
    repository,
    expect,
  }) => {
    const repo = repository(python);
    repo.commit({
      ...weakTests,
      "apps/shop/test_flaky.py": `import pathlib, time, unittest

class Flaky(unittest.TestCase):
    def test_fails_then_hangs(self):
        ran = pathlib.Path("${repo.scratch}/ran")
        if ran.exists():
            time.sleep(97)
        ran.touch()
        self.fail()
`,
    });
    const { code, output } = await repo.report({ env: { CHANGE_REPORT_SECONDS: "12" } });
    expect(output).toContain("Change report INCOMPLETE");
    expect(output).toContain("apps/shop: Crapper and Mutator");
    expect(code).toBe(0);
  });

  it("skips the report at 0, and says so", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit(weakTests);
    const { code, output } = await repo.report({ env: { CHANGE_REPORT_SECONDS: "0" } });
    expect(output).toBe("Change report SKIPPED: CHANGE_REPORT_SECONDS is 0. Nothing was checked.");
    expect(code).toBe(0);
  });

  it("accepts a limit longer than a timer can hold", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit(weakTests);
    const { output } = await repo.report({ env: { CHANGE_REPORT_SECONDS: "9999999" } });
    expect(output).toContain("discount.py:2:14");
  });

  it("refuses a limit that is not a number", async ({ repository, expect }) => {
    const repo = repository(python);
    const { code, output } = await repo.report({ env: { CHANGE_REPORT_SECONDS: "1m" } });
    expect(output).toContain('CHANGE_REPORT_SECONDS is "1m"');
    expect(code).toBe(1);
  });
});

describe("what counts as changed", () => {
  const old: Files = { ...python, ...weakTests, "apps/shop/paid.py": addPaid };

  it("ignores a pure rename and a deleted file", async ({ repository, expect }) => {
    const repo = repository(old);
    repo.git("mv", "apps/shop/discount.py", "apps/shop/reduction.py");
    repo.commit({
      "apps/shop/test_discount.py": discountTests.replace("from discount", "from reduction"),
      "apps/shop/paid.py": null,
    });
    const { code, output } = await repo.report();
    expect(output).toContain("no findings in 0 changed functions");
    expect(code).toBe(0);
  });

  it("follows a renamed file whose code changed", async ({ repository, expect }) => {
    const repo = repository(old);
    repo.git("mv", "apps/shop/discount.py", "apps/shop/reduction.py");
    repo.commit({
      "apps/shop/reduction.py": discount.replace("total - 10", "total - 5 - 5"),
      "apps/shop/test_discount.py": discountTests.replace("from discount", "from reduction"),
    });
    const { output } = await repo.report();
    expect(output).toContain("apps/shop/reduction.py:2:14  discount: `>` changed to `>=`");
  });

  it("counts a function that only lost a line", async ({ repository, expect }) => {
    const withNote = discount.replace("    if total", "    # A note.\n    if total");
    const repo = repository({ ...old, "apps/shop/discount.py": withNote });
    repo.commit({ "apps/shop/discount.py": discount });
    const { output } = await repo.report();
    expect(output).toContain("apps/shop/discount.py:2:14  discount: `>` changed to `>=`");
  });

  it("compares with where the branch left main, also after a rebase", async ({
    repository,
    expect,
  }) => {
    const repo = repository(python);
    repo.commit({ "notes.md": "mine\n" });
    repo.git("switch", "--quiet", "main");
    repo.commit(weakTests);
    repo.git("update-ref", "refs/remotes/origin/main", "main");
    repo.git("switch", "--quiet", "change");
    const before = await repo.report();
    repo.git("rebase", "--quiet", "main");
    const after = await repo.report();
    for (const { output } of [before, after]) expect(output).toContain("no TypeScript, Python or");
  });

  it("takes another base", async ({ repository, expect }) => {
    const repo = repository(python);
    const base = repo.commit(weakTests);
    repo.commit({ "notes.md": "later\n" });
    expect((await repo.report({ base })).output).toContain("no TypeScript, Python or Rust");
    expect((await repo.report()).output).toContain("discount.py:2:14");
    const wrong = await repo.report({ base: "no-such-commit" });
    expect(wrong.output).toContain('Could not run: "no-such-commit" and HEAD share no commit');
    expect(wrong.code).toBe(1);
  });

  it("reports on everything when there is no origin/main yet", async ({ repository, expect }) => {
    const repo = repository({ ...python, ...weakTests });
    repo.git("update-ref", "-d", "refs/remotes/origin/main");
    expect((await repo.report()).output).toContain("discount.py:2:14");
  });

  it("says that it can't read top-level code", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({ "apps/shop/settings.py": "limit = 100\n" });
    const { code, output } = await repo.report();
    expect(output).toContain("Only top-level code or tests changed, which Crapper and Mutator");
    expect(code).toBe(0);
  });

  it("counts a function that lost its last line", async ({ repository, expect }) => {
    const longer = `${discount}    return None\n`;
    const repo = repository({ ...old, "apps/shop/discount.py": longer });
    repo.commit({ "apps/shop/discount.py": discount });
    expect((await repo.report()).output).toContain("discount.py:2:14");
  });

  it("counts it also when a blank line went with the last line", async ({ repository, expect }) => {
    // Git puts such a deletion after the blank line that stays, past the function.
    const longer = `${discount}    # Kept.\n\n    return None\n\n${addPaid}`;
    const repo = repository({ ...old, "apps/shop/discount.py": longer });
    repo.commit({ "apps/shop/discount.py": `${discount}    # Kept.\n\n${addPaid}` });
    expect((await repo.report()).output).toContain("discount.py:2:14");
  });

  it("doesn't count the function before a deleted one", async ({ repository, expect }) => {
    const repo = repository({ ...old, "apps/shop/discount.py": discount + addPaid });
    repo.commit({ "apps/shop/discount.py": discount });
    expect((await repo.report()).output).toContain("no findings in 0 changed functions");
  });

  it("starts no tool when no supported file changed", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({ "notes.md": "words\n", "apps/shop/run.sh": "true\n" });
    for (const tool of ["moon", "dryer", "crapper", "mutator", "devenv"]) repo.stub(tool, "exit 1");
    const { code, output } = await repo.report();
    expect(output).toContain("no TypeScript, Python or Rust file was added or edited");
    expect(code).toBe(0);
  });
});

describe("the checkout", () => {
  it("reports on the commit, and leaves the working tree as it was", async ({
    repository,
    expect,
  }) => {
    const repo = repository({ ...python, ".gitignore": ".cache/\n" });
    repo.commit(weakTests);
    // Uncommitted: a fixed test, a broken file and an old coverage file.
    repo.write({
      "apps/shop/test_discount.py": "this is not Python\n",
      "apps/shop/.cache/coverage/lcov.info": "old\n",
    });
    const before = repo.git("status", "--porcelain", "--ignored");
    const { code, output } = await repo.report();
    expect(output).toContain("discount.py:2:14");
    expect(code).toBe(0);
    const added = "!! .cache/\n";
    expect(repo.git("status", "--porcelain", "--ignored").replace(added, "")).toBe(before);
    expect(readFileSync(`${repo.root}/apps/shop/.cache/coverage/lcov.info`, "utf8")).toBe("old\n");
    expect(repo.leftovers()).toEqual([]);
  });

  it("saves each commit's report in its own folder", async ({ repository, expect }) => {
    const repo = repository({ ...python, ".gitignore": ".cache/\n" });
    const first = repo.commit(weakTests);
    const { output } = await repo.report();
    expect(output).toContain(`Full reports: .cache/change-reports/${first}/`);
    expect(readdirSync(saved(repo, first), { recursive: true })).toEqual(
      expect.arrayContaining([
        "summary.txt",
        "dryer.edn",
        "apps/shop/crapper.edn",
        "apps/shop/mutator/discount.edn",
      ]),
    );
    const summary = readFileSync(Path.join(saved(repo, first), "summary.txt"), "utf8");

    const second = repo.commit({ "notes.md": "words\n" });
    repo.stub("dryer", "exit 1");
    await repo.report();
    expect(readFileSync(Path.join(saved(repo, second), "summary.txt"), "utf8")).toContain("FAILED");
    expect(readFileSync(Path.join(saved(repo, first), "summary.txt"), "utf8")).toBe(summary);
  });

  it("keeps a complete report when a later one is cut short", async ({ repository, expect }) => {
    const repo = repository({ ...python, ".gitignore": ".cache/\n" });
    const commit = repo.commit(weakTests);
    await repo.report();
    const [complete] = runs(repo, commit);
    const summary = readFileSync(`${complete}/summary.txt`, "utf8");
    repo.stub("dryer", "exit 1");
    await repo.report();
    expect(runs(repo, commit)).toHaveLength(2);
    expect(readFileSync(`${complete}/summary.txt`, "utf8")).toBe(summary);
  });

  it("lets two reports on one commit finish together", async ({ repository, expect }) => {
    const repo = repository({ ...python, ".gitignore": ".cache/\n" });
    const commit = repo.commit(weakTests);
    const both = await Promise.all([repo.report(), repo.report()]);
    for (const { code } of both) expect(code).toBe(0);
    expect(runs(repo, commit)).toHaveLength(2);
  });

  it("works in a linked worktree, with the variables Git gives a hook", async ({
    repository,
    expect,
  }) => {
    const repo = repository(python);
    const main = repo.git("rev-parse", "HEAD");
    const commit = repo.commit(weakTests);
    const linked = Path.join(repo.scratch, "linked");
    repo.git("switch", "--quiet", "main");
    repo.git("worktree", "add", "--quiet", linked, "change");
    const { code, output } = await repo.report({
      root: linked,
      env: { GIT_DIR: `${repo.root}/.git/worktrees/linked`, GIT_INDEX_FILE: "nowhere" },
    });
    expect(output).toContain("discount.py:2:14");
    expect(output).toContain(commit);
    expect(code).toBe(0);
    expect(repo.git("rev-parse", "HEAD")).toBe(main);
    expect(repo.git("-C", linked, "status", "--porcelain")).toBe("?? .cache/");
  });
});

describe("processes", () => {
  it("doesn't wait for a process that the tests detached", async ({ repository, expect }) => {
    const repo = repository(python);
    const pids = Path.join(repo.scratch, "pids");
    repo.commit({
      ...weakTests,
      "apps/shop/test_daemon.py": `import os, pathlib, subprocess, unittest

class Daemon(unittest.TestCase):
    def test_starts_one(self):
        # It keeps the test's output open, as a forgotten server does.
        daemon = subprocess.Popen(["sleep", "97"], start_new_session=True)
        with pathlib.Path("${pids}").open("a") as pids:
            pids.write(f"{daemon.pid}\\n")
`,
    });
    const { code, output } = await repo.report({ env: { CHANGE_REPORT_SECONDS: "40" } });
    // Throws if the report waited until it ended.
    for (const pid of readFileSync(pids, "utf8").trim().split("\n")) process.kill(Number(pid));
    expect(output).toContain("discount.py:2:14");
    expect(code).toBe(0);
  });

  it("ends what the tests leave running", async ({ repository, expect }) => {
    const repo = repository(python);
    repo.commit({
      ...weakTests,
      "apps/shop/test_server.py": `import subprocess, sys, unittest

class Server(unittest.TestCase):
    def test_starts_one(self):
        nap = [sys.executable, "-c", "import time; time.sleep(97)", "${repo.scratch}"]
        subprocess.Popen(nap)
`,
    });
    const { code, output } = await repo.report();
    expect(output).toContain("discount.py:2:14");
    expect(code).toBe(0);
    expect(repo.leftovers()).toEqual([]);
  });
});

describe("Ctrl-C", () => {
  it("removes everything and keeps the last report", async ({ repository, expect }) => {
    const repo = repository(python);
    const commit = repo.commit({
      ...weakTests,
      "apps/shop/test_hanging.py": repo.hangingTest("HANG"),
    });
    await repo.report();

    const interrupt = new AbortController();
    const poll = setInterval(() => existsSync(repo.hanging) && interrupt.abort(), 20);
    const { code, output } = await repo.report({
      env: { HANG: "1" },
      signal: interrupt.signal,
    });
    clearInterval(poll);
    expect(output).toContain("Change report STOPPED. Nothing was saved.");
    expect(code).toBe(130);
    expect(runs(repo, commit)).toHaveLength(1);
    expect(repo.leftovers()).toEqual([]);
  });
});

describe("languages", () => {
  it("reports on a Bun project that adds nothing for it", async ({ repository, expect }) => {
    const repo = repository({
      ".moon/workspace.yml": "projects: ['apps/*']\n",
      ".moon/tasks/bun-project.yml": ours(".moon/tasks/bun-project.yml"),
      ".gitignore": "node_modules\n",
      "package.json": "{}\n",
      "libs/sizes/package.json": '{ "type": "module", "exports": "./index.ts" }\n',
      "libs/sizes/index.ts": "export const large = 2;\n",
      "apps/web/package.json": '{ "type": "module", "scripts": { "test": "vitest run" } }\n',
      "apps/web/moon.yml": "tags: ['bun']\n",
    });
    // Installed as Bun does it, with a relative link to the repo's own package.
    const [installed, packages] = [
      import.meta.dirname + "/../../node_modules",
      `${repo.root}/node_modules`,
    ];
    mkdirSync(`${packages}/@demo`, { recursive: true });
    symlinkSync("../../libs/sizes", `${packages}/@demo/sizes`);
    for (const name of [".bin", "vitest", "@vitest"]) {
      symlinkSync(realpathSync(Path.join(installed, name)), Path.join(packages, name));
    }
    const max = `export function max(a: number, b: number): number {
  if (a > b) return a;
  return b;
}
`;
    repo.commit({
      // Same name and lines as the tested file, and no test loads it.
      "apps/web/max.ts": max,
      "apps/web/src/max.ts": max,
      "apps/web/src/max.test.ts": `import { expect, it } from "vitest";
import { large } from "@demo/sizes";
import { max } from "./max.ts";

it("takes the larger", () => {
  expect(max(1, large)).toBe(large);
  expect(max(2, 1)).toBe(2);
});
`,
    });
    // Not committed, so no test may load it.
    repo.write({ "libs/sizes/index.ts": "this is not TypeScript\n" });
    const { code, output } = await repo.report();
    // Equivalent: with a equal to b, both branches return the same number.
    expect(output).toContain("apps/web/src/max.ts:2:9  max: `>` changed to `>=`");
    expect(output).toContain("apps/web/max.ts:1  max: 1 of 1 possible changes are on lines no");
    expect(output).toContain("100% like");
    expect(code).toBe(0);
  });

  it("reports on a Rust crate", async ({ repository, expect }) => {
    const repo = repository({
      ".moon/workspace.yml": "projects: ['apps/*']\n",
      "apps/crate/moon.yml": ours("apps/vault-access/moon.yml"),
      "apps/crate/Cargo.toml": ours("apps/vault-access/Cargo.toml"),
      "apps/crate/Cargo.lock": ours("apps/vault-access/Cargo.lock"),
    });
    repo.commit({
      "apps/crate/src/lib.rs": `pub fn is_long(length: usize) -> bool {
    length > 1024
}
`,
      "apps/crate/tests/lengths.rs": `#[test]
fn tells_long_from_short() {
    assert!(vault_access::is_long(2000));
    assert!(!vault_access::is_long(1));
}
`,
    });
    const { code, output } = await repo.report();
    expect(output).toContain("apps/crate/src/lib.rs:2:12  is_long: `>` changed to `>=`");
    expect(code).toBe(0);
  });
});
