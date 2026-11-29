{ pkgs, ... }:
{
  packages = [
    pkgs.moon
    pkgs.codegraph
  ];

  env.CODEGRAPH_DIR = ".codegraph";
  env.CODEGRAPH_TELEMETRY = "0";

  enterShell = ''
    if [[ $- == *i* && ''${PERSONAL_OS_SKIP_CODEGRAPH:-0} != 1 ]]; then
      (
        cd -- "$DEVENV_ROOT" || exit 1
        if [[ -f .codegraph/codegraph.db ]]; then
          ${pkgs.codegraph}/bin/codegraph sync
        else
          ${pkgs.codegraph}/bin/codegraph init --yes
        fi
      ) || printf '%s\n' 'Warning: CodeGraph indexing failed; continuing without a current index.' >&2
    fi
  '';
}
