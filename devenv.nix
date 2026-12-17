{ inputs, lib, pkgs, ... }:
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
    # Backs up the Obsidian vault (infra/obsidian-backup); its tests need it.
    pkgs.restic
    pkgs.rustc
    pkgs.cargo
    pkgs.rustfmt
    pkgs.clippy
    # The CLI plus the Node.js language host only. pulumi-bin bundles every
    # provider plugin and fills CI runner disks; Pulumi fetches the AWS
    # plugin that package.json pins instead.
    pkgs.pulumi
    pkgs.pulumiPackages.pulumi-nodejs
    # Run .github/workflows/ci.yml locally (`moon run scripts:act`). act
    # needs a Docker engine: a Colima VM, which requires the Docker CLI.
    pkgs.act
    pkgs.colima
    pkgs.docker-client
  ];

  profiles = {
    # The changed-path check does not need the workspace's project tools.
    ci.module.packages = lib.mkForce [
      pkgs.git
      pkgs.python3
    ];
    reports.module = ./scripts/reports.nix;
    matt-skills.module.env.MATT_SKILLS_SOURCE = toString inputs.matt-skills;
  };

  env.CODEGRAPH_DIR = ".codegraph";
  env.CODEGRAPH_TELEMETRY = "0";

  enterShell = ''
    if [[ $- == *i* && -z "''${CI:-}" ]]; then
      bash "$DEVENV_ROOT/scripts/setup-shell.sh"
    fi
  '';
}
