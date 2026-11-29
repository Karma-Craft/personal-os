{ pkgs, ... }:
{
  packages = [
    pkgs.moon
    pkgs.nodejs
  ];

  env.CODEGRAPH_TELEMETRY = "0";
}
