{ pkgs, ... }:
let
  # Mutator imports Crapper as well as using the same parser bundle.
  crapper = import ./reports/crapper.nix { inherit pkgs; };
in
{
  packages = [
    # One interpreter with coverage.py installed, so it also measures the Python
    # subprocesses that a test starts with `sys.executable`.
    (pkgs.python3.withPackages (python: [ python.coverage ]))
    pkgs.cargo-llvm-cov
    # The change report finds the processes to stop with it.
    pkgs.unixtools.ps
    pkgs.llvmPackages_23.llvm
    crapper
    (import ./reports/dryer.nix { inherit pkgs; })
    (import ./reports/mutator.nix { inherit pkgs crapper; })
  ];
}
