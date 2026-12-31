"""Fail on a relative link or anchor in tracked Markdown that does not resolve.

Run from anywhere inside the repository. External URLs are not checked. File
contents come from the working tree; only tracked files count as targets.
"""

import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import unquote

FENCE = re.compile(r"^\s*(`{3,}|~{3,})(.*)$")
# One pattern, so whichever opens first wins: a `<!--` inside code is code.
COMMENT_OR_CODE = re.compile(
    r"(<!--.*?-->)|(?<!`)(`+)(?!`)(?:(?!\n\s*\n).)+?(?<!`)\2(?!`)", re.S
)
INLINE_LINK = re.compile(r"\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+(?:\"[^\"\n]*\"|'[^'\n]*'|\([^)\n]*\)))?\s*\)")
REFERENCE = re.compile(r"^ {0,3}\[(?!\^)[^\]\n]+\]:\s*(<[^>\n]*>|\S+)", re.M)
HEADING = re.compile(r"^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$", re.M)
HTML_ANCHOR = re.compile(r"<a\s[^>]*?(?:id|name)=\"([^\"]+)\"")
SCHEME = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*:")


def git(*args):
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout


def blank(match):
    """Erase a match but keep its newlines, so line numbers stay right."""
    return re.sub(r"[^\n]", " ", match.group(0))


def without_fences(text):
    """Blank the fenced blocks. Also return an unclosed fence's line, or None."""
    fence, opened = None, None
    lines = []
    for number, line in enumerate(text.split("\n"), 1):
        match = FENCE.match(line)
        if fence is None:
            # A backtick fence's info string has no backticks: ```a``` is a span.
            if match and not (match.group(1)[0] == "`" and "`" in match.group(2)):
                fence, opened = match.group(1), number
                lines.append("")
            else:
                lines.append(line)
            continue
        if match and match.group(1).startswith(fence) and not match.group(2).strip():
            fence, opened = None, None
        lines.append("")
    return "\n".join(lines), opened


def slugs(text):
    """The anchors GitHub gives this Markdown."""
    text, _ = without_fences(text)
    text = COMMENT_OR_CODE.sub(lambda m: blank(m) if m.group(1) else m.group(0), text)
    found = set(HTML_ANCHOR.findall(text))
    seen = {}
    for heading in HEADING.findall(text):
        heading = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", heading)
        slug = re.sub(r"[^\w\- ]", "", heading.strip().lower()).replace(" ", "-")
        count = seen.get(slug, 0)
        seen[slug] = count + 1
        found.add(f"{slug}-{count}" if count else slug)
    return found


def main():
    os.chdir(git("rev-parse", "--show-toplevel").rstrip("\n"))
    tracked = set(filter(None, git("ls-files", "-z").split("\0")))
    directories = {str(parent) for name in tracked for parent in Path(name).parents}
    broken = []
    for name in sorted(tracked):
        source = Path(name)
        if source.suffix != ".md" or not source.is_file():
            continue
        text, unclosed = without_fences(source.read_text(encoding="utf-8"))
        if unclosed:
            # Everything after it would go unchecked.
            broken.append(f"{name}:{unclosed}: unclosed code fence")
        text = COMMENT_OR_CODE.sub(blank, text)
        for match in sorted(
            [*INLINE_LINK.finditer(text), *REFERENCE.finditer(text)], key=lambda m: m.start()
        ):
            link = match.group(1).strip("<>")
            if not link or SCHEME.match(link) or link.startswith("//"):
                continue
            path, _, anchor = unquote(link).partition("#")
            if path.startswith("/"):
                target = os.path.normpath(path.lstrip("/"))
            elif path:
                target = os.path.normpath(source.parent / path)
            else:
                target = name
            where = f"{name}:{text.count(chr(10), 0, match.start()) + 1}"
            if target not in tracked and target not in directories:
                broken.append(f"{where}: no tracked file at {link}")
            elif anchor and target.endswith(".md") and target in tracked:
                if anchor not in slugs(Path(target).read_text(encoding="utf-8")):
                    broken.append(f"{where}: no heading for {link}")
    if broken:
        print("\n".join(broken), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
