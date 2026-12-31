# Change report

One command shows weak tests and copied code in what you changed:

```sh
scripts/change-report.sh          # since this branch left origin/main
scripts/change-report.sh <base>   # since it left another branch or commit
```

It reports on the commit at `HEAD`, not on uncommitted edits. The pre-push hook
runs it after the Checks pass, and code reviews use the same output.

| Tool                                             | Finds                                 | What to do                                 |
| ------------------------------------------------ | ------------------------------------- | ------------------------------------------ |
| [Crapper](https://github.com/unclebob/crapper)   | Complex functions with few tests      | Simplify the function or test it           |
| [Mutator](https://github.com/unclebob/mutator)   | Changes to the code no test notices   | Add a test that fails with that change     |
| [Dryer](https://github.com/unclebob/dryer)       | Functions that look like another one  | Share the code if both should change together |

Give each finding one answer in the pull request: fixed, test added, or accepted
with a reason. Accepting is normal. A change can survive because it makes no
difference, and two similar functions can have different reasons to change. No
score is a pass mark.

## What it does to a push

| `Change report` line     | Meaning                                                       | Push  |
| ------------------------ | ------------------------------------------------------------- | ----- |
| `Change report for …`    | Everything was checked. Findings, if any, are listed.         | Goes on |
| `INCOMPLETE`             | The time ran out, or the code can't be tested, for example without a `coverage` task. It names what wasn't checked. | Goes on |
| `FAILED`                 | A tool or the tests could not run. It says what to fix.       | Stops |
| `SKIPPED`                | You set the limit to 0.                                       | Goes on |

`CHANGE_REPORT_SECONDS` is the only setting: the time limit, 60 by default.

```sh
CHANGE_REPORT_SECONDS=300 scripts/change-report.sh   # finish a large change
CHANGE_REPORT_SECONDS=0 git push                     # skip only the report
```

The full reports are in `.cache/change-reports/<commit>/`, which Git ignores. Each
run gets its own folder there, so a short run never replaces a complete one.
`summary.txt` has every finding and the whole output of what failed; the terminal
shows the worst ten per tool and the last lines.

## What it covers

TypeScript, Python and Rust functions. It can't read shell or Nix, and top-level
code isn't in a function. The tools also skip tests inside a Rust source file
(`mod tests`), and Mutator skips folders with names such as `build` and `dist`.
The Pulumi projects are mostly top-level declarations,
so for them it says little: rely on their mock tests.

## Add a project

A project with the `bun` tag needs nothing. Any other needs a `test` task and one
`coverage` task in its `moon.yml` that runs the tests and writes LCOV to
`.cache/coverage/lcov.info`. Copy it from
[`vault-access`](../apps/vault-access/moon.yml) (Rust) or
[`scripts`](../scripts/moon.yml) (Python). The report runs only these two tasks,
not their `deps`. To try the new one, with the tools it needs:

```sh
devenv --profile reports shell -- moon run <project>:coverage
```

## How it works

[`scripts/change-report/`](../scripts/change-report/change-report.ts) holds the
code. Its tests run the real tools on throwaway repositories:
`moon run change-report:test`.

- It works in temporary copies of the commit and deletes them, also after Ctrl-C.
  Installed packages come from your checkout. It installs and downloads nothing.
- Each change that Mutator tries runs in a full copy. Mutator's own symlinked
  copies made some tests run the original file, so every change looked unnoticed.
- It runs a project's own tests, so it is as safe as that project's `test` Check.
  At most one test run per four cores, and per 4 GB of memory, goes at a time.
  Tests that fail run once more on their own, in case the machine was busy.
- The tools are pinned in the `reports` devenv profile, which the command enters
  itself. `moon run change-report:test` downloads them when they are missing. They
  don't support Intel Macs.
- A process that a test starts in its own session and never stops stays running,
  as it does after `moon run :test`.
- If the disk fills while Mutator runs the tests, their failures count as
  noticed changes. Free space and run the report again.
