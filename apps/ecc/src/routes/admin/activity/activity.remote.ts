import { command } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";
import { getLoom } from "#lib/server/loom.ts";
import { recentActions, summaries } from "../admin.remote.ts";
import { applyHidden, context, rkeyOf } from "../admin.server.ts";

/** Reverses a hide or unhide, and links the two log entries. */
export const undoAction = command(v.string(), async (id) => {
  const { did } = await context();
  const { client } = await getLoom();
  const entry = await client.Admin.auditEntry(id);
  if (
    entry === null ||
    entry.collection === "" ||
    !(entry.action === "hide" || entry.action === "unhide")
  ) {
    error(409, "that action can't be undone");
  }

  const collection = entry.collection as "sections" | "corpses";
  const ids = (JSON.parse(entry.idsJson) as string[]).map(rkeyOf);
  const hidden = entry.action === "unhide";
  await applyHidden(did, { collection, ids, hidden, undoes: entry.id });
  await summaries().refresh();

  const latest = (await client.Admin.audit(1))[0];
  if (latest !== undefined) await client.Admin.markUndone(entry.id, latest.id);
  await recentActions().refresh();
  return { ok: true };
});
