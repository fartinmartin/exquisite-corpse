export * as Plan from "./plan.js";

import { cidForBlob } from "@loom-sdk/app";
import { Collections, type Records } from "@ecc/core/server";
import type { Archive } from "../archive.js";
import { Convert } from "./convert.js";

/**
 * What an archive turns into: every section, corpse and audit entry that can
 * be imported, and every one that cannot (with the reason). No I/O: the same
 * plan is what a dry run reports and what a write run executes.
 */

/** What happens to a corpse whose section cannot be imported (it is not in the archive, or it failed to convert). */
export type MissingSections = "tombstone" | "skip";

export interface Options {
  readonly appDid: string;
  /** Section and corpse ids to import (a corpse brings its sections). Omit for everything. */
  readonly only?: readonly string[];
  readonly missingSections: MissingSections;
}

export interface Plan {
  readonly appDid: string;
  readonly missingSections: MissingSections;
  readonly sections: readonly Convert.SectionCandidate[];
  readonly corpses: readonly Convert.CorpseCandidate[];
  readonly audit: readonly Convert.AuditCandidate[];
  readonly problems: readonly Convert.Problem[];
  /** Imported with an adjustment (a cut title, a missing date, a blank drawing). */
  readonly notes: readonly Convert.Note[];
  /** Why each section of the archive is not importable, by id. */
  readonly unavailable: ReadonlyMap<string, string>;
  /** The strongRef CID of a section that is not there: the CID of zero bytes. */
  readonly placeholderCid: string;
  /** Set when `only` was given: the audit log is not part of a partial import. */
  readonly partial: boolean;
}

export class UnknownIdsError extends Error {
  override readonly name = "UnknownIdsError";
  constructor(readonly ids: readonly string[]) {
    super(`not a section or corpse id in the archive: ${ids.join(", ")}`);
  }
}

const byDate = <T extends { createdAt: string; id: string }>(a: T, b: T) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

export async function build(archive: Archive.Data, options: Options): Promise<Plan> {
  const { appDid } = options;
  const sectionIds = new Set(archive.sections.map((item) => item.id));
  const corpseIds = new Set(archive.corpses.map((item) => item.id));

  const only = options.only === undefined ? undefined : new Set(options.only);
  if (only !== undefined) {
    const unknown = [...only].filter((id) => !sectionIds.has(id) && !corpseIds.has(id));
    if (unknown.length > 0) throw new UnknownIdsError(unknown);
  }
  // A corpse brings the sections it points at, so one id is a whole, viewable item.
  const wanted = (id: string, kind: "section" | "corpse"): boolean => {
    if (only === undefined || only.has(id)) return true;
    if (kind === "corpse") return false;
    return archive.corpses.some(
      (corpse) => only.has(corpse.id) && Object.values(corpse.sections).includes(id),
    );
  };

  const problems: Convert.Problem[] = [];
  const notes: Convert.Note[] = [];
  const unavailable = new Map<string, string>();
  const noteAll = (item: { kind: Convert.Kind; id: string; notes: readonly string[] }) => {
    for (const message of item.notes) notes.push({ kind: item.kind, id: item.id, message });
  };

  const sections: Convert.SectionCandidate[] = [];
  for (const item of archive.sections) {
    const converted = await Convert.section(item, { appDid });
    if ("reason" in converted) {
      unavailable.set(item.id, converted.reason);
      if (wanted(item.id, "section")) problems.push(converted);
    } else if (wanted(item.id, "section")) {
      sections.push(converted);
      noteAll(converted);
    }
  }

  const corpses: Convert.CorpseCandidate[] = [];
  for (const item of archive.corpses) {
    if (!wanted(item.id, "corpse")) continue;
    const converted = Convert.corpse(item, { appDid });
    if ("reason" in converted) problems.push(converted);
    else {
      corpses.push(converted);
      noteAll(converted);
    }
  }

  const audit: Convert.AuditCandidate[] = [];
  if (only === undefined) {
    for (const item of archive.adminActions) {
      const converted = Convert.audit(item, { appDid, sectionIds, corpseIds });
      if ("reason" in converted) problems.push(converted);
      else {
        audit.push(converted);
        noteAll(converted);
      }
    }
  }

  return {
    appDid,
    missingSections: options.missingSections,
    sections: sections.sort(byDate),
    corpses: corpses.sort(byDate),
    audit: audit.sort((a, b) => a.input.at.localeCompare(b.input.at) || a.id.localeCompare(b.id)),
    problems,
    notes,
    unavailable,
    placeholderCid: await cidForBlob(new Uint8Array()),
    partial: only !== undefined,
  };
}

export interface Tombstone {
  readonly type: Collections.SectionType;
  readonly sectionId: string;
  readonly reason: string;
}

export type Resolved =
  | {
      readonly refs: Record<Collections.SectionType, Records.Ref>;
      readonly tombstones: readonly Tombstone[];
    }
  | { readonly skip: string };

/**
 * A corpse's three strongRefs. A section that is imported (or already there)
 * is pinned at the CID it has now (`cids`, by uri), which is why a corpse is
 * resolved when it is written and not when the plan is built. A section that
 * cannot be imported follows `missingSections`: `tombstone` writes the corpse
 * with a ref to the section's uri and the placeholder CID, so the site shows
 * it as a taken-back panel (the same state a deleted section gives); `skip`
 * leaves the corpse out. A corpse with no section at all is always left out,
 * and so is one whose section failed in this run (a re-run will do it
 * properly, instead of writing a tombstone for a transient failure).
 */
export function resolve(
  corpse: Convert.CorpseCandidate,
  context: {
    readonly plan: Plan;
    /** Section uri → the CID it has in the repo (or will have, in a dry run). */
    readonly cids: ReadonlyMap<string, string>;
    /** Section ids that failed to write in this run. */
    readonly failed: ReadonlySet<string>;
  },
): Resolved {
  const { plan } = context;
  const bySectionId = new Map(plan.sections.map((section) => [section.id, section]));
  const refs = {} as Record<Collections.SectionType, Records.Ref>;
  const tombstones: Tombstone[] = [];

  for (const type of Collections.SECTION_TYPES) {
    const id = corpse.sections[type];
    if (context.failed.has(id))
      return { skip: `its ${type} section ${id} failed to import in this run; run again` };
    const section = bySectionId.get(id);
    if (section !== undefined) {
      refs[type] = { uri: section.uri, cid: context.cids.get(section.uri) ?? section.cid };
      continue;
    }
    const reason =
      id === ""
        ? `the corpse names no ${type} section`
        : (plan.unavailable.get(id) ?? "it is not in the archive");
    tombstones.push({ type, sectionId: id, reason });
    refs[type] = {
      uri: Convert.sectionUri(plan.appDid, id === "" ? `missing-${corpse.id}-${type}` : id),
      cid: plan.placeholderCid,
    };
  }

  if (tombstones.length === Collections.SECTION_TYPES.length)
    return { skip: "none of its sections can be imported" };
  if (tombstones.length > 0 && plan.missingSections === "skip")
    return {
      skip: `its ${tombstones.map((t) => t.type).join(", ")} section cannot be imported (${tombstones[0]!.reason}); --missing-sections skip`,
    };
  return { refs, tombstones };
}
