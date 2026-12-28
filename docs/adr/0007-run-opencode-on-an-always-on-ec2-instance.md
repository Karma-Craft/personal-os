---
status: accepted
date: "2026-12-04, 2026-12-07, 2026-12-21"
---

# Run OpenCode on an always-on NixOS EC2 instance

A small x86 instance (currently `t3.micro`) in `us-east-1` runs OpenCode as an always-on server, so the owner can use it from the iPhone app when the laptops are off. It runs NixOS from nix-config's provider-neutral `cloud-vm` host plus an AWS-specific `hardware-aws.nix`. x86 matches the owner's PC, which builds the system and pushes it to the host; the host never builds its own configuration. On ARM, every package missing from the binary cache would build under emulation.
