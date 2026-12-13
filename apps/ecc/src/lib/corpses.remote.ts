import { error } from "@sveltejs/kit";
import { command, query } from "$app/server";
import * as v from "valibot";
import { CORPSE_COLLECTION, type LoomClient } from "@ecc/core/server";
import { getLoom, warmHandles } from "#lib/server/loom.ts";
import { corpseWithSections } from "#lib/server/loom-views.ts";

/** Links to a section's artist go to `/@handle`, so resolve the handles first. */
async function warmPanels(
  corpse: Awaited<ReturnType<LoomClient["Corpses"]["detail"]>> & object,
): Promise<void> {
  await warmHandles(
    Object.values(corpse.panels).flatMap((panel) => (panel.section ? [panel.section.did] : [])),
  );
}

/** Public corpse page data, by rkey (corpses always live in the app repo). */
export const getCorpse = query(v.string(), async (rkey) => {
  const { client, appDid } = await getLoom();
  const corpse = await client.Corpses.detail(`at://${appDid}/${CORPSE_COLLECTION}/${rkey}`);
  if (corpse === null) error(404, "corpse not found");
  await warmPanels(corpse);
  return corpseWithSections(corpse);
});

/** A random complete corpse for the home page. */
export const randomCorpse = query(async () => {
  const { client } = await getLoom();
  const picked = await client.Corpses.random();
  const corpse = picked === null ? null : await client.Corpses.detail(picked.uri);
  if (corpse === null) error(404, "no corpses yet");
  await warmPanels(corpse);
  return corpseWithSections(corpse);
});

/**
 * Another random corpse's rkey, not the one on screen. A command rather than a
 * query: queries are GETs that can be cached, and this should differ every call.
 */
export const anotherCorpseId = command(v.optional(v.string()), async (current) => {
  const { client, appDid } = await getLoom();
  const picked = await client.Corpses.random(
    current ? `at://${appDid}/${CORPSE_COLLECTION}/${current}` : "",
  );
  if (picked === null) error(404, "no other corpses yet");
  return picked.rkey;
});
