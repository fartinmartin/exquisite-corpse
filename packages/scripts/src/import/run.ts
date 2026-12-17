export * as Run from "./run.js";

import { type Client, Errors, Records } from "@ecc/core/server";
import { Budget } from "./budget.js";
import type { Convert } from "./convert.js";
import { Plan } from "./plan.js";

/** The part of the loom client the import writes through. */
export type Writer = Pick<Client.Instance["Import"], "section" | "corpse" | "state" | "audit">;

/** What the index holds now, by uri (and audit id): what a re-run compares against. */
export interface Snapshot {
  readonly sections: ReadonlyMap<string, string>;
  readonly corpses: ReadonlyMap<string, string>;
  readonly states: ReadonlyMap<string, Client.ImportItemState>;
  readonly audit: ReadonlyMap<string, Client.ImportSnapshot["audit"][number]>;
}

export const emptySnapshot: Snapshot = {
  sections: new Map(),
  corpses: new Map(),
  states: new Map(),
  audit: new Map(),
};

export function snapshotOf(raw: Client.ImportSnapshot): Snapshot {
  return {
    sections: new Map(raw.sections.map((row) => [row.uri, row.cid])),
    corpses: new Map(raw.corpses.map((row) => [row.uri, row.cid])),
    states: new Map(raw.states.map((row) => [row.uri, row])),
    audit: new Map(raw.audit.map((row) => [row.id, row])),
  };
}

export type Outcome =
  | "created"
  | "updated"
  | "unchanged"
  | "state-updated"
  | "skipped-existing"
  | "skipped"
  | "failed"
  | "rate-limited"
  | "not-run";

export const OUTCOMES: readonly Outcome[] = [
  "created",
  "updated",
  "unchanged",
  "state-updated",
  "skipped-existing",
  "skipped",
  "failed",
  "rate-limited",
  "not-run",
];

export interface Result {
  readonly kind: Convert.Kind;
  readonly id: string;
  readonly outcome: Outcome;
  readonly detail?: string;
}

/** Why a run ended before the end of the plan. */
export type Stop = "limit" | "budget" | "rate-limited" | "aborted";

export interface Report {
  readonly dryRun: boolean;
  readonly results: readonly Result[];
  readonly counts: Record<Convert.Kind, Record<Outcome, number>>;
  readonly problems: readonly Convert.Problem[];
  readonly notes: readonly Convert.Note[];
  readonly tombstones: readonly {
    corpse: string;
    type: string;
    sectionId: string;
    reason: string;
  }[];
  readonly stopped?: Stop;
  /** PDS writes this run (sections and corpses created or updated). */
  readonly writes: number;
  /** The repo answered with CIDs other than the ones computed locally. */
  readonly cidDrift: boolean;
}

export interface Options {
  readonly plan: Plan.Plan;
  readonly snapshot: Snapshot;
  /** Present for a write run; a dry run never gets one, so it cannot write. */
  readonly writer?: Writer;
  readonly skipExisting: boolean;
  /** Stop after this many PDS writes. */
  readonly limit?: number;
  /** PDS writes between two pauses. */
  readonly chunk: number;
  readonly pauseMs: number;
  readonly budget: Budget.Budget;
  /** Sleep until the budget has room instead of stopping. */
  readonly wait: boolean;
  readonly clock: Budget.Clock;
  readonly log: (line: string) => void;
  readonly signal?: AbortSignal;
  /** In a dry run, how many items per kind get a line. */
  readonly show: number;
}

/** A 429 from the PDS, however loom wrapped it. */
export function isRateLimited(error: unknown): boolean {
  for (let cause: unknown = error, depth = 0; cause != null && depth < 6; depth += 1) {
    const {
      status,
      error: name,
      message,
    } = cause as {
      status?: number;
      error?: string;
      message?: string;
    };
    if (status === 429 || name === "RateLimitExceeded") return true;
    if (typeof message === "string" && /\b429\b|rate.?limit/i.test(message)) return true;
    cause = (cause as { cause?: unknown }).cause;
  }
  return false;
}

const sameState = (a: Client.ImportItemState | undefined, b: Client.ImportItemState): boolean =>
  (a?.hidden ?? false) === b.hidden &&
  (a?.hiddenBy ?? "") === b.hiddenBy &&
  (a?.legacyLikes ?? 0) === b.legacyLikes;

