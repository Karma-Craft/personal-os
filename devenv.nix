{ pkgs, ... }:
let
  python = pkgs.python3Packages;
  reportTool =
    {
      name,
      rev,
      hash,
      parserModule ? null,
      extraDependencies ? [ ],
      installCheckArgs ? "--help",
      installCheckPattern ? "^Usage: ",
    }:
    python.buildPythonApplication {
      pname = name;
      version = "0.1.0";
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
      ]
      ++ extraDependencies;
      postPatch = pkgs.lib.optionalString (parserModule != null) ''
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
        report=$("$out/bin/${name}" ${installCheckArgs})
        grep -Eq '${installCheckPattern}' <<< "$report"
        runHook postInstallCheck
      '';
    };
  # Mutator imports this package as well as using the same parser bundle.
  crapper = python.toPythonModule (reportTool {
    name = "crapper";
    rev = "fdd0c01387e4211c74b23c2cdd11c06d90883838";
    hash = "sha256-RFink996lOjPiUdQ4Ix/H2IJ201mkDh0q5TdTZSCS0I=";
    parserModule = "src/crapper/languages/treesitter.py";
  });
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
      crapper
      (reportTool {
        name = "dryer";
        rev = "ad371d460854b937039410d2c3889a4da94a753a";
        hash = "sha256-kNe/rYIa7eRrrq3xDEJDIdLXzl9o4iAy4iRDj87tXnk=";
        parserModule = "src/dryer/treesitter.py";
      })
      (reportTool {
        name = "mutator";
        rev = "264dc965fa79b60942018143e7e323b517635a69";
        hash = "sha256-oXmN5enLS0zMfs3gMeL2Njik31l9bmXHt3BSerNeVNY=";
        extraDependencies = [ crapper ];
        installCheckArgs = "--scan --no-coverage src/mutator/model.py";
        installCheckPattern = "^Scan: [1-9][0-9]* mutation sites ";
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
