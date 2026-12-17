export * as Migrate from "./migrate.js";

import type { Client } from "@ecc/core/server";
import type { Archive } from "../archive.js";
import { Budget } from "./budget.js";
import { Config } from "./config.js";
import { Plan } from "./plan.js";
import { Run } from "./run.js";

export interface Options {
  readonly archive: Archive.Data;
  /** The club account the records go to (`ECC_SERVICE_DID`). */
  readonly appDid: string;
  /** Absent for an offline dry run: the archive is analysed and no index is consulted. */
  readonly client?: Pick<Client.Instance, "Import">;
  readonly write: boolean;
  /** `--confirm-account`: must equal `appDid` for a write run. */
  readonly confirmAccount?: string;
  readonly only?: readonly string[];
  readonly limit?: number;
  readonly skipExisting?: boolean;
  readonly missingSections?: Plan.MissingSections;
  readonly chunk?: number;
  readonly pauseMs?: number;
  /** PDS write points allowed per rolling hour; 0 for no ceiling. */
  readonly budgetPerHour?: number;
  readonly wait?: boolean;
  readonly show?: number;
  readonly clock?: Budget.Clock;
  readonly log?: (line: string) => void;
  readonly signal?: AbortSignal;
}

/**
 * One import run: plan the archive, compare it with the index, then (only with
 * `write`) put what differs. A dry run is the same code with no writer: it
 * cannot write, because it is never given the means to.
 *
 * @throws ConfirmError for `write` without the matching `confirmAccount`
 */
export async function execute(options: Options): Promise<Run.Report> {
  Config.assertConfirmed({
    write: options.write,
    confirmAccount: options.confirmAccount,
    appDid: options.appDid,
  });
  if (options.write && options.client === undefined)
    throw new Config.ConfigError({ reason: "a write run needs a backend" });

  const log = options.log ?? (() => {});
  const clock = options.clock ?? Budget.systemClock;
  const plan = await Plan.build(options.archive, {
    appDid: options.appDid,
    ...(options.only === undefined ? {} : { only: options.only }),
    missingSections: options.missingSections ?? "tombstone",
  });
  log(
    `archive: ${options.archive.manifest.counts.sections} sections, ${options.archive.manifest.counts.corpses} corpses, ${options.archive.manifest.counts.adminActions} admin actions (exported ${options.archive.manifest.exportedAt})`,
  );
  log(
    `plan: ${plan.sections.length} sections, ${plan.corpses.length} corpses, ${plan.audit.length} audit entries; ${plan.problems.length} cannot be imported${plan.partial ? "; audit log left out (--only)" : ""}`,
  );

  const snapshot =
    options.client === undefined
      ? Run.emptySnapshot
      : Run.snapshotOf(await options.client.Import.snapshot());
  if (options.client === undefined)
    log("offline: the index was not consulted, so every item counts as new");

  return Run.run({
    plan,
    snapshot,
    ...(options.write ? { writer: options.client!.Import } : {}),
    skipExisting: options.skipExisting ?? false,
    ...(options.limit === undefined ? {} : { limit: options.limit }),
    chunk: Math.max(1, options.chunk ?? 25),
    pauseMs: options.pauseMs ?? 2000,
    budget: Budget.create({ perHour: options.budgetPerHour ?? Budget.DEFAULT_PER_HOUR, clock }),
    wait: options.wait ?? false,
    clock,
    log,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    show: options.show ?? 10,
  });
}
