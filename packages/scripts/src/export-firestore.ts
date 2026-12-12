/**
 * Read-only export of the Firestore content the Phase 8 import needs, to one
 * JSON archive outside git.
 *
 *   pnpm --filter @ecc/scripts export:firestore [-- --out <path>] [--force]
 *
 * Reads `sections`, `corpses` and `adminActions` and nothing else; it calls no
 * write API (see `src/export/source.ts`). Default path:
 * `~/ecc-firestore-export-<date>.json`. Refuses a path inside a git repo, and
 * an existing file unless `--force`.
 */
import { existsSync, renameSync, rmSync } from "node:fs";
import { parseArgs } from "node:util";
import { argv } from "./args.js";
import { Archive } from "./archive.js";
import { Collect } from "./export/collect.js";
import { Destination } from "./export/destination.js";
import { Source } from "./export/source.js";

const { values } = parseArgs({
  args: argv(),
  options: { out: { type: "string" }, force: { type: "boolean", default: false } },
});

const destination = Destination.resolveOut(values.out);
if ("error" in destination) {
  console.error(destination.error);
  process.exit(1);
}
const { path } = destination;
if (existsSync(path) && !values.force) {
  console.error(`${path} exists: pick another --out, or pass --force to replace it`);
  process.exit(1);
}

const log = (line: string) => console.log(`[export] ${line}`);
const archive = await Collect.collect({ source: Source.firestore(), log });
// Written beside the target and moved into place once it reads back: a failed
// export never leaves a half archive under the real name.
const partial = `${path}.partial`;
rmSync(partial, { force: true });
const bytes = await Archive.write(partial, archive);
const check = await Archive.read(partial);
renameSync(partial, path);
log(
  `wrote ${path} (${(bytes / 1e6).toFixed(1)} MB): ${check.manifest.counts.sections} sections, ${check.manifest.counts.corpses} corpses, ${check.manifest.counts.adminActions} admin actions from ${check.manifest.projectId} ${check.manifest.databaseId}`,
);
process.exit(0);
