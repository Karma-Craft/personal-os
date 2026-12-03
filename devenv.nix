{ inputs, lib, pkgs, ... }:
{
  packages = [
    pkgs.git
    pkgs.moon
    pkgs.nodejs
    pkgs.python3
    pkgs.rtk
    pkgs.rustc
    pkgs.cargo
    pkgs.rustfmt
    pkgs.clippy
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
