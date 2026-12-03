"""Run all Cargo tests without silent skips and require path_validation tests."""

import re
import subprocess
import sys


SUMMARY = re.compile(
    r"^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; "
    r"(\d+) measured; (\d+) filtered out; finished in [0-9.]+s$",
)
RUNNING = re.compile(r"running (\d+) tests?")


def valid_summary(output, *, named_target=True):
    groups = 0
    running = None
    total_passed = 0
    for line in output.splitlines():
        if line.startswith("running "):
            match = RUNNING.fullmatch(line)
            if match is None or running is not None:
                return False
            running = int(match.group(1))
        elif line.startswith("test result:"):
            match = SUMMARY.fullmatch(line)
            if match is None or running is None:
                return False
            passed, failed, ignored, measured, filtered = map(int, match.groups())
            if failed or ignored or measured or filtered or passed != running:
                return False
            total_passed += passed
            groups += 1
            running = None
    return running is None and groups > 0 and (
        not named_target or (groups == 1 and total_passed > 0)
    )


def main():
    try:
        full = subprocess.run(
            ["cargo", "test", "--offline", "--locked"],
            check=True, stdout=subprocess.PIPE, text=True,
        )
        print(full.stdout, end="")
        if not valid_summary(full.stdout, named_target=False):
            print("Expected full Cargo suite summaries with no ignored or filtered tests",
                  file=sys.stderr)
            return 1
        result = subprocess.run(
            ["cargo", "test", "--offline", "--locked", "--test", "path_validation"],
            check=True, stdout=subprocess.PIPE, text=True,
        )
    except subprocess.CalledProcessError as error:
        print(error.stdout or "", end="", flush=True)
        print(f"Cargo test failed: {error}", file=sys.stderr)
        return 1
    except (OSError, UnicodeError) as error:
        print(f"Cargo test failed: {error}", file=sys.stderr)
        return 1
    print(result.stdout, end="")
    if not valid_summary(result.stdout):
        print("Expected a nonempty path_validation suite with no ignored or filtered tests",
              file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
