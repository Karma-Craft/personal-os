// Runs each project's scripts/pulumi stub and the shared scripts/pulumi-project.sh
// offline. The scripts and Pulumi.yaml are copied into a
// temporary checkout whose `op`, `pulumi` and `bun` are stubs
// that only record how they were called, so no test reaches 1Password,
// Pulumi or the package registry.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import * as Path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const passphraseRef = "op://Cloud Services/pulumi-passphrase-personal-os/password";

const projects = ["obsidian-sync", "obsidian-backup"];
const repoRoot = Path.join(__dirname, "..");

let root: string;
let projectDir: string;
let bin: string;
let log: string;

// Appends one line per call: the stub's name, then its arguments, tab-separated.
const recorder = (name: string, then = "") =>
  `#!/usr/bin/env bash
{ printf '%s' ${name}; printf '\\t%s' "$@"; printf '\\n'; } >>"$STUB_LOG"
${then}`;

function setup(project: string) {
  root = mkdtempSync(Path.join(tmpdir(), "pulumi-wrapper-"));
  projectDir = Path.join(root, "infra", project);
  bin = Path.join(root, "bin");
  log = Path.join(root, "calls.log");
  mkdirSync(Path.join(projectDir, "scripts"), { recursive: true });
  mkdirSync(Path.join(root, "scripts"));
  mkdirSync(bin);
  copyFileSync(
    Path.join(repoRoot, "scripts", "pulumi-project.sh"),
    Path.join(root, "scripts", "pulumi-project.sh"),
  );
  const stub = Path.join(projectDir, "scripts", "pulumi");
  copyFileSync(Path.join(repoRoot, "infra", project, "scripts", "pulumi"), stub);
  chmodSync(stub, 0o755);
  copyFileSync(
    Path.join(repoRoot, "infra", project, "Pulumi.yaml"),
    Path.join(projectDir, "Pulumi.yaml"),
  );

  const stubs = {
    // `op run [flags] -- cmd…` runs cmd, as the real one does.
    [Path.join(bin, "op")]: recorder(
      "op",
      `printf 'env\\t%s\\t%s\\n' "$OP_ACCOUNT" "\${PULUMI_CONFIG_PASSPHRASE:-}" >>"$STUB_LOG"
if [[ "$1" == run ]]; then
  while [[ "$1" != -- ]]; do shift; done
  shift
  exec "$@"
fi`,
    ),
    [Path.join(bin, "pulumi")]: recorder("pulumi"),
    [Path.join(bin, "bun")]: recorder("bun"),
  };
  for (const [file, body] of Object.entries(stubs)) {
    writeFileSync(file, body);
    chmodSync(file, 0o755);
  }
}

