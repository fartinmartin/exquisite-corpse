import { error } from "@sveltejs/kit";
import { command, query } from "$app/server";
import * as v from "valibot";
import { CORPSE_COLLECTION } from "@ecc/loom";
import { getLoom } from "#lib/server/loom.ts";
import { corpseWithSections } from "#lib/server/loom-views.ts";

/** Public corpse page data, by rkey (corpses always live in the club repo). */
export const getCorpse = query(v.string(), async (rkey) => {
  const { client, clubDid } = await getLoom();
  const corpse = await client.Corpses.detail(`at://${clubDid}/${CORPSE_COLLECTION}/${rkey}`);
  if (corpse === null) error(404, "corpse not found");
  return corpseWithSections(corpse);
});

/** A random complete corpse for the home page. */
export const randomCorpse = query(async () => {
  const { client, clubDid } = await getLoom();
  const page = await client.Corpses.list({ limit: 100 });
  if (page.items.length === 0) error(404, "no corpses yet");
  const picked = page.items[Math.floor(Math.random() * page.items.length)]!;
  const corpse = await client.Corpses.detail(`at://${clubDid}/${CORPSE_COLLECTION}/${picked.rkey}`);
  if (corpse === null) error(404, "corpse not found");
  return corpseWithSections(corpse);
});

/**
 * Another random corpse's rkey, not the one on screen. A command rather than a
 * query: queries are GETs that can be cached, and this should differ every call.
 */
export const anotherCorpseId = command(v.optional(v.string()), async (current) => {
  const { client } = await getLoom();
  const page = await client.Corpses.list({ limit: 100 });
  const candidates = page.items.filter((item) => item.rkey !== current);
  if (candidates.length === 0) error(404, "no other corpses yet");
  return candidates[Math.floor(Math.random() * candidates.length)]!.rkey;
});
