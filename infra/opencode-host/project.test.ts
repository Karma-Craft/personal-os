// Checks the committed files themselves, not the program: the account limit
// and the promise that this public project holds no private value.
import { readdirSync, readFileSync } from "node:fs";
import * as Path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const readYaml = (file: string) => parse(readFileSync(Path.join(__dirname, file), "utf8"));

describe("Pulumi.yaml", () => {
  const project = readYaml("Pulumi.yaml");

  // The mock helper can't read structured config, so the program's tests run
  // with an invented account and this checks the real one.
  it("limits the AWS provider to the one account, in us-east-2", () => {
    expect(project.config["aws:allowedAccountIds"]).toEqual({ value: ["786875389117"] });
    expect(project.config["aws:region"]).toBe("us-east-2");
  });

  it("isn't overridden by the dev stack", () => {
    const stackConfig = readYaml("Pulumi.dev.yaml").config ?? {};
    expect(stackConfig).not.toHaveProperty(["aws:allowedAccountIds"]);
    expect(stackConfig).not.toHaveProperty(["aws:region"]);
  });

  it("keeps state in the shared bucket, encrypted with this project's own passphrase", () => {
    expect(project.backend.url).toBe(
      "s3://pulumi-state-786875389117-us-east-2-an?region=us-east-2",
    );
    expect(project.passphraseItem).toBe("pulumi-passphrase-opencode-host");
  });
});

// Written so that no pattern matches its own source text in this file.
const privateValues: Record<string, RegExp> = {
  "an email address": /[\w.%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/i,
  "a tailnet name": /\.ts\.net\b/i,
  "a Tailscale IPv4 address": /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/,
  "a Tailscale IPv6 address": /fd7a:(?:115c):a1e0/i,
  "an SSH public key": /\bAAAA[BCEG][\w+/=]{16,}/,
  "a private key": /-{5}BEGIN [A-Z ]*PRIVATE KEY/,
};

const privateValuesIn = (text: string) =>
  Object.keys(privateValues).filter((name) => privateValues[name].test(text));

describe("private values", () => {
  // Assembled from parts, so the scan below doesn't find them here.
  it.each([
    ["an email address", ["owner", "example.com"].join("@")],
    ["a tailnet name", ["host.tail1234", "ts", "net"].join(".")],
    ["a Tailscale IPv4 address", ["100", "64", "0", "1"].join(".")],
    ["a Tailscale IPv4 address", ["100", "127", "255", "254"].join(".")],
    ["a Tailscale IPv6 address", ["fd7a", "115c", "a1e0", "", "1"].join(":")],
    ["an SSH public key", `ssh-ed25519 ${"AAAA"}C3NzaC1lZDI1NTE5AAAAIInvented`],
    ["an SSH public key", `ssh-rsa ${"AAAA"}B3NzaC1yc2EAAAADAQABAAABAQInvented`],
    ["a private key", `${"-".repeat(5)}BEGIN OPENSSH PRIVATE KEY`],
  ])("recognises %s", (name, text) => {
    expect(privateValuesIn(text)).toEqual([name]);
  });

  it("are in no file of this project", () => {
    const files = readdirSync(__dirname, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => Path.relative(__dirname, Path.join(entry.parentPath, entry.name)))
      .filter((file) => !file.split(Path.sep).includes("node_modules"));
    expect(files).toEqual(expect.arrayContaining(["Pulumi.yaml", "project.test.ts"]));

    const found = files.flatMap((file) =>
      privateValuesIn(readFileSync(Path.join(__dirname, file), "utf8")).map(
        (name) => `${file}: ${name}`,
      ),
    );
    expect(found).toEqual([]);
  });
});
