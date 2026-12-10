import { command, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";
import type { LikeState } from "#lib/types.ts";
import { getLoom } from "#lib/server/loom.ts";

const LikeTarget = v.object({
  collection: v.picklist(["sections", "corpses"]),
  uri: v.string(),
});

/**
 * Read-only like state until Phase 5 adds atproto sign-in. Liking is a record
 * in the liker's repo (D8), so it needs an OAuth session; the legacy count is
 * all this phase can honestly show.
 */
export const getLikeState = query(LikeTarget, async (input): Promise<LikeState> => {
  const { client } = await getLoom();
  const section = input.collection === "sections" ? await client.Sections.detail(input.uri) : null;
  const corpse = input.collection === "corpses" ? await client.Corpses.detail(input.uri) : null;
  return { likes: section?.legacyLikes ?? corpse?.legacyLikes ?? 0, liked: false };
});

/** Toggling needs a signed-in artist (D8); Phase 5 wires the session. */
export const toggleLike = command(LikeTarget, async (): Promise<LikeState> => {
  error(401, "sign in to like a drawing");
});
