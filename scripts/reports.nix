{ pkgs, ... }:
let
  # Mutator imports Crapper as well as using the same parser bundle.
  crapper = import ./reports/crapper.nix { inherit pkgs; };
in
{
  packages = [
    pkgs.python3
    pkgs.python3Packages.coverage
    crapper
    (import ./reports/dryer.nix { inherit pkgs; })
    (import ./reports/mutator.nix { inherit pkgs crapper; })
  ];
}
