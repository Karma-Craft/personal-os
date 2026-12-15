{ inputs, lib, pkgs, ... }:
{
  packages = [
    pkgs.moon
    pkgs.nodejs
    pkgs.rtk
    pkgs.rustc
    pkgs.cargo
    pkgs.rustfmt
    pkgs.clippy
    # Source-built CLI (~185 MB) plus the Node.js language host. pulumi-bin
    # bundles every provider plugin (~4.9 GB) and fills CI runner disks.
    pkgs.pulumi
    pkgs.pulumiPackages.pulumi-nodejs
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
  # A 1Password reference, not the passphrase. Run Pulumi as `op run -- pulumi …`
  # so 1Password resolves it for that one command.
  env.PULUMI_CONFIG_PASSPHRASE = "op://Cloud Services/pulumi-passphrase-personal-os/password";

  enterShell = ''
    if [[ $- == *i* && -z "''${CI:-}" ]]; then
      bash "$DEVENV_ROOT/scripts/setup-shell.sh"
    fi
  '';
}
