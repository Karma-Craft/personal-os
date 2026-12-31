// Runs scripts/backup.sh against an invented vault and a temporary local
// restic repository. Nothing reaches AWS, 1Password or the real vault. The
// suite skips when restic is not on PATH; devenv.nix provides it.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as Path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Most tests and hooks here run restic several times, at about a second each, so
// the default limits (5 and 10 seconds) fail on a busy machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const hasRestic = spawnSync("restic", ["version"]).status === 0;
const script = Path.join(__dirname, "backup.sh");
const password = "invented-test-password";

let root: string;
let vault: string;
let repo: string;
let envFile: string;

function writeEnv(mode: number) {
  writeFileSync(
    envFile,
    [
      `RESTIC_REPOSITORY=${repo}`,
      `RESTIC_PASSWORD=${password}`,
      `OBSIDIAN_VAULT=${vault}`,
      "UNRELATED=ignored",
      "",
    ].join("\n"),
  );
  chmodSync(envFile, mode);
}

function restic(args: string[]) {
  const result = spawnSync("restic", ["--quiet", ...args], {
    env: { ...process.env, RESTIC_REPOSITORY: repo, RESTIC_PASSWORD: password },
    encoding: "utf8",
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

function backup(extraEnv: Record<string, string> = {}) {
  return spawnSync("bash", [script], {
    env: {
      PATH: process.env.PATH,
      HOME: root,
      OBSIDIAN_BACKUP_ENV_FILE: envFile,
      ...extraEnv,
    },
    encoding: "utf8",
  });
}

const run = (args: string[], extraEnv: Record<string, string> = {}) =>
  spawnSync("bash", [script, ...args], {
    env: { PATH: process.env.PATH, HOME: root, OBSIDIAN_BACKUP_ENV_FILE: envFile, ...extraEnv },
    encoding: "utf8",
  });

const snapshots = (): { time: string }[] => JSON.parse(restic(["snapshots", "--json"]));
const stamp = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000)
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d+Z$/, "");

describe.skipIf(!hasRestic)("backup.sh", () => {
  beforeAll(() => {
    root = mkdtempSync(Path.join(tmpdir(), "obsidian-backup-"));
    vault = Path.join(root, "vault");
    repo = Path.join(root, "repo");
    envFile = Path.join(root, "env");
    const files = [
      "notes/a.md",
      "notes/b.md",
      ".obsidian/app.json",
      ".trash/deleted.md",
      ".smart-env/index.json",
      ".tokensave/db",
      ".idea/workspace.xml",
      ".copilot/state",
      ".opencode/state",
    ];
    for (const file of files) {
      mkdirSync(Path.join(vault, Path.dirname(file)), { recursive: true });
      writeFileSync(Path.join(vault, file), `invented ${file}\n`);
    }
    writeEnv(0o600);
    restic(["init"]);
    // One snapshot 30 days old and one 3 days old, made with restic's --time.
    restic(["backup", vault, "--time", stamp(30)]);
    restic(["backup", vault, "--time", stamp(3)]);
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("refuses an env file with a loose mode, and never prints the password", () => {
    writeEnv(0o644);
    const result = backup();
    writeEnv(0o600);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("mode '644'");
    expect(result.stdout + result.stderr).not.toContain(password);
    expect(snapshots()).toHaveLength(2);
  });

  it("refuses a missing env file", () => {
    const result = spawnSync("bash", [script], {
      env: {
        PATH: process.env.PATH,
        HOME: root,
        OBSIDIAN_BACKUP_ENV_FILE: Path.join(root, "absent"),
      },
      encoding: "utf8",
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("is missing");
  });

  it("refuses a vault that does not exist", () => {
    const result = backup({ OBSIDIAN_VAULT: Path.join(root, "nope") });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("does not exist");
  });

  it("snapshots the vault without the excluded folders, then keeps only the last 7 days", () => {
    const result = backup({ OBSIDIAN_BACKUP_DAY_OF_WEEK: "1" });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout + result.stderr).not.toContain(password);
    // Monday: no weekly check.
    expect(result.stdout).not.toContain("weekly repository check");

    const listing = restic(["ls", "latest"]);
    expect(listing).toContain("notes/a.md");
    expect(listing).toContain(".obsidian/app.json");
    for (const excluded of [
      ".trash",
      ".smart-env",
      ".tokensave",
      ".idea",
      ".copilot",
      ".opencode",
    ]) {
      expect(listing, excluded).not.toContain(`/${excluded}`);
    }

    // The 30-day-old snapshot is gone; the 3-day-old one and the new one stay.
    const times = snapshots().map((s) => Date.parse(s.time));
    expect(times).toHaveLength(2);
    const eightDaysAgo = Date.now() - 8 * 86_400_000;
    expect(times.every((t) => t > eightDaysAgo)).toBe(true);
  });

  it("checks the repository on Sunday", () => {
    const result = backup({ OBSIDIAN_BACKUP_DAY_OF_WEEK: "7" });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("weekly repository check");
  });
});

describe.skipIf(!hasRestic)("backup.sh retention and edge cases", () => {
  beforeAll(() => {
    root = mkdtempSync(Path.join(tmpdir(), "obsidian-backup-e-"));
    vault = Path.join(root, "vault");
    repo = Path.join(root, "repo");
    envFile = Path.join(root, "env");
    mkdirSync(vault, { recursive: true });
    writeFileSync(Path.join(vault, "a.md"), "invented\n");
    writeEnv(0o600);
    restic(["init"]);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("accepts an env file with mode 0400", () => {
    writeEnv(0o600);
    chmodSync(envFile, 0o400);
    const result = backup({ OBSIDIAN_BACKUP_DAY_OF_WEEK: "1" });
    chmodSync(envFile, 0o600);
    expect(result.status, result.stderr).toBe(0);
  });

  it("prunes old snapshots of any host and path, not only the vault's group", () => {
    const other = Path.join(root, "other");
    mkdirSync(other);
    writeFileSync(Path.join(other, "x.md"), "invented\n");
    restic(["backup", other, "--host", "elsewhere", "--time", stamp(30)]);
    expect(snapshots().length).toBeGreaterThan(1);
    const result = backup({ OBSIDIAN_BACKUP_DAY_OF_WEEK: "1" });
    expect(result.status, result.stderr).toBe(0);
    const times = snapshots().map((s) => Date.parse(s.time));
    expect(times.every((t) => t > Date.now() - 8 * 86_400_000)).toBe(true);
  });

  it("treats restic backup exit 3 as a warning and still runs forget", () => {
    const realRestic = spawnSync("bash", ["-c", "command -v restic"], {
      encoding: "utf8",
    }).stdout.trim();
    const bin = Path.join(root, "stub-bin");
    const log = Path.join(root, "restic.log");
    mkdirSync(bin);
    writeFileSync(
      Path.join(bin, "restic"),
      `#!/bin/sh\necho "$1" >> '${log}'\n[ "$1" = backup ] && exit 3\nexec '${realRestic}' "$@"\n`,
    );
    chmodSync(Path.join(bin, "restic"), 0o755);
    const result = backup({
      OBSIDIAN_BACKUP_DAY_OF_WEEK: "1",
      PATH: `${bin}:${process.env.PATH}`,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain("warning: some files were unreadable");
    expect(readFileSync(log, "utf8").split("\n")).toEqual(["backup", "forget", ""]);
  });
});

describe.skipIf(!hasRestic)("backup.sh --restic", () => {
  beforeAll(() => {
    root = mkdtempSync(Path.join(tmpdir(), "obsidian-backup-r-"));
    repo = Path.join(root, "repo");
    envFile = Path.join(root, "env");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("reads awkward passwords literally ($, #, spaces, &)", () => {
    const awkward = "p$HOME #x & y 'q' \"z\"";
    writeFileSync(envFile, `RESTIC_REPOSITORY=${repo}\nRESTIC_PASSWORD=${awkward}\n`);
    chmodSync(envFile, 0o600);
    const init = run(["--restic", "init", "--quiet"]);
    expect(init.status, init.stderr).toBe(0);
    const snaps = run(["--restic", "snapshots", "--quiet"]);
    expect(snaps.status, snaps.stderr).toBe(0);
    expect(snaps.stdout + snaps.stderr).not.toContain(awkward);
    // The wrong password must fail, proving the right one was really used.
    const wrong = run(["--restic", "snapshots"], { RESTIC_PASSWORD: "other" });
    expect(wrong.status).not.toBe(0);
  });

  it("lets an already-set environment variable win over the env file", () => {
    const result = run(["--restic", "snapshots"], { RESTIC_PASSWORD: "not-the-file-value" });
    expect(result.status).not.toBe(0);
  });

  it("still refuses a loose env file mode", () => {
    chmodSync(envFile, 0o644);
    const result = run(["--restic", "snapshots"]);
    chmodSync(envFile, 0o600);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("mode '644'");
  });

  it("refuses unknown arguments and a bare --restic", () => {
    expect(run(["--bogus"]).status).not.toBe(0);
    expect(run(["--restic"]).stderr).toContain("usage");
  });
});

describe.skipIf(hasRestic)("backup.sh without restic", () => {
  it.skip("skipped: restic is not on PATH (run inside devenv shell)", () => {});
});
