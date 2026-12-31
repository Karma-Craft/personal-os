// What changed between the base and the commit, read from Git's objects and
// never from the working tree.
import { Problem } from "./problem.ts";
import type { Run } from "./processes.ts";

/** Changed lines, first and last. A pure deletion lies past the line before it. */
export type Range = { from: number; to: number };
export type Change = {
  /** Missing when there is no origin/main, so that all code counts as new. */
  base?: string;
  head: string;
  /** Added and modified files in a language the tools read. */
  files: Map<string, Range[]>;
};

const supported = (path: string) =>
  /\.(?:[cm]?ts|tsx|py|rs)$/.test(path) && !path.endsWith(".d.ts");
const regularFile = /^100/;

export async function readChange(run: Run, root: string, base?: string): Promise<Change> {
  const git = gitIn(run, root);
  const head = (await git("rev-parse", "--verify", "HEAD^{commit}")).trim();
  const start = await branchPoint(run, root, head, base);
  const nothing = (await git("hash-object", "-t", "tree", "/dev/null")).trim();
  const range = [start ?? nothing, head];
  const raw = await git("diff-tree", "-r", "-M", "--raw", "--no-abbrev", "-z", ...range);
  const files = new Map<string, Range[]>();
  // `:oldmode newmode oldblob newblob status`, then one path, or two for a rename.
  const fields = raw.split("\0");
  while (fields.length > 1) {
    const [, mode, oldBlob, newBlob, status] = fields.shift()!.split(" ");
    let path = fields.shift()!;
    if (/^[RC]/.test(status)) path = fields.shift()!;
    // A deleted file has mode 000000.
    if (!regularFile.test(mode) || !supported(path)) continue;
    files.set(path, status === "A" ? wholeFile : await changedLines(git, path, oldBlob, newBlob));
  }
  return { base: start, head, files };
}

const wholeFile: Range[] = [{ from: 1, to: Infinity }];

async function changedLines(
  git: Git,
  path: string,
  oldBlob: string,
  newBlob: string,
): Promise<Range[]> {
  if (oldBlob === newBlob) return [];
  // The user's Git settings must not change the output that is parsed below.
  const plain = ["--no-ext-diff", "--no-textconv", "--no-color", "--text"];
  const lines = ["--unified=0", "--inter-hunk-context=0"];
  const diff = await git("diff", ...plain, ...lines, oldBlob, newBlob);
  const after = (await git("cat-file", "blob", newBlob)).split("\n");
  return diff
    .split(/^(?=@@ )/m)
    .slice(1)
    .map((hunk) => {
      const [, start, count = "1"] = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(hunk)!;
      const [from, length] = [Number(start), Number(count)];
      if (length > 0) return { from, to: from + length - 1 };
      // With no new lines, Git gives the line before the deletion. A Python
      // function that lost its end stops at the last code at or before it.
      const lostItsEnd = path.endsWith(".py") && pythonBody.test(hunk);
      return { from: lostItsEnd ? lastCode(after, from) : from + 0.5, to: from + 0.5 };
    });
}

/** The last line up to `line` that is neither blank nor only a Python comment. */
function lastCode(lines: string[], line: number): number {
  while (line > 1 && /^\s*(?:#|$)/.test(lines[line - 1])) line--;
  return line;
}

// The first removed line with text is indented and starts no function or class.
const pythonBody = /^@@.*\n(?:-\s*\n)*-[ \t]+(?!(?:async +)?def\b|class\b|@)\S/;

/** Every file of the commit in a language the tools read. */
export async function sourceFiles(run: Run, root: string, head: string): Promise<string[]> {
  const tree = await gitIn(run, root)("ls-tree", "-r", "-z", "--full-tree", head);
  return tree
    .split("\0")
    .filter((entry) => regularFile.test(entry))
    .map((entry) => entry.slice(entry.indexOf("\t") + 1))
    .filter(supported);
}

/** Writes the commit's files into `target`. */
export async function exportCommit(run: Run, root: string, head: string, target: string) {
  // A private index, so the checkout's own is not touched.
  const git = gitIn(run, root, { GIT_INDEX_FILE: `${target}.index` });
  await git("read-tree", head);
  await git("checkout-index", "--all", `--prefix=${target}/`);
}

type Git = (...args: string[]) => Promise<string>;

function gitIn(run: Run, root: string, env?: NodeJS.ProcessEnv): Git {
  return async (...args) => {
    const { code, stdout, output } = await run(["git", ...args], { cwd: root, env });
    if (code !== 0)
      throw new Problem(`git ${args[0]} failed.`, "Check that this is a Git checkout.", output);
    return stdout;
  };
}

/** Where HEAD left `base`, or undefined when there is no origin/main to leave. */
async function branchPoint(run: Run, root: string, head: string, base?: string) {
  const args = ["merge-base", "--", base ?? "origin/main", head];
  const { code, stdout } = await run(["git", ...args], { cwd: root });
  if (code === 0) return stdout.trim();
  if (base === undefined) return undefined;
  throw new Problem(
    `"${base}" and HEAD share no commit.`,
    "Pass a branch or commit that this branch started from.",
  );
}
