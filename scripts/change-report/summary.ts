// The short text that a person, a reviewer and the hook all read.
import type { Change } from "./git.ts";
import type { Problem } from "./problem.ts";

export type Finding = {
  tool: "Crapper" | "Mutator" | "Dryer";
  file: string;
  line: number;
  /** Given when a line can hold more than one place. */
  column?: number;
  text: string;
  /** Larger is worse. Compared only within one tool. */
  weight: number;
};
export type Outcome = {
  /** Missing when even that could not be read. */
  change?: Change;
  findings: Finding[];
  /** How many changed functions there are outside test files. */
  functions: number;
  problems: Problem[];
  /** The parts that the time limit stopped. */
  outOfTime: string[];
  /** Changed code that nothing tells this command how to test. */
  unsupported: string[];
};

// Worst first: untested complex code, then weak tests, then copies.
const advice: [Finding["tool"], string][] = [
  ["Crapper", "complex code with few tests. Simplify it or test it."],
  ["Mutator", "changes to the code that no test notices. Add a test that fails with the change."],
  ["Dryer", "looks like a copy. Share the code if both should change together."],
];

export const count = (number: number, noun: string) =>
  `${number} ${noun}${number === 1 ? "" : "s"}`;

/** The whole summary, or a `brief` one with the worst findings and the end of each log. */
export function summarize(outcome: Outcome, seconds: number, { brief = false } = {}): string {
  const limit = brief ? 10 : Infinity;
  const { findings, problems, outOfTime, unsupported } = outcome;
  const lines = [headline(outcome)];
  for (const [tool, what] of advice) {
    const found = findings
      .filter((finding) => finding.tool === tool)
      .toSorted((a, b) => b.weight - a.weight || a.file.localeCompare(b.file) || a.line - b.line);
    if (found.length === 0) continue;
    lines.push("", `${tool}: ${what}`);
    for (const { file, line, column, text } of found.slice(0, limit)) {
      lines.push(`  ${file}:${line}${column ? `:${column}` : ""}  ${text}`);
    }
    if (found.length > limit) lines.push(`  ... and ${found.length - limit} more`);
  }
  const complete = problems.length + outOfTime.length + unsupported.length === 0;
  if (complete && outcome.functions === 0 && outcome.change?.files.size) {
    lines.push("Only top-level code or tests changed, which Crapper and Mutator don't check.");
  }
  if (findings.length > 0) {
    lines.push(
      "",
      "Answer each finding in the pull request: fixed, test added, or accepted with a reason.",
    );
  }
  if (outOfTime.length > 0) {
    lines.push(
      "",
      `Not checked: ${seconds} seconds ran out. To allow more, set CHANGE_REPORT_SECONDS.`,
    );
    lines.push(...outOfTime.map((part) => `  ${part}`));
  }
  if (unsupported.length > 0) {
    lines.push(
      "",
      "Not checked by Crapper and Mutator:",
      ...unsupported.map((what) => `  ${what}`),
    );
  }
  for (const { message, fix, log } of problems) {
    lines.push("", `Could not run: ${message}`, `  To fix: ${fix}`);
    const output = log ? log.split("\n") : [];
    lines.push(...output.slice(brief ? -15 : 0).map((line) => `  | ${line}`));
  }
  if (problems.length > 0) {
    lines.push("", "To push without this report: CHANGE_REPORT_SECONDS=0 git push");
  }
  return lines.join("\n");
}

function headline({ change, findings, functions, problems, ...rest }: Outcome): string {
  const base = change?.base
    ? `compared with ${change.base.slice(0, 9)}`
    : "all code (no origin/main)";
  const commits = change ? ` for ${change.head.slice(0, 9)}, ${base}` : "";
  const total = findings.length === 0 ? "no findings" : count(findings.length, "finding");
  if (problems.length > 0) {
    return `Change report FAILED${commits}: ${total}, but part of it could not run.`;
  }
  if (rest.outOfTime.length > 0 || rest.unsupported.length > 0) {
    return `Change report INCOMPLETE${commits}: ${total} so far.`;
  }
  if (change?.files.size === 0) {
    return `Change report${commits}: no TypeScript, Python or Rust file was added or edited.`;
  }
  return `Change report${commits}: ${total} in ${count(functions, "changed function")}.`;
}
