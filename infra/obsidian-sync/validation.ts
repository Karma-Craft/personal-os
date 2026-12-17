import { reservedBucketPrefixes } from "./constants";

// The length limit keeps the bucket name, <prefix>-<account>-<region>-an,
// within S3's 63 characters.
export function assertValidNamePrefix(prefix: string): void {
  if (!/^[a-z0-9][a-z0-9-]{0,36}$/.test(prefix)) {
    throw new Error(
      `namePrefix "${prefix}" is invalid: use 1 to 37 lowercase letters, digits or hyphens, starting with a letter or digit.`,
    );
  }
  const reserved = reservedBucketPrefixes.find((p) => prefix.startsWith(p));
  if (reserved) {
    throw new Error(
      `namePrefix "${prefix}" is invalid: S3 reserves bucket names starting with "${reserved}".`,
    );
  }
}
