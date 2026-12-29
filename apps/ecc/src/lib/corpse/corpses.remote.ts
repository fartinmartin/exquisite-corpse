import { error } from "@sveltejs/kit";
import { command, query } from "$app/server";
import * as v from "valibot";
import { Collections } from "@ecc/core/server";
import { getLoom } from "#lib/server/loom.ts";
import { corpseWithSections, panelHandles } from "#lib/server/loom-views.ts";

/** Public corpse page data, by rkey (corpses always live in the app repo). */
export const getCorpse = query(v.string(), async (rkey) => {
  const { client, appDid } = await getLoom();
  const corpse = await client.Corpses.detail(
    Collections.uri(appDid, Collections.CORPSE_COLLECTION, rkey),
  );
  if (corpse === null) error(404, "corpse not found");
  return corpseWithSections(corpse, await panelHandles(corpse));
});

/**
 * Another random corpse's rkey, not the one on screen. A command rather than a
 * query: queries are GETs that can be cached, and this should differ every call.
 */
export const anotherCorpseId = command(v.optional(v.string()), async (current) => {
  const { client, appDid } = await getLoom();
  const picked = await client.Corpses.random({
    excludeUri: current ? Collections.uri(appDid, Collections.CORPSE_COLLECTION, current) : "",
  });
  if (picked === null) error(404, "no other corpses yet");
  return picked.rkey;
});
