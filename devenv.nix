{ pkgs, ... }:
{
  packages = [
    pkgs.moon
    pkgs.nodejs
  ];

  env.CODEGRAPH_DIR = ".codegraph";
  env.CODEGRAPH_TELEMETRY = "0";

  enterShell = ''
    if [[ $- == *i* && -z "''${CI:-}" ]]; then
      bash "$DEVENV_ROOT/setup-shell.sh"
    fi
  '';
}
