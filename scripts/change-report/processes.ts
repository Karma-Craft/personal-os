// Runs commands, and stops them together with the processes they started.
import { spawn, spawnSync } from "node:child_process";

export type Result = { code: number; stdout: string; /** Both streams. */ output: string };
export type Run = (
  command: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
) => Promise<Result>;

/**
 * Returns a function that runs a command and waits for it. When `signal`
 * aborts, the running commands are killed with the descendants still linked to
 * them by parent or process group, and every current and later call rejects
 * with the signal's reason. A process that left both, as a daemon does, stays.
 */
export function commandRunner(signal: AbortSignal, baseEnv: NodeJS.ProcessEnv): Run {
  const running = new Set<number>();
  signal.addEventListener("abort", () => killTrees([...running], baseEnv), { once: true });

  return ([command, ...args], { cwd, env }) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted();
      // Its own process group, so what it leaves running can be found and
      // killed, and so Ctrl-C reaches only this program, which then cleans up.
      const child = spawn(command, args, {
        cwd,
        env: { ...baseEnv, ...env },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const { pid } = child;
      if (pid) running.add(pid);
      let code = 1;
      let grace: NodeJS.Timeout | undefined;
      const settle = () => {
        clearTimeout(grace);
        if (pid) running.delete(pid);
        child.stdout.destroy();
        child.stderr.destroy();
        if (signal.aborted) reject(signal.reason);
        else resolve({ code, stdout, output });
      };
      let stdout = "";
      let output = "";
      child.stdout.setEncoding("utf8").on("data", (text) => {
        stdout += text;
        output += text;
      });
      child.stderr.setEncoding("utf8").on("data", (text) => (output += text));
      child.on("error", (error) => {
        code = 127;
        output = error.message;
        settle();
      });
      child.on("exit", (status) => {
        code = status ?? 1;
        if (pid) send(-pid, "SIGKILL");
        // A process that a test detached can keep the output open for ever, so
        // allow a second for the rest of the output, and none after a stop.
        grace = setTimeout(settle, signal.aborted ? 0 : 1000);
      });
      child.on("close", settle);
    });
}

function send(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal);
  } catch {
    // It ended first.
  }
}

/**
 * Kills `roots` and all their descendants. Mutator starts each test run in its
 * own process group, so killing a root's group would miss those.
 */
function killTrees(roots: number[], env: NodeJS.ProcessEnv): void {
  // Stop before killing: a parent still running could start another child.
  const stopped = new Set<number>();
  for (;;) {
    const found = processTree(roots, env).filter((pid) => !stopped.has(pid));
    if (found.length === 0) break;
    for (const pid of found) {
      send(pid, "SIGSTOP");
      stopped.add(pid);
    }
  }
  for (const pid of stopped) send(pid, "SIGKILL");
}

/** `roots`, their descendants, and everything in those processes' groups. */
function processTree(roots: number[], env: NodeJS.ProcessEnv): number[] {
  const { stdout } = spawnSync("ps", ["-A", "-o", "pid=,ppid=,pgid="], {
    env,
    encoding: "utf8",
  });
  const table = (stdout ?? "")
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  const tree = new Set(roots);
  const groups = new Set(roots);
  for (let size = -1; size !== tree.size;) {
    size = tree.size;
    for (const [pid, parent, group] of table) {
      if (tree.has(parent) || groups.has(group)) {
        tree.add(pid);
        groups.add(group);
      }
    }
  }
  return [...tree];
}