describe.each(projects)("%s", (project) => {
  beforeAll(() => setup(project));

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  function run(args: string[], env: Record<string, string> = {}) {
    rmSync(log, { force: true });
    // Only PATH and HOME from the caller, so its STACK, OP_* or passphrase
    // can't leak in. The stubs come first on PATH; bash is found on PATH.
    const result = spawnSync("bash", [Path.join(projectDir, "scripts", "pulumi"), ...args], {
      encoding: "utf8",
      env: {
        PATH: `${bin}${Path.delimiter}${process.env.PATH}`,
        HOME: root,
        STUB_LOG: log,
        ...env,
      },
    });
    let lines: string[][] = [];
    try {
      lines = readFileSync(log, "utf8")
        .trimEnd()
        .split("\n")
        .map((line) => line.split("\t"));
    } catch {}
    const calls = (name: string) => lines.filter((line) => line[0] === name).map((l) => l.slice(1));
    return { status: result.status, stderr: result.stderr, calls };
  }

  // The Pulumi arguments after the script's own `-C <project dir>`.
  function pulumiArgs(args: string[], env?: Record<string, string>) {
    const result = run(args, env);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    const [call] = result.calls("pulumi");
    expect(call.slice(0, 2)).toEqual(["-C", projectDir]);
    return call.slice(2);
  }

  describe("the default stack", () => {
    it("targets dev for preview", () => {
      expect(pulumiArgs(["preview"])).toEqual(["preview", "--stack", "dev"]);
    });

    it("targets $STACK when set", () => {
      expect(pulumiArgs(["preview"], { STACK: "disposable" })).toEqual([
        "preview",
        "--stack",
        "disposable",
      ]);
    });

    it("goes after the subcommand of stack, state and config commands", () => {
      expect(pulumiArgs(["stack", "output", "--json"])).toEqual([
        "stack",
        "output",
        "--stack",
        "dev",
        "--json",
      ]);
      expect(pulumiArgs(["config", "get", "aws:region"])).toEqual([
        "config",
        "get",
        "--stack",
        "dev",
        "aws:region",
      ]);
      expect(pulumiArgs(["state", "unprotect", "urn"])).toEqual([
        "state",
        "unprotect",
        "--stack",
        "dev",
        "urn",
      ]);
    });

    // Pulumi uses the last stack flag, so the user's must come after the default.
    it.each(["-sdisposable", "-s disposable", "--stack=disposable", "-ysdisposable"])(
      "loses to an explicit %s",
      (flag) => {
        const flagArgs = flag.split(" ");
        expect(pulumiArgs(["preview", ...flagArgs])).toEqual([
          "preview",
          "--stack",
          "dev",
          ...flagArgs,
        ]);
      },
    );

    it.each(["whoami", "about", "stack ls", "stack select dev", "stack rm"])(
      "is not added to %s",
      (command) => {
        const args = command.split(" ");
        expect(pulumiArgs(args)).toEqual(args);
      },
    );
  });

  describe("refusals", () => {
    it.each(["--show-secrets", "--show-secrets=true", "--secrets", "--secrets=true"])(
      "refuses %s with exit 64 before calling op",
      (flag) => {
        const result = run(["stack", "output", flag]);
        expect(result.status).toBe(64);
        expect(result.stderr).toContain(`refuses ${flag}`);
        expect(result.calls("op")).toEqual([]);
      },
    );

    it("refuses an explicit stack that disagrees with $STACK", () => {
      const result = run(["preview", "-s", "disposable"], { STACK: "prod" });
      expect(result.status).toBe(64);
      expect(result.stderr).toContain("STACK=prod disagrees");
      expect(result.calls("op")).toEqual([]);
    });

    it("accepts an explicit stack that matches $STACK", () => {
      expect(pulumiArgs(["preview", "-s", "disposable"], { STACK: "disposable" })).toEqual([
        "preview",
        "--stack",
        "disposable",
        "-s",
        "disposable",
      ]);
    });

    it("refuses a flag before the command", () => {
      const result = run(["--stack", "dev", "preview"]);
      expect(result.status).toBe(64);
      expect(result.calls("op")).toEqual([]);
    });

    it("refuses an op:// passphrase already in the environment", () => {
      const result = run(["preview"], { PULUMI_CONFIG_PASSPHRASE: passphraseRef });
      expect(result.status).toBe(64);
      expect(result.calls("op")).toEqual([]);
    });
  });

  describe("op", () => {
    it("checks the vault, installs, then runs Pulumi with the passphrase reference", () => {
      const result = run(["preview"]);
      expect(result.status).toBe(0);
      expect(result.calls("op")).toEqual([
        ["vault", "get", "Cloud Services", "--format", "json"],
        ["run", "--", "pulumi", "-C", projectDir, "preview", "--stack", "dev"],
      ]);
      // The account comes from Pulumi.yaml; the passphrase is set only for `op run`.
      expect(result.calls("env")).toEqual([
        ["my.1password.com", ""],
        ["my.1password.com", passphraseRef],
      ]);
      expect(result.calls("bun")).toEqual([["install", "--cwd", root, "--frozen-lockfile"]]);
    });

    // Moon's Bun toolchain has already installed the workspace.
    it("skips the install under Moon", () => {
      const result = run(["preview"], { MOON_PROJECT_ID: project });
      expect(result.status).toBe(0);
      expect(result.calls("bun")).toEqual([]);
      expect(result.calls("pulumi")).toHaveLength(1);
    });

    // Masking pipes Pulumi's output, so Pulumi can't prompt or open an editor.
    it.each([
      [["up"], true],
      [["destroy"], true],
      [["refresh"], true],
      [["import", "aws:s3/bucket:Bucket", "b", "id"], true],
      [["cancel"], true],
      [["state", "edit"], true],
      [["preview"], false],
      [["stack", "output"], false],
      [["config", "get", "aws:region"], false],
      [["whoami"], false],
    ])("%j runs unmasked: %s", (args, unmasked) => {
      const result = run(args);
      expect(result.status).toBe(0);
      const opRun = result.calls("op")[1];
      expect(opRun.slice(0, opRun.indexOf("--"))).toEqual(
        unmasked ? ["run", "--no-masking"] : ["run"],
      );
    });
  });
});
