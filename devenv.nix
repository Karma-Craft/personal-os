{ pkgs, ... }:
{
  packages = [
    pkgs.moon
    pkgs.nodejs
    pkgs.rtk
  ];

  profiles.reports.module = ./scripts/reports.nix;

  env.CODEGRAPH_DIR = ".codegraph";
  env.CODEGRAPH_TELEMETRY = "0";

  enterShell = ''
    if [[ $- == *i* && -z "''${CI:-}" ]]; then
      bash "$DEVENV_ROOT/scripts/setup-shell.sh"
    fi
  '';
}
