{ inputs, pkgs, ... }:
{
  packages = [
    pkgs.moon
    # Bun installs and runs the JS workspaces; Node stays for Pulumi's
    # language host and tools that shell out to node.
    pkgs.bun
    pkgs.nodejs
    pkgs.rtk
    # Lints the repo's shell scripts.
    pkgs.shellcheck
    # Runs the repo's Python tooling tests (scripts:test).
    pkgs.python3
    # Backs up the Obsidian vault (infra/obsidian-backup); its tests need it.
    pkgs.restic
    pkgs.rustc
    pkgs.cargo
    pkgs.rustfmt
    pkgs.clippy
    # The CLI plus the Node.js language host only. pulumi-bin bundles every
    # provider plugin and takes gigabytes of disk; Pulumi fetches the AWS
    # plugin that package.json pins instead.
    pkgs.pulumi
    pkgs.pulumiPackages.pulumi-nodejs
  ];

  profiles = {
    reports.module = ./scripts/reports.nix;
    matt-skills.module.env.MATT_SKILLS_SOURCE = toString inputs.matt-skills;
  };

  env.CODEGRAPH_DIR = ".codegraph";
  env.CODEGRAPH_TELEMETRY = "0";

  enterShell = ''
    if [[ $- == *i* && -z "''${CI:-}" ]]; then
      bash "$DEVENV_ROOT/scripts/setup-shell.sh"
      bash "$DEVENV_ROOT/scripts/install-hooks.sh"
    fi
  '';
}
