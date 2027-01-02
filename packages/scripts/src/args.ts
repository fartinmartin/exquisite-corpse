/**
 * The command line without a leading `--`: pnpm 12 forwards `pnpm run script -- --flag`
 * to the script with the `--` still in front, which `parseArgs` would read as "no more options".
 */
/** A comma-separated list without blanks, or `undefined` when the flag was not given. */
export function ids(raw: string | undefined): string[] | undefined {
  return raw
    ?.split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

export function argv(): string[] {
  const args = process.argv.slice(2);
  return args[0] === "--" ? args.slice(1) : args;
}
