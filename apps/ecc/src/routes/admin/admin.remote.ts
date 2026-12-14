import { command, query } from "$app/server";
import * as v from "valibot";
import type { Client } from "@ecc/core/server";
import type { AuditAction } from "@ecc/lexicons";
import { getLoom } from "#lib/server/loom.ts";
import { getSiteState, setSiteState } from "#lib/server/site-mode.ts";
import { allCorpses, allSections, context, rkeyOf } from "./admin.server.ts";

/** Every section and corpse (hidden included) for browse/search; filtered client-side. */
export const summaries = query(async () => {
  await context();
  const [sections, corpses] = await Promise.all([allSections(), allCorpses()]);
  for (const section of sections) {
    section.featuredIn = corpses
      .filter((corpse) => Object.values(corpse.sections).includes(section.id))
      .map((corpse) => corpse.id);
  }
  return { sections, corpses };
});

export const siteMode = query(async () => {
  const { event } = await context();
  return getSiteState(event.platform);
});

/** Manual changes are never undone by the budget hook (it only reopens its own closures). */
export const setSiteMode = command(v.picklist(["open", "read-only", "closed"]), async (mode) => {
  const { event, did } = await context();
  const { client } = await getLoom();
  const state = { mode, reason: "manual" as const, at: new Date().toISOString() };
  await setSiteState(event.platform, state);
  siteMode().set(state);
  await client.Admin.recordAction(did, { action: "site-mode", detail: mode });
  await recentActions().refresh();
  return state;
});

export const resetLikes = command(async () => {
  const { did } = await context();
  const { client } = await getLoom();
  const updated = await client.Admin.resetLegacyLikes(did);
  await summaries().refresh();
  await recentActions().refresh();
  return { updated };
});

export const recentActions = query(async () => {
  await context();
  const { client } = await getLoom();
  return (await client.Admin.audit(50)).map(auditView);
});

function auditView(row: Client.AuditRow) {
  const ids: string[] = JSON.parse(row.idsJson) as string[];
  const cascaded: string[] = JSON.parse(row.cascadedJson) as string[];
  const undoable =
    (row.action === "hide" || row.action === "unhide") && row.undoneBy === "" && row.undoes === "";
  return {
    id: row.id,
    at: row.at,
    /** The admin's DID: who did it. */
    by: row.did,
    action: row.action as AuditAction,
    collection: row.collection === "" ? undefined : (row.collection as "sections" | "corpses"),
    ids: ids.map(rkeyOf),
    cascaded: cascaded.map(rkeyOf),
    detail: row.detail === "" ? undefined : row.detail,
    undoneBy: row.undoneBy === "" ? undefined : row.undoneBy,
    undoes: row.undoes === "" ? undefined : row.undoes,
    undoable,
  };
}