type Decision = "create" | "update" | "unchanged" | "skip-existing";

function decide(options: {
  existing: string | undefined;
  expected: string;
  skipExisting: boolean;
}): Decision {
  if (options.existing === undefined) return "create";
  if (options.skipExisting) return "skip-existing";
  return options.existing === options.expected ? "unchanged" : "update";
}

const kb = (bytes: number) => `${(bytes / 1000).toFixed(1)} kB`;

export async function run(options: Options): Promise<Report> {
  const { plan, snapshot, writer, log } = options;
  const dryRun = writer === undefined;
  const results: Result[] = [];
  const tombstones: Report["tombstones"][number][] = [];
  const failedSections = new Set<string>();
  /** Section uri → the CID the repo has for it (this run's answer, else the index's, else computed). */
  const cids = new Map<string, string>(snapshot.sections);
  let stopped: Stop | undefined;
  let writes = 0;
  let sinceChunk = 0;
  let cidDrift = false;
  const shown = { section: 0, corpse: 0, audit: 0 };

  const record = (result: Result, line: string) => {
    results.push(result);
    if (dryRun && shown[result.kind] >= options.show) return;
    shown[result.kind] += 1;
    log(line);
  };
  const total = plan.sections.length + plan.corpses.length + plan.audit.length;
  // `results` starts with the problems, which are not part of the total
  const position = () => `[${results.length - plan.problems.length + 1}/${total}]`;

  for (const problem of plan.problems) {
    results.push({
      kind: problem.kind,
      id: problem.id,
      outcome: "skipped",
      detail: problem.reason,
    });
    log(`skip ${problem.kind} ${problem.id}: ${problem.reason}`);
  }

  /** Whether another PDS write may happen now; sets `stopped` and returns false when not. */
  const mayWrite = async (cost: number): Promise<boolean> => {
    if (options.signal?.aborted) {
      stopped = "aborted";
      return false;
    }
    if (options.limit !== undefined && writes >= options.limit) {
      stopped = "limit";
      return false;
    }
    const wait = options.budget.msUntilAvailable(cost);
    if (wait > 0 && !dryRun) {
      if (!options.wait) {
        stopped = "budget";
        return false;
      }
      log(`budget: waiting ${Math.ceil(wait / 1000)}s for room in the PDS write budget`);
      await options.clock.sleep(wait);
    }
    return true;
  };

  /** After a PDS write: the chunk pause. */
  const afterWrite = async (cost: number) => {
    options.budget.spend(cost);
    writes += 1;
    sinceChunk += 1;
    if (sinceChunk >= options.chunk) {
      sinceChunk = 0;
      log(
        `chunk done: ${writes} written this run${options.pauseMs > 0 ? `; pausing ${options.pauseMs} ms` : ""}`,
      );
      if (options.pauseMs > 0) await options.clock.sleep(options.pauseMs);
    }
  };

  /** Runs one PDS write; returns its answer, or records a failure or a rate limit. */
  const attempt = async <T>(
    kind: Convert.Kind,
    id: string,
    write: () => Promise<T>,
  ): Promise<{ readonly value: T } | undefined> => {
    try {
      return { value: await write() };
    } catch (error) {
      if (isRateLimited(error)) {
        stopped = "rate-limited";
        results.push({ kind, id, outcome: "rate-limited" });
        log(`rate limited at ${kind} ${id}: the PDS refused more writes`);
      } else {
        const detail = Errors.message(error);
        results.push({ kind, id, outcome: "failed", detail });
        log(`FAILED ${kind} ${id}: ${detail}`);
      }
      return undefined;
    }
  };

  const lineFor = ({
    kind,
    id,
    what,
    extra = "",
  }: {
    kind: string;
    id: string;
    what: string;
    extra?: string;
  }) =>
    `${position()} ${dryRun ? "would " : ""}${kind} ${id} ${what}${extra === "" ? "" : ` ${extra}`}`;

  // ---------------------------------------------------------------- sections
  for (const section of plan.sections) {
    if (stopped !== undefined) break;
    const existing = snapshot.sections.get(section.uri);
    const decision = decide({
      existing,
      expected: section.cid,
      skipExisting: options.skipExisting,
    });
    cids.set(section.uri, existing !== undefined && decision !== "update" ? existing : section.cid);

    if (decision === "skip-existing" || decision === "unchanged") {
      if (decision === "unchanged" && !sameState(snapshot.states.get(section.uri), section.state)) {
        if (writer !== undefined) {
          const done = await attempt("section", section.id, () =>
            writer.state({ uri: section.uri, ...section.state }),
          );
          if (done === undefined) continue;
        }
        record(
          { kind: "section", id: section.id, outcome: "state-updated" },
          lineFor({ kind: "section", id: section.id, what: "state updated" }),
        );
        continue;
      }
      record(
        {
          kind: "section",
          id: section.id,
          outcome: decision === "unchanged" ? "unchanged" : "skipped-existing",
        },
        lineFor({
          kind: "section",
          id: section.id,
          what: decision === "unchanged" ? "unchanged" : "exists, skipped",
        }),
      );
      continue;
    }

    if (!(await mayWrite(Budget.COST.section))) break;
    const outcome = decision === "create" ? "created" : "updated";
    if (writer === undefined) {
      record(
        { kind: "section", id: section.id, outcome },
        lineFor({
          kind: "section",
          id: section.id,
          what: outcome === "created" ? "create" : "update",
          extra: kb(section.bytes),
        }),
      );
      writes += 1;
      continue;
    }
    const attempted = await attempt("section", section.id, () =>
      writer.section({
        rkey: section.rkey,
        type: section.type,
        title: section.title,
        artist: section.artist,
        drawingJson: section.drawingJson,
        createdAt: section.createdAt,
        ...section.state,
      }),
    );
    if (attempted === undefined) {
      if (stopped === undefined) failedSections.add(section.id);
      continue;
    }
    const written = attempted.value;
    cids.set(section.uri, written.cid);
    if (written.cid !== section.cid && !cidDrift) {
      cidDrift = true;
      log(
        `note: the repo's CID for ${section.id} differs from the locally computed one; a re-run will rewrite records instead of reporting them unchanged`,
      );
    }
    record(
      { kind: "section", id: section.id, outcome },
      lineFor({ kind: "section", id: section.id, what: outcome, extra: kb(section.bytes) }),
    );
    await afterWrite(Budget.COST.section);
  }

  // ----------------------------------------------------------------- corpses
  for (const corpse of plan.corpses) {
    if (stopped !== undefined) break;
    const resolved = Plan.resolve(corpse, { plan, cids, failed: failedSections });
    if ("skip" in resolved) {
      record(
        { kind: "corpse", id: corpse.id, outcome: "skipped", detail: resolved.skip },
        `${position()} corpse ${corpse.id} skipped: ${resolved.skip}`,
      );
      continue;
    }
    const input = {
      title: corpse.title,
      createdAt: corpse.createdAt,
      top: resolved.refs.top,
      mid: resolved.refs.mid,
      bot: resolved.refs.bot,
    };
    const expected = await Records.expectedCorpseCid(input);
    const existing = snapshot.corpses.get(corpse.uri);
    const decision = decide({ existing, expected, skipExisting: options.skipExisting });
    const tombstoned = resolved.tombstones.map((t) => t.type).join("+");
    for (const t of resolved.tombstones)
      tombstones.push({
        corpse: corpse.id,
        type: t.type,
        sectionId: t.sectionId,
        reason: t.reason,
      });
    const extra = tombstoned === "" ? "" : `(tombstone: ${tombstoned})`;

    if (decision === "skip-existing" || decision === "unchanged") {
      if (decision === "unchanged" && !sameState(snapshot.states.get(corpse.uri), corpse.state)) {
        if (writer !== undefined) {
          const done = await attempt("corpse", corpse.id, () =>
            writer.state({ uri: corpse.uri, ...corpse.state }),
          );
          if (done === undefined) continue;
        }
        record(
          { kind: "corpse", id: corpse.id, outcome: "state-updated" },
          lineFor({ kind: "corpse", id: corpse.id, what: "state updated" }),
        );
        continue;
      }
      record(
        {
          kind: "corpse",
          id: corpse.id,
          outcome: decision === "unchanged" ? "unchanged" : "skipped-existing",
        },
        lineFor({
          kind: "corpse",
          id: corpse.id,
          what: decision === "unchanged" ? "unchanged" : "exists, skipped",
          extra,
        }),
      );
      continue;
    }

    if (!(await mayWrite(Budget.COST.corpse))) break;
    const outcome = decision === "create" ? "created" : "updated";
    if (writer === undefined) {
      record(
        { kind: "corpse", id: corpse.id, outcome },
        lineFor({
          kind: "corpse",
          id: corpse.id,
          what: outcome === "created" ? "create" : "update",
          extra,
        }),
      );
      writes += 1;
      continue;
    }
    const attempted = await attempt("corpse", corpse.id, () =>
      writer.corpse({
        rkey: corpse.rkey,
        title: corpse.title,
        createdAt: corpse.createdAt,
        topUri: input.top.uri,
        topCid: input.top.cid,
        midUri: input.mid.uri,
        midCid: input.mid.cid,
        botUri: input.bot.uri,
        botCid: input.bot.cid,
        ...corpse.state,
      }),
    );
    if (attempted === undefined) continue;
    const written = attempted.value;
    if (written.cid !== expected && !cidDrift) {
      cidDrift = true;
      log(`note: the repo's CID for corpse ${corpse.id} differs from the locally computed one`);
    }
    record(
      { kind: "corpse", id: corpse.id, outcome },
      lineFor({ kind: "corpse", id: corpse.id, what: outcome, extra }),
    );
    await afterWrite(Budget.COST.corpse);
  }

  // ------------------------------------------------------------------- audit
  // Database rows only: no PDS call, so no budget or chunking.
  for (const entry of plan.audit) {
    if (options.signal?.aborted) stopped ??= "aborted";
    if (stopped !== undefined) break;
    const existing = snapshot.audit.get(entry.input.id);
    const same =
      existing !== undefined &&
      (Object.keys(entry.input) as (keyof Client.ImportAuditInput)[]).every(
        (key) => (existing as unknown as Record<string, unknown>)[key] === entry.input[key],
      );
    if (same) {
      record(
        { kind: "audit", id: entry.id, outcome: "unchanged" },
        lineFor({ kind: "audit", id: entry.id, what: "unchanged" }),
      );
      continue;
    }
    if (writer !== undefined) {
      const done = await attempt("audit", entry.id, () => writer.audit(entry.input));
      if (done === undefined) continue;
    }
    record(
      { kind: "audit", id: entry.id, outcome: existing === undefined ? "created" : "updated" },
      lineFor({
        kind: "audit",
        id: entry.id,
        what: existing === undefined ? "create" : "update",
        extra: `${entry.input.action}`,
      }),
    );
  }

  // ---------------------------------------------------------------- the rest
  if (stopped !== undefined) {
    const done = new Set(results.map((result) => `${result.kind}:${result.id}`));
    const remaining = [
      ...plan.sections.map((item) => ["section", item.id] as const),
      ...plan.corpses.map((item) => ["corpse", item.id] as const),
      ...plan.audit.map((item) => ["audit", item.id] as const),
    ].filter(([kind, id]) => !done.has(`${kind}:${id}`));
    for (const [kind, id] of remaining) results.push({ kind, id, outcome: "not-run" });
  }

  const counts = Object.fromEntries(
    (["section", "corpse", "audit"] as const).map((kind) => [
      kind,
      Object.fromEntries(OUTCOMES.map((outcome) => [outcome, 0])),
    ]),
  ) as Report["counts"];
  for (const result of results) counts[result.kind][result.outcome] += 1;

  return {
    dryRun,
    results,
    counts,
    problems: plan.problems,
    notes: plan.notes,
    tombstones,
    ...(stopped === undefined ? {} : { stopped }),
    writes,
    cidDrift,
  };
}

/** The exit code a report earns: 0 clean, 1 failures, 2 stopped by a rate limit or the budget. */
export function exitCode(report: Report): number {
  if (Object.values(report.counts).some((row) => row.failed > 0)) return 1;
  if (report.stopped === "rate-limited" || report.stopped === "budget") return 2;
  if (report.stopped === "aborted") return 130;
  return 0;
}
