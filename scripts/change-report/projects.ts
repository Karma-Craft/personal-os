// Which Moon project owns a file, and the commands its tasks run.
import { Problem } from "./problem.ts";
import type { Run } from "./processes.ts";

/** A command for `bash -c`, and the environment variables the task sets. */
export type Task = { command: string; env: Record<string, string> };
export type Project = { id: string; source: string; tasks: Record<string, Task> };
type MoonTask = {
  command: string;
  args?: string[] | null;
  script?: string | null;
  env?: Record<string, string | null> | null;
};
type MoonProject = { id: string; source: string; tasks?: Record<string, MoonTask> };

/** Reads the projects from a copy of the commit, so its own tasks are used. */
export async function moonProjects(run: Run, copy: string): Promise<Project[]> {
  const { code, stdout, output } = await run(["moon", "query", "projects"], { cwd: copy });
  if (code !== 0) {
    throw new Problem("Moon could not list the projects.", "Run `moon query projects`.", output);
  }
  const { projects } = JSON.parse(stdout) as { projects: MoonProject[] };
  return projects.map(({ id, source, tasks }) => ({
    id,
    source,
    tasks: Object.fromEntries(
      Object.entries(tasks ?? {}).map(([name, { command, args, script, env }]) => [
        name,
        {
          // Moon keeps the quotes of a command written as one string.
          command: script ?? [command, ...(args ?? [])].join(" "),
          env: Object.fromEntries(
            Object.entries(env ?? {}).flatMap(([key, value]) =>
              value === null ? [] : [[key, value]],
            ),
          ),
        },
      ]),
    ),
  }));
}

/** The innermost project that contains `file`. */
export function ownerOf(projects: Project[], file: string): Project | undefined {
  return projects
    .filter(({ source }) => source === "." || file.startsWith(`${source}/`))
    .toSorted((a, b) => b.source.length - a.source.length)[0];
}
