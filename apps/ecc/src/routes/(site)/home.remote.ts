import { query } from "$app/server";
import { error } from "@sveltejs/kit";
import { getLoom } from "#lib/server/loom.ts";
import { corpseWithSections, warmPanels } from "#lib/server/loom-views.ts";

/** A random complete corpse for the home page. */
export const randomCorpse = query(async () => {
  const { client } = await getLoom();
  const picked = await client.Corpses.random();
  const corpse = picked === null ? null : await client.Corpses.detail(picked.uri);
  if (corpse === null) error(404, "no corpses yet");
  await warmPanels(corpse);
  return corpseWithSections(corpse);
});
