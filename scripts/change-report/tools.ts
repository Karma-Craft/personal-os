// Runs the three report tools and reads what they wrote. Each function either
// returns a complete result or throws: these tools can exit 0 without a report.
import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as Path from "node:path";
import type { Copies } from "./copies.ts";
import { parseEdn } from "./edn.ts";
import { Problem } from "./problem.ts";
import type { Result, Run } from "./processes.ts";
import type { Project } from "./projects.ts";

/** A function. Files are relative to the project, as in the tools' reports. */
export type Fn = {
  /** Mutator's own id. Unique within a file. */
  id: string;
  namespace: string;
  name: string;
  file: string;
  from: number;
  to: number;
  /** How many changes Mutator could try in it. */
  sites: number;
};

/**
 * Returns a PATH with the report tools on it. Only the `reports` devenv profile
 * has them, so the default shell stays small; entering it takes 0.1 seconds.
 */
export async function toolsPath(run: Run, root: string, path = ""): Promise<string> {
  const needed = ["crapper", "dryer", "mutator", "moon", "ps"];
  const missingFrom = (dirs: string) =>
    needed.filter((tool) => !dirs.split(":").some((dir) => existsSync(Path.join(dir, tool))));
  if (missingFrom(path).length === 0) return path;
  // Offline, so a push never waits for a download.
  const { stdout, output } = await run(
    ["devenv", "--offline", "--profile", "reports", "shell", "--", "printenv", "PATH"],
    { cwd: root },
  );
  const found = stdout.trim().split("\n").at(-1)!;
  const missing = missingFrom(found);
  if (missing.length > 0) {
    throw new Problem(
      `${missing.join(", ")} is not installed.`,
      "Run `devenv --profile reports shell -- true` once. It downloads the pinned tools.",
      output,
    );
  }
  return found;
}

const dotted = (file: string) => `./${file}`;

const toolFix =
  "Run scripts/change-report.sh again. If it still fails, look for a bug in the tool, which scripts/reports/ pins.";

function requireExit(tool: string, { code, output }: Result, allowed = [0]): void {
  if (!allowed.includes(code)) throw new Problem(`${tool} failed (exit ${code}).`, toolFix, output);
}

function readReport<T>(tool: string, path: string, output: string): T {
  try {
    return parseEdn(readFileSync(path, "utf8")) as T;
  } catch (error) {
    const reason = existsSync(path) ? `an unreadable report: ${error}` : "no report";
    throw new Problem(`${tool} wrote ${reason}`, toolFix, output);
  }
}

// --- Dryer -----------------------------------------------------------------

export type Span = { file: string; "start-line": number; "end-line": number };
export type Pair = { score: number; left: Span; right: Span };

/**
 * Pairs of similar functions in `files`, which are relative to `cwd`, and the
 * path of Dryer's own report.
 */
export async function similarFunctions(
  run: Run,
  cwd: string,
  files: string[],
): Promise<{ pairs: Pair[]; report: string }> {
  // Name every file: given a folder, Dryer skips tests without saying so.
  const result = await run(["dryer", ...files.map(dotted)], { cwd });
  requireExit("Dryer", result);
  const report = Path.join(cwd, ".metrics/dry.edn");
  const { candidates } = readReport<{ candidates: Pair[] }>("Dryer", report, result.output);
  return { pairs: candidates, report };
}

// --- Crapper ---------------------------------------------------------------

type Entry = {
  name: string;
  namespace: string;
  complexity: number;
  /** Null when Crapper was told to ignore coverage. */
  coverage: number | null;
  crap: number | null;
};
export type Scored = {
  fn: Fn;
  score: { complexity: number; coverage: number; crap: number };
};

// Crapper names a function without its file.
const scoreKey = ({ namespace, name }: { namespace: string; name: string }) =>
  `${namespace} ${name}`;

const crapperReport = (cwd: string) => Path.join(cwd, ".metrics/crap.edn");

/** Each function's score, and the worst one where several have the same name. */
async function crapper(run: Run, cwd: string, args: string[]): Promise<Map<string, Entry>> {
  const report = crapperReport(cwd);
  rmSync(report, { force: true });
  const result = await run(["crapper", ...args], { cwd });
  requireExit("Crapper", result);
  const { entries } = readReport<{ entries: Entry[] }>("Crapper", report, result.output);
  const worst = new Map<string, Entry>();
  for (const entry of entries) {
    const other = worst.get(scoreKey(entry));
    if (!other || (entry.crap ?? 0) > (other.crap ?? 0)) worst.set(scoreKey(entry), entry);
  }
  return worst;
}

