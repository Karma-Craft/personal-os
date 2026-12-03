"""Run all Cargo tests and require a nonempty, unignored integration target."""

import re
import subprocess
import sys


SUMMARY = re.compile(
    r"^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; "
    r"(\d+) measured; (\d+) filtered out; finished in [0-9.]+s$",
    re.MULTILINE,
)


def valid_summary(output):
    matches = SUMMARY.findall(output)
    if len(matches) != 1:
        return False
    passed, failed, ignored, measured, filtered = map(int, matches[0])
    return passed > 0 and failed == ignored == measured == filtered == 0


def main():
    try:
        subprocess.run(["cargo", "test", "--offline", "--locked"], check=True)
        result = subprocess.run(
            ["cargo", "test", "--offline", "--locked", "--test", "path_validation"],
            check=True, stdout=subprocess.PIPE, text=True,
        )
    except (OSError, subprocess.CalledProcessError, UnicodeError) as error:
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
