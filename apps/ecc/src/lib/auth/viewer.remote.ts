import { query } from "$app/server";
import { getLoom, resolveHandles } from "#lib/server/loom.ts";
import { getActor } from "./session.server.ts";

/**
 * Who is looking, for the header and the like button. Fetched in the browser
 * after hydration only, so cached public pages never carry it.
 */
export const getViewer = query(async () => {
  await getLoom();
  const actor = await getActor();
  if (!actor) return null;
  const handles = await resolveHandles([actor.did]);
  return { did: actor.did, handle: handles.get(actor.did) ?? actor.did };
});