/** The CRAP score of each function in `functions`, and the path of Crapper's report. */
export async function scores(
  run: Run,
  cwd: string,
  functions: Fn[],
  coverage: Coverage,
): Promise<{ scored: Scored[]; report: string }> {
  const files = [...new Set(functions.map(({ file }) => file))];
  coverage.write(cwd, files);
  const found = await crapper(run, cwd, ["--use-existing-coverage", ...files.map(dotted)]);
  const scored = functions.map((fn) => {
    const entry = found.get(scoreKey(fn));
    if (entry?.crap == null || entry.coverage == null) {
      throw new Problem(`Crapper gave ${fn.name} no score.`, toolFix);
    }
    const { complexity, coverage: covered, crap } = entry;
    return { fn, score: { complexity, coverage: covered, crap } };
  });
  return { scored, report: crapperReport(cwd) };
}

// --- Mutator ---------------------------------------------------------------

type Form = {
  id: string;
  file: string;
  line: number;
  "end-line": number;
  killed: number;
  survived: number;
  uncovered: number;
  sites: number;
};
type Snapshot = { namespace: string; forms: Form[]; outcomes: Record<string, string> };
export type Tried = {
  /** Changes that no test noticed. */
  survivors: { fn: Fn; line: number; column: number; original: string; mutant: string }[];
  /** How many possible changes are on lines that no test runs. */
  untested: { fn: Fn; count: number }[];
  /** The folder with Mutator's own reports. */
  report: string;
};

const formKey = (namespace: string, form: string) => `${namespace} ${form}`;

function snapshots(cwd: string, output: string): Snapshot[] {
  return globSync(".metrics/mutate/**/*.edn", { cwd }).map((path) =>
    readReport<Snapshot>("Mutator", Path.join(cwd, path), output),
  );
}

// The folders of Crapper's SKIP_DIRS that a commit can hold.
const skipped = /(?:^|\/)(\.?build|coverage|dist|out|target|testdata|vendor|\.?venv)\//;

/** The folder that makes the tools skip `file`, if any. */
export const skippedFolder = (file: string) => skipped.exec(file)?.[1];

/**
 * The functions in `files`, without those in test files. Mutator lists them
 * with their lines when told to change none; Crapper's own list checks that
 * none is missing.
 */
export async function functionsIn(run: Run, cwd: string, files: string[]): Promise<Fn[]> {
  const noLine = "1000000000";
  const args = ["--no-coverage", "--lines", noLine, ...files.map(dotted)];
  const result = await run(["mutator", ...args], { cwd });
  requireExit("Mutator", result);
  const functions = snapshots(cwd, result.output).flatMap(({ namespace, forms }) =>
    forms.map((form) => ({
      id: formKey(namespace, form.id),
      namespace,
      // From `defn/name`, or `defn-/name` for a private function.
      name: form.id.slice(form.id.indexOf("/") + 1),
      file: form.file,
      from: form.line,
      to: form["end-line"],
      sites: form.sites,
    })),
  );
  const tests = new Set(
    [...result.output.matchAll(/^Skipping test file (.+)$/gm)].map(([, path]) =>
      Path.relative(cwd, path),
    ),
  );
  const code = files.filter((file) => !tests.has(file));
  if (code.length > 0) {
    const listed = new Set(functions.map(scoreKey));
    const expected = await crapper(run, cwd, ["--no-coverage", ...code.map(dotted)]);
    const missing = [...expected].filter(([key]) => !listed.has(key));
    if (missing.length > 0) {
      const names = missing.map(([, { name }]) => name).join(", ");
      throw new Problem(`Mutator wrote no report on ${names}.`, toolFix, result.output);
    }
  }
  return functions;
}

