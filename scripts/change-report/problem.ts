/** Something that kept a report from running, and what to do about it. */
export class Problem extends Error {
  readonly fix: string;
  /** The output that shows why. */
  readonly log: string;

  constructor(what: string, fix: string, output = "") {
    super(what);
    this.fix = fix;
    this.log = output.trim();
  }
}
