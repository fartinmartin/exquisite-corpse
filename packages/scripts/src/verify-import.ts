/**
 * After an import stage: compare the archive with the index and with the club
 * repo, and round-trip a random sample. Read-only; needs no write credential.
 *
 *   pnpm --filter @ecc/scripts verify:import -- --archive <file> [--only a,b] [--sample 10] [--seed 42]
 *
 * Environment: ECC_DATABASE_URL (or NETLIFY_DB_URL), ECC_SERVICE_DID, ECC_SERVICE_PDS.
 * Pass the same --only / --missing-sections as the import run being checked.
 * Exit code: 0 verified, 1 not.
 */
import { parseArgs } from "node:util";
import { argv } from "./args.js";
import { Archive } from "./archive.js";
import { Boot } from "./import/boot.js";
import { Config } from "./import/config.js";
import { Plan } from "./import/plan.js";
import { Verify } from "./import/verify.js";

const { values } = parseArgs({
  args: argv(),
  options: {
    archive: { type: "string" },
    only: { type: "string" },
    sample: { type: "string", default: "10" },
    seed: { type: "string" },
    "missing-sections": { type: "string", default: "tombstone" },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
if (values.archive === undefined) fail("--archive <file> is required");
const missingSections = values["missing-sections"];
if (missingSections !== "tombstone" && missingSections !== "skip")
  fail('--missing-sections is "tombstone" or "skip"');
const sample = Number(values.sample);
if (!Number.isInteger(sample) || sample < 0) fail("--sample must be a whole number");

/** A small seeded generator, so a sample can be repeated with --seed. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

try {
  const archive = await Archive.read(values.archive);
  const settings = Config.read(process.env, "read");
  const seed =
    values.seed === undefined ? Math.floor(Math.random() * 2 ** 31) : Number(values.seed);
  console.log(`sample seed ${seed} (repeat with --seed ${seed})`);
  const opened = await Boot.open(settings, { write: false });
  try {
    const only = values.only
      ?.split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    const report = await Verify.verify(
      { client: opened.client, appDid: settings.appDid, service: settings.service! },
      {
        archive,
        ...(only === undefined ? {} : { only }),
        missingSections,
        sample,
        random: seeded(seed),
      },
    );
    for (const line of Verify.format(report)) console.log(line);
    process.exit(report.ok ? 0 : 1);
  } finally {
    await opened.close();
  }
} catch (error) {
  if (
    error instanceof Config.ConfigError ||
    error instanceof Archive.ArchiveError ||
    error instanceof Plan.UnknownIdsError
  )
    fail(`${error.name}: ${error.message}`);
  throw error;
}
