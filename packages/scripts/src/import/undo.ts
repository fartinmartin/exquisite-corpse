export * as Undo from "./undo.js";

import type { Client } from "@ecc/core/server";
import type { Archive } from "../archive.js";
import { Convert } from "./convert.js";
import { Config } from "./config.js";
import { Plan } from "./plan.js";
import { Run } from "./run.js";
import * as errore from "errore";

/**
 * Takes a rehearsal back: deletes the records (and index rows) the import put
 * for the chosen ids, nothing else. It is the admin "delete" for a handful of
 * items, so it is limited to a handful: `--only` is required and at most
 * `MAX_ITEMS` ids. A section that a corpse outside the selection still uses is
 * kept, so no other corpse is left with a hole.
 */

export const MAX_ITEMS = 20;

export class UndoError extends errore.createTaggedError({
  name: "UndoError",
  message: "$reason",
}) {}

export type Outcome = "deleted" | "would-delete" | "absent" | "kept";

export interface Result {
  readonly kind: "section" | "corpse";
  readonly id: string;
  readonly outcome: Outcome;
  readonly detail?: string;
}

export interface Options {
  readonly archive: Archive.Data;
  readonly appDid: string;
  readonly client: Pick<Client.Instance, "Import" | "Admin">;
  readonly only: readonly string[];
  readonly write: boolean;
  readonly confirmAccount?: string;
  readonly log?: (line: string) => void;
}

export async function undo(options: Options): Promise<Result[]> {
  Config.assertConfirmed({
    write: options.write,
    confirmAccount: options.confirmAccount,
    appDid: options.appDid,
  });
  if (options.only.length === 0) throw new UndoError({ reason: "--undo needs --only <ids>" });
  if (options.only.length > MAX_ITEMS)
    throw new UndoError({
      reason: `--undo takes at most ${MAX_ITEMS} ids (it is for a rehearsal; delete more from /admin)`,
    });
  const log = options.log ?? (() => {});

  const plan = await Plan.build(options.archive, {
    appDid: options.appDid,
    only: options.only,
    missingSections: "tombstone",
  });
  const snapshot = Run.snapshotOf(await options.client.Import.snapshot());
  const selectedCorpses = new Set(plan.corpses.map((corpse) => corpse.id));

  /** Other corpses (in the archive and in the index) that use a section. */
  const usedBy = (sectionId: string): string[] =>
    options.archive.corpses
      .filter(
        (corpse) =>
          !selectedCorpses.has(corpse.id) &&
          Object.values(corpse.sections).includes(sectionId) &&
          snapshot.corpses.has(Convert.corpseUri(options.appDid, corpse.id)),
      )
      .map((corpse) => corpse.id);

  const results: Result[] = [];
  const emit = (result: Result, uri: string) => {
    results.push(result);
    log(
      `${result.kind} ${result.id} ${result.outcome}${result.detail ? `: ${result.detail}` : ""} (${uri})`,
    );
  };

  for (const corpse of plan.corpses) {
    if (!snapshot.corpses.has(corpse.uri)) {
      emit({ kind: "corpse", id: corpse.id, outcome: "absent" }, corpse.uri);
      continue;
    }
    if (options.write) await options.client.Admin.remove(options.appDid, "corpses", corpse.uri);
    emit(
      { kind: "corpse", id: corpse.id, outcome: options.write ? "deleted" : "would-delete" },
      corpse.uri,
    );
  }
  for (const section of plan.sections) {
    if (!snapshot.sections.has(section.uri)) {
      emit({ kind: "section", id: section.id, outcome: "absent" }, section.uri);
      continue;
    }
    const others = usedBy(section.id);
    if (others.length > 0) {
      emit(
        {
          kind: "section",
          id: section.id,
          outcome: "kept",
          detail: `still used by corpse ${others.join(", ")}`,
        },
        section.uri,
      );
      continue;
    }
    if (options.write) await options.client.Admin.remove(options.appDid, "sections", section.uri);
    emit(
      { kind: "section", id: section.id, outcome: options.write ? "deleted" : "would-delete" },
      section.uri,
    );
  }
  return results;
}
