{ pkgs }:
let
  reportTool = import ./report-tool.nix { inherit pkgs; };
in
pkgs.python3Packages.toPythonModule (reportTool {
  name = "crapper";
  rev = "fdd0c01387e4211c74b23c2cdd11c06d90883838";
  hash = "sha256-RFink996lOjPiUdQ4Ix/H2IJ201mkDh0q5TdTZSCS0I=";
  parserModule = "src/crapper/languages/treesitter.py";
})
