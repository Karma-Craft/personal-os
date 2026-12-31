// Turns what the tools say into findings on the changed functions.
import * as Path from "node:path";
import type { Range } from "./git.ts";
import type { Finding } from "./summary.ts";
import type { Fn, Pair, Scored, Span, Tried } from "./tools.ts";

// The usual CRAP limit. A function of complexity 5 with no tests reaches it.
const crapLimit = 30;

export const isComplexAndUntested = ({ score }: Scored) => score.crap >= crapLimit;

export function complexFinding(source: string, { fn, score }: Scored): Finding {
  const { complexity, coverage, crap } = score;
  return {
    tool: "Crapper",
    file: Path.join(source, fn.file),
    line: fn.from,
    text: `${fn.name}: complexity ${complexity}, ${Math.round(coverage)}% covered, score ${Math.round(crap)}`,
    weight: crap,
  };
}

const place = (span: Span) => `${span.file}:${span["start-line"]}`;

/** Whether a change reaches the lines `from` to `to`. */
export function touches(ranges: Range[] | undefined, from: number, to: number): boolean {
  return ranges?.some((range) => range.from <= to && range.to >= from) ?? false;
}

/** What Mutator found in one file. `reported` are functions Crapper already listed. */
export function changeFindings(
  file: string,
  { survivors, untested }: Tried,
  reported: Set<Fn>,
): Finding[] {
  const perFunction = Map.groupBy(survivors, ({ fn }) => fn);
  return [
    ...survivors.map(({ fn, line, column, original, mutant }) => ({
      tool: "Mutator" as const,
      file,
      line,
      column,
      text: `${fn.name}: ${quote(original)} ${mutant ? `changed to ${quote(mutant)}` : "removed"}`,
      weight: perFunction.get(fn)!.length,
    })),
    ...untested
      .filter(({ fn }) => !reported.has(fn))
      .map(({ fn, count }) => ({
        tool: "Mutator" as const,
        file,
        line: fn.from,
        text: `${fn.name}: ${count} of ${fn.sites} possible changes are on lines no test runs`,
        weight: count,
      })),
  ];
}

const quote = (code: string) => {
  const line = code.replace(/\s+/g, " ").trim();
  return `\`${line.length > 40 ? `${line.slice(0, 39)}…` : line}\``;
};

/** One finding per group of similar functions, placed at a changed one. */
export function copyFindings(pairs: Pair[], files: Map<string, Range[]>): Finding[] {
  const isChanged = (span: Span) =>
    touches(files.get(span.file), span["start-line"], span["end-line"]);
  const findings: Finding[] = [];
  let left = pairs.filter((pair) => isChanged(pair.left) || isChanged(pair.right));
  while (left.length > 0) {
    // Dryer lists the most similar pair first.
    const [{ left: a, right: b, score }] = left;
    const [first, other] = isChanged(a) ? [a, b] : [b, a];
    const group = new Set([place(first), place(other)]);
    for (let size = 0; size !== group.size;) {
      size = group.size;
      for (const pair of left) {
        const places = [place(pair.left), place(pair.right)];
        if (places.some((one) => group.has(one))) for (const one of places) group.add(one);
      }
    }
    left = left.filter((pair) => !group.has(place(pair.left)));
    const more = group.size - 2;
    findings.push({
      tool: "Dryer",
      file: first.file,
      line: first["start-line"],
      text: `${Math.round(score * 100)}% like ${place(other)}${more > 0 ? ` and ${more} more` : ""}`,
      weight: score,
    });
  }
  return findings;
}
