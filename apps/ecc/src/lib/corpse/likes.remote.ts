import { command, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";
import type { LikeState } from "#lib/types.ts";
import { getLoom } from "#lib/server/loom.ts";
import { getActor, requireActor } from "#lib/auth/session.server.ts";
import { requireWritable } from "#lib/server/writable.ts";

const LikeTarget = v.object({
  collection: v.picklist(["sections", "corpses"]),
  uri: v.string(),
});

/** The count (legacy plus like records) and whether the signed-in visitor has liked it; guests have not. */
export const getLikeState = query(LikeTarget, async (input): Promise<LikeState> => {
  const { client } = await getLoom();
  const shown =
    input.collection === "sections"
      ? await client.Sections.detail(input.uri)
      : await client.Corpses.detail(input.uri);
  if (shown === null) return { likes: 0, liked: false };
  const actor = await getActor();
  return client.Likes.state(input.uri, actor?.did ?? "");
});

/** Liking is a record in the liker's own repo (D8), so it needs a signed-in session. */
export const toggleLike = command(LikeTarget, async (input): Promise<LikeState> => {
  const actor = await requireActor();
  await requireWritable();
  const { client } = await getLoom();
  const shown =
    input.collection === "sections"
      ? await client.Sections.detail(input.uri)
      : await client.Corpses.detail(input.uri);
  if (shown === null) error(404, "nothing to like");
  return client.Likes.toggle(actor.did, shown.uri, shown.cid);
});
