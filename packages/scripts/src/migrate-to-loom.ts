/**
 * The Phase 8 import: a Firestore archive (see `export-firestore`) into the
 * club repo on its PDS and the loom index on Postgres. Needs no Firestore
 * credentials. Dry run unless `--write`; idempotent; resumable.
 *
 *   pnpm --filter @ecc/scripts migrate:loom -- --archive <file>                      # dry run
 *   pnpm --filter @ecc/scripts migrate:loom -- --archive <file> --only a,b           # dry run of two items
 *   pnpm --filter @ecc/scripts migrate:loom -- --archive <file> --only a,b --write --confirm-account <did>
 *
 * Environment (varlock supplies it): ECC_DATABASE_URL or NETLIFY_DB_URL,
 * ECC_SERVICE_DID, ECC_SERVICE_PDS and, to write, ECC_SERVICE_HANDLE (or
 * ECC_SERVICE_IDENTIFIER) and ECC_SERVICE_PASSWORD. See
 * docs/plans/phase-8-import-runbook.md.
 *
 * `--undo --only <ids>` takes a rehearsal back (also a dry run unless --write).
 *
 * Exit code: 0 done, 1 something failed, 2 stopped by a rate limit or the
 * write budget (resume with --skip-existing), 130 interrupted.
 */
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { argv, ids } from "./args.js";
import { Archive } from "./archive.js";
import { Destination } from "./export/destination.js";
import { Boot } from "./import/boot.js";
import { Budget } from "./import/budget.js";
import { Config } from "./import/config.js";
import { Migrate } from "./import/migrate.js";
import { Plan } from "./import/plan.js";
import { Run } from "./import/run.js";
import { Undo } from "./import/undo.js";
import { Summary } from "./import/summary.js";

const { values } = parseArgs({
  args: argv(),
  options: {
    archive: { type: "string" },
    write: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    "confirm-account": { type: "string" },
    only: { type: "string" },
    limit: { type: "string" },
    "skip-existing": { type: "boolean", default: false },
    "missing-sections": { type: "string", default: "tombstone" },
    chunk: { type: "string", default: "25" },
    "pause-ms": { type: "string", default: "2000" },
    budget: { type: "string", default: String(Budget.DEFAULT_PER_HOUR) },
    wait: { type: "boolean", default: false },
    offline: { type: "boolean", default: false },
    show: { type: "string", default: "10" },
    report: { type: "string" },
    undo: { type: "boolean", default: false },
  },
});

function fail(message: string, { code = 1 }: { code?: number } = {}): never {
  console.error(message);
  process.exit(code);
}

const integer = ({
  name,
  raw,
  min = 0,
}: {
  name: string;
  raw: string | undefined;
  min?: number;
}): number | undefined => {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min)
    fail(`--${name} must be a whole number of ${min} or more`);
  return value;
};

if (values.archive === undefined) fail("--archive <file> is required (see export:firestore)");
if (values.write && values["dry-run"]) fail("--write and --dry-run contradict each other");
if (values.write && values.offline)
  fail("--offline is a dry-run option: it never touches the index");
const missingSections = values["missing-sections"];
if (missingSections !== "tombstone" && missingSections !== "skip")
  fail('--missing-sections is "tombstone" or "skip"');

const write = values.write;
/** The command to resume with: the same arguments, minus the ones that would stop it again, plus --skip-existing. */
const resume = `pnpm --filter @ecc/scripts migrate:loom -- ${argv()
  .filter(
    (arg, index, all) =>
      arg !== "--skip-existing" &&
      arg !== "--limit" &&
      all[index - 1] !== "--limit" &&
      !arg.startsWith("--limit="),
  )
  .join(" ")}`;
const log = (line: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${line}`);

const abort = new AbortController();
process.on("SIGINT", () => {
  if (abort.signal.aborted) process.exit(130);
  log("interrupt: finishing the current item (press again to quit now)");
  abort.abort();
});

try {
  // A write run always leaves a report, in the home directory unless told otherwise; never in the repo.
  const requested =
    values.report ??
    (write
      ? join(homedir(), `ecc-import-report-${new Date().toISOString().replace(/[:.]/g, "-")}.json`)
      : undefined);
  const destination = requested === undefined ? undefined : Destination.resolveOut(requested);
  if (destination !== undefined && "error" in destination) fail(destination.error);
  const reportPath = destination?.path;

  const archive = await Archive.read(values.archive);
  const settings = values.offline ? undefined : Config.read(process.env, write ? "write" : "index");
  // Fails before any network call when the account is not the one named.
  const appDid = settings?.appDid ?? process.env.ECC_SERVICE_DID ?? "did:plc:offline";
  Config.assertConfirmed({
    write,
    confirmAccount: values["confirm-account"],
    appDid,
  });

  if (values.undo) {
    if (values.only === undefined) fail("--undo needs --only <ids>");
    const opened = settings === undefined ? undefined : await Boot.open(settings, { write });
    if (opened === undefined) fail("--undo needs the database: drop --offline");
    try {
      const results = await Undo.undo({
        archive,
        appDid,
        client: opened.client,
        only: ids(values.only)!,
        write,
        ...(values["confirm-account"] === undefined
          ? {}
          : { confirmAccount: values["confirm-account"] }),
        log,
      });
      const count = (outcome: Undo.Outcome) => results.filter((r) => r.outcome === outcome).length;
      console.log(
        `${write ? "deleted" : "would delete"} ${write ? count("deleted") : count("would-delete")}, absent ${count("absent")}, kept ${count("kept")}`,
      );
    } finally {
      await opened.close();
    }
    process.exit(0);
  }

  log(
    `mode: ${write ? `WRITE to ${appDid} on ${settings?.service}` : "dry run (nothing is written)"}`,
  );
  const opened = settings === undefined ? undefined : await Boot.open(settings, { write });

  let report: Run.Report;
  try {
    const only = ids(values.only);
    const limit = integer({ name: "limit", raw: values.limit, min: 1 });
    report = await Migrate.execute({
      archive,
      appDid,
      ...(opened === undefined ? {} : { client: opened.client }),
      write,
      ...(values["confirm-account"] === undefined
        ? {}
        : { confirmAccount: values["confirm-account"] }),
      ...(only === undefined ? {} : { only }),
      ...(limit === undefined ? {} : { limit }),
      skipExisting: values["skip-existing"],
      missingSections,
      chunk: integer({ name: "chunk", raw: values.chunk, min: 1 }),
      pauseMs: integer({ name: "pause-ms", raw: values["pause-ms"] }),
      budgetPerHour: integer({ name: "budget", raw: values.budget }),
      wait: values.wait,
      show: integer({ name: "show", raw: values.show }),
      log,
      signal: abort.signal,
    });
  } finally {
    await opened?.close();
  }

  for (const line of Summary.format(report, { resume })) console.log(line);

  if (reportPath !== undefined) {
    writeFileSync(reportPath, JSON.stringify(report, null, 2), { mode: 0o600 });
    log(`report: ${reportPath}`);
  }
  process.exit(Run.exitCode(report));
} catch (error) {
  if (
    error instanceof Config.ConfigError ||
    error instanceof Config.ConfirmError ||
    error instanceof Archive.ArchiveError ||
    error instanceof Plan.UnknownIdsError ||
    error instanceof Undo.UndoError
  )
    fail(`${error.name}: ${error.message}`);
  throw error;
}
