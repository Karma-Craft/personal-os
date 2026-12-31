// Runs Crapper, Dryer and Mutator on the functions changed since a base
// commit. See docs/advisory-checks.md.
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as Path from "node:path";
import { copyCommit } from "./copies.ts";
import {
  changeFindings,
  complexFinding,
  copyFindings,
  isComplexAndUntested,
  touches,
} from "./findings.ts";
import { readChange, sourceFiles } from "./git.ts";
import { Problem } from "./problem.ts";
import { commandRunner } from "./processes.ts";
import { moonProjects, ownerOf } from "./projects.ts";
import { slots } from "./slots.ts";
import { count, type Outcome, summarize } from "./summary.ts";
import * as Tools from "./tools.ts";

export type Options = {
  /** The checkout. Its HEAD is reported on, and its installed packages used. */
  root: string;
  /** Report on what changed since this branched off. Default: origin/main. */
  base?: string;
  env: NodeJS.ProcessEnv;
  /** Stops the report and removes everything it made. */
  signal: AbortSignal;
  print: (text: string) => void;
};

const folder = ".cache/change-reports";
const longestTimer = 2 ** 31 - 1;

/**
 * Prints a summary, saves the full reports, and returns an exit code: 0 with or
 * without findings, also when the time limit left part unchecked; 1 when
 * something could not run; 130 when `signal` stopped it.
 */
