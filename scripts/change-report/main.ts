// The command line. Run it through scripts/change-report.sh.
import * as Path from "node:path";
import { changeReport } from "./change-report.ts";

const [base, ...rest] = process.argv.slice(2);
if (base?.startsWith("-") || rest.length > 0) {
  console.error(`Usage: scripts/change-report.sh [base]

Reports on the functions changed since HEAD left base (default: origin/main).
CHANGE_REPORT_SECONDS sets the time limit (default: 60); 0 skips the report.`);
  process.exit(2);
}

const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => stop.abort());
}
process.exitCode = await changeReport({
  root: Path.resolve(import.meta.dirname, "../.."),
  base,
  env: process.env,
  signal: stop.signal,
  print: (text) => console.log(text),
});
