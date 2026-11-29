{ pkgs, ... }:
let
  python = pkgs.python3Packages;
  reportTool =
    {
      name,
      rev,
      hash,
      parserModule,
    }:
    python.buildPythonApplication {
      pname = name;
      version = "0.1.0-${builtins.substring 0 7 rev}";
      pyproject = true;
      src = pkgs.fetchFromGitHub {
        owner = "unclebob";
        repo = name;
        inherit rev hash;
      };
      build-system = [ python.setuptools ];
      dependencies = [
        python.tree-sitter
        python.tree-sitter-language-pack
      ];
      postPatch = ''
        # Nix supplies the parser bundle. Upstream's explicit download checks GitHub.
        substituteInPlace ${parserModule} \
          --replace-fail 'import download, get_parser' 'import get_parser' \
          --replace-fail '    download([language])' ""
      '';
      # Exercise the installed entry point without invoking the upstream venv launcher.
      nativeInstallCheckInputs = [ python.python ];
      doInstallCheck = true;
      installCheckPhase = ''
        runHook preInstallCheck
        "$out/bin/${name}" --help >/dev/null
        runHook postInstallCheck
      '';
    };
in
{
  packages = [
    pkgs.moon
    pkgs.nodejs
  ];

  profiles.reports.module = {
    packages = [
      pkgs.python3
      python.coverage
      (reportTool {
        name = "crapper";
        rev = "fdd0c01387e4211c74b23c2cdd11c06d90883838";
        hash = "sha256-RFink996lOjPiUdQ4Ix/H2IJ201mkDh0q5TdTZSCS0I=";
        parserModule = "src/crapper/languages/treesitter.py";
      })
      (reportTool {
        name = "dryer";
        rev = "ad371d460854b937039410d2c3889a4da94a753a";
        hash = "sha256-kNe/rYIa7eRrrq3xDEJDIdLXzl9o4iAy4iRDj87tXnk=";
        parserModule = "src/dryer/treesitter.py";
      })
    ];
  };

  env.CODEGRAPH_DIR = ".codegraph";
  env.CODEGRAPH_TELEMETRY = "0";

  enterShell = ''
    if [[ $- == *i* && -z "''${CI:-}" ]]; then
      bash "$DEVENV_ROOT/setup-shell.sh"
    fi
  '';
}
