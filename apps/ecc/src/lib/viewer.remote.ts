import { query } from "$app/server";
import { getLoom, handleForDid, warmHandles } from "#lib/server/loom.ts";
import { getActor } from "#lib/server/session.ts";

/**
 * Who is looking, for the header and the like button. Fetched in the browser
 * after hydration only, so cached public pages never carry it.
 */
export const getViewer = query(async () => {
  await getLoom();
  const actor = await getActor();
  if (!actor) return null;
  await warmHandles([actor.did]);
  return { did: actor.did, handle: handleForDid(actor.did) };
});
