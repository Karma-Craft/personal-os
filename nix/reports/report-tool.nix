{ pkgs }:
let
  python = pkgs.python3Packages;
in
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
}
