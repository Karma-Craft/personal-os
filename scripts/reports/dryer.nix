{ pkgs }:
let
  reportTool = import ./report-tool.nix { inherit pkgs; };
in
reportTool {
  name = "dryer";
  rev = "ad371d460854b937039410d2c3889a4da94a753a";
  hash = "sha256-kNe/rYIa7eRrrq3xDEJDIdLXzl9o4iAy4iRDj87tXnk=";
  parserModule = "src/dryer/treesitter.py";
}