export async function changeReport(options: Options): Promise<number> {
  const { root, print } = options;
  const setting = options.env.CHANGE_REPORT_SECONDS || "60";
  const seconds = Number(setting);
  if (!/^\d+$/.test(setting)) {
    print(`Change report FAILED: CHANGE_REPORT_SECONDS is "${setting}", not a number of seconds.`);
    return 1;
  }
  if (seconds === 0) {
    print("Change report SKIPPED: CHANGE_REPORT_SECONDS is 0. Nothing was checked.");
    return 0;
  }
  // Git exports GIT_DIR and more to hooks, and Moon its own to tasks. They
  // would point the tests' commands at this repository. MUTANT_ is set when
  // this command's own tests run under Mutator.
  const env = Object.fromEntries(
    Object.entries(options.env).filter(([name]) => !/^(GIT|MOON|MUTANT)_/.test(name)),
  );
  const scratch = realpathSync(mkdtempSync(Path.join(env.TMPDIR || tmpdir(), "change-report-")));
  try {
    const limit = AbortSignal.timeout(Math.min(seconds * 1000, longestTimer));
    const signal = AbortSignal.any([options.signal, limit]);
    const outcome = await runTools(options, env, signal, scratch);
    if (options.signal.aborted) {
      print("Change report STOPPED. Nothing was saved.");
      return 130;
    }
    print(summarize(outcome, seconds, { brief: true }));
    if (outcome.change) {
      const saved = save(root, outcome.change.head, scratch, summarize(outcome, seconds));
      print(`\nFull reports: ${Path.relative(root, saved)}/`);
    }
    return outcome.problems.length > 0 ? 1 : 0;
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function runTools(
  { root, base, print }: Options,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  scratch: string,
): Promise<Outcome> {
  const outcome: Outcome = {
    findings: [],
    functions: 0,
    problems: [],
    outOfTime: [],
    unsupported: [],
  };
  const { findings, problems, outOfTime, unsupported } = outcome;

  /** Runs one part, so that a failure in it doesn't hide the others' findings. */
  const attempt = async (part: string, step: () => Promise<void>) => {
    try {
      await step();
    } catch (error) {
      // A Problem is found before a stop, never caused by it.
      if (signal.aborted && !(error instanceof Problem)) {
        outOfTime.push(part);
        return;
      }
      const problem =
        error instanceof Problem
          ? error
          : new Problem(`${part}: ${error}`, "This is a bug in scripts/change-report.");
      // Failing tests stop every file of a project in the same way.
      if (!problems.some(({ message }) => message === problem.message)) problems.push(problem);
    }
  };

  const share = slots();
  /**
   * Uses up to `wanted` slots for test runs. Tests can fail because the machine
   * is busy, so before that counts, they run again with nothing beside them.
   */
  const runTests = async <T>(wanted: number, use: (granted: number) => Promise<T>) => {
    try {
      return await share(wanted, use);
    } catch (failure) {
      if (!(failure instanceof Tools.FailingTests)) throw failure;
      return await share(Infinity, () => use(1));
    }
  };
  const reports = Path.join(scratch, "reports");
  mkdirSync(reports);
  await attempt("Everything", async () => {
    const git = commandRunner(signal, env);
    const change = await readChange(git, root, base);
    outcome.change = change;
    if (change.files.size === 0) return;
    print(`Checking ${count(change.files.size, "changed file")}...`);
    const run = commandRunner(signal, {
      ...env,
      PATH: await Tools.toolsPath(git, root, env.PATH),
    });
    const copies = await copyCommit(run, root, change.head, scratch);
    const work = await copies.make();
    const projects = await moonProjects(run, work);
    const owned = Map.groupBy(change.files.keys(), (file) => ownerOf(projects, file));

    const copiedCode = attempt("Dryer", async () => {
      const { pairs, report } = await Tools.similarFunctions(
        run,
        work,
        await sourceFiles(run, root, change.head),
      );
      cpSync(report, Path.join(reports, "dryer.edn"));
      findings.push(...copyFindings(pairs, change.files));
    });

    const testedCode = [...owned].map(([project, paths]) => {
      const source = project?.source ?? ".";
      const inRepo = (file: string) => Path.join(source, file);
      const cwd = Path.join(work, source);
      return attempt(`${source}: Crapper and Mutator`, async () => {
        const files = paths
          .map((path) => Path.relative(source, path))
          .filter((file) => {
            const skipped = Tools.skippedFolder(file);
            if (skipped)
              unsupported.push(`${inRepo(file)}: Mutator skips folders named ${skipped}`);
            return !skipped;
          });
        if (files.length === 0) return;
        const functions = await Tools.functionsIn(run, cwd, files);
        const changed = functions.filter((fn) =>
          touches(change.files.get(inRepo(fn.file)), fn.from, fn.to),
        );
        outcome.functions += changed.length;
        if (changed.length === 0) return;
        if (!project) {
          const why = "in no project that .moon/workspace.yml lists";
          unsupported.push(...new Set(changed.map(({ file }) => `${file}: ${why}`)));
          return;
        }
        const missing = ["test", "coverage"].filter((task) => !project.tasks[task]);
        if (missing.length > 0) {
          const where = Path.join(source, "moon.yml");
          unsupported.push(`${source}: add a task to ${where}: ${missing.join(", ")}`);
          return;
        }
        const coverage = await runTests(1, async () =>
          Tools.measureCoverage(run, await copies.make(), project),
        );
        const { scored, report } = await Tools.scores(run, cwd, changed, coverage);
        const target = Path.join(reports, source);
        mkdirSync(target, { recursive: true });
        cpSync(report, Path.join(target, "crapper.edn"));
        const complex = scored.filter(isComplexAndUntested);
        findings.push(...complex.map((scoredFn) => complexFinding(source, scoredFn)));
        const reported = new Set(complex.map(({ fn }) => fn));
        await Promise.all(
          [...Map.groupBy(changed, (fn) => fn.file)].map(([file, inFile]) => {
            const sites = inFile.reduce((sum, fn) => sum + fn.sites, 0);
            if (sites === 0) return undefined;
            return attempt(`${inRepo(file)}: Mutator, ${sites} possible changes`, () =>
              // Each file costs two test runs before its first change, so a few
              // changes per worker keep small files from holding every slot.
              runTests(Math.ceil(sites / 3), async (workers) => {
                const tried = await Tools.tryChanges(
                  run,
                  copies,
                  project,
                  inFile,
                  coverage,
                  workers,
                );
                cpSync(tried.report, Path.join(target, "mutator"), { recursive: true });
                findings.push(...changeFindings(inRepo(file), tried, reported));
              }),
            );
          }),
        );
      });
    });
    await Promise.all([copiedCode, ...testedCode]);
  });
  return outcome;
}

/** Saves the reports in a new folder, so that no earlier one is lost. */
function save(root: string, head: string, scratch: string, summary: string): string {
  const parent = Path.join(root, folder, head);
  mkdirSync(parent, { recursive: true });
  const time = new Date().toISOString().replaceAll(":", "-").slice(0, -1);
  const target = mkdtempSync(Path.join(parent, `${time}-`));
  cpSync(Path.join(scratch, "reports"), target, { recursive: true });
  writeFileSync(Path.join(target, "summary.txt"), `${summary}\n`);
  return target;
}
