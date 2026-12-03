## Version control

Before creating branches, commits, or pull requests, see [version-control.md](docs/agents/version-control.md).

## CI

Before editing workflows or updating action pins, see [ci.md](docs/agents/ci.md).

## Command output

Prefer dedicated tools for exploration. Use the devenv shell's `rtk` for
compact output from supported commands (for example, `rtk git status`). If a
host hook already wraps the command, let it do so rather than adding `rtk`.
For verbatim output, use `rtk bypass git status` in auto-hook environments;
without a hook, run the original command directly (for example, `git status`).
Run unsupported commands directly. Treat nonzero exit codes as failures.

## Agent skills

### Issue tracker
Track this repo’s issues in Linear. Before reading, creating, or updating a ticket, see [issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels
Use the five default triage labels. For their meanings, see [triage-labels.md](docs/agents/triage-labels.md).

### Domain docs
This repo has a single domain context. Before exploring or proposing changes, see [domain.md](docs/agents/domain.md).
