{ pkgs, crapper }:
let
  reportTool = import ./report-tool.nix { inherit pkgs; };
in
reportTool {
  name = "mutator";
  rev = "264dc965fa79b60942018143e7e323b517635a69";
  hash = "sha256-oXmN5enLS0zMfs3gMeL2Njik31l9bmXHt3BSerNeVNY=";
  extraDependencies = [ crapper ];
  installCheckArgs = "--scan --no-coverage src/mutator/model.py";
  installCheckPattern = "^Scan: [1-9][0-9]* mutation sites ";
}