/** Makes small changes to `functions`, all of one file, and tests each change. */
export async function tryChanges(
  run: Run,
  copies: Copies,
  project: Project,
  functions: Fn[],
  coverage: Coverage,
  workers: number,
): Promise<Tried> {
  const [{ file }] = functions;
  const scratch = await copies.make();
  const mutants = `${scratch}-mutants`;
  // One copy per worker, made here because Mutator would take a failure to
  // copy for a noticed change.
  mkdirSync(mutants);
  await Promise.all(
    Array.from({ length: workers }, (_, worker) => copies.make(Path.join(mutants, String(worker)))),
  );
  const intact = Path.join(mutants, "intact");
  writeFileSync(intact, "");
  const cwd = Path.join(scratch, project.source);
  coverage.write(cwd, [file]);
  const lines = functions.flatMap(({ from, to }) =>
    Array.from({ length: to - from + 1 }, (_, index) => from + index),
  );
  const command = ["mutator", "--use-existing-coverage", "--max-workers", String(workers)];
  command.push("--timeout-factor", "5", "--lines", lines.join(","));
  command.push("--test-command", 'bash "$MUTANT_RUNNER"', dotted(file));
  const result = await run(command, {
    cwd,
    env: {
      ...project.tasks.test.env,
      MUTANT_RUNNER: Path.join(import.meta.dirname, "test-mutant.sh"),
      MUTANT_COPIES: mutants,
      MUTANT_PROJECT: project.source,
      MUTANT_FILE: file,
      MUTANT_TEST: project.tasks.test.command,
    },
  });
  if (!existsSync(intact)) {
    const what = `A change to ${file} could not be put in place.`;
    throw new Problem(what, "Check that the disk has free space.", result.output);
  }
  if (result.code === 2) throw new FailingTests(project, "test", result.output);
  requireExit("Mutator", result, [0, 3]);
  const reports = snapshots(cwd, result.output);
  const forms = new Map(
    reports.flatMap((report) =>
      report.forms.map((form) => [formKey(report.namespace, form.id), form] as const),
    ),
  );
  const untested = functions.map((fn) => {
    const form = forms.get(fn.id);
    if (!form || form.killed + form.survived + form.uncovered !== form.sites) {
      throw new Problem(`Mutator wrote no full report on ${fn.name}.`, toolFix, result.output);
    }
    return { fn, count: form.uncovered };
  });
  const changed = new Map(functions.map((fn) => [fn.id, fn]));
  const source = readFileSync(Path.join(cwd, file));
  const survivors = reports
    .flatMap(({ outcomes }) => Object.entries(outcomes))
    .filter(([, outcome]) => outcome === "survived")
    .flatMap(([id]) => {
      const [, namespace, form, start, , original, mutant] = JSON.parse(id);
      const fn = changed.get(formKey(namespace, form));
      // Mutator counts bytes, not characters.
      const before = source.subarray(0, start).toString().split("\n");
      const [line, column] = [before.length, before.at(-1)!.length + 1];
      return fn ? [{ fn, line, column, original, mutant }] : [];
    });
  return {
    survivors,
    untested: untested.filter(({ count }) => count > 0),
    report: Path.join(cwd, ".metrics/mutate"),
  };
}

// --- Coverage --------------------------------------------------------------

const lcov = ".cache/coverage/lcov.info";

/** Runs the project's tests once, in a copy, and reads the lines they run. */
export async function measureCoverage(run: Run, copy: string, project: Project) {
  const cwd = Path.join(copy, project.source);
  const { command, env } = project.tasks.coverage;
  const result = await run(["bash", "-c", command], { cwd, env });
  if (result.code !== 0) throw new FailingTests(project, "coverage", result.output);
  const path = Path.join(cwd, lcov);
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (!text.includes("SF:")) {
    const what = `The coverage task of ${project.id} wrote no coverage.`;
    throw new Problem(what, `Make it write ${lcov} in the project's folder.`, result.output);
  }
  return new Coverage(cwd, text);
}

/** The tests failed on the code as committed. */
export class FailingTests extends Problem {
  constructor({ id }: Project, task: "coverage" | "test", output: string) {
    super(
      `The ${task} task of ${id} fails in a clean copy of the commit.`,
      `Run \`devenv --profile reports shell -- moon run ${id}:${task}\`. If it passes, it uses a file that isn't committed, or a package is missing: run \`bun install --frozen-lockfile\`.`,
      output,
    );
  }
}

/** One project's coverage, by file. */
export class Coverage {
  readonly #files = new Map<string, string>();

  constructor(cwd: string, text: string) {
    for (const [, path, lines] of text.matchAll(/^SF:(.+)\n([^]*?)^end_of_record$/gm)) {
      this.#files.set(Path.relative(cwd, Path.resolve(cwd, path)), lines);
    }
  }

  /**
   * Writes the records of `files` where the tools look. They match other names
   * by suffix, so `index.ts` could get the coverage of `test/index.ts`: name
   * each file exactly, and give a file that no test loaded an empty record.
   */
  write(cwd: string, files: string[]): void {
    mkdirSync(Path.join(cwd, "coverage"), { recursive: true });
    const records = files.map(
      (file) => `SF:${file}\n${this.#files.get(file) ?? ""}end_of_record\n`,
    );
    writeFileSync(Path.join(cwd, "coverage/lcov.info"), records.join(""));
  }
}
