import { command, getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";
import { joyful } from "joyful";
import { DrawingDataSchema, SectionTypeSchema, type DrawingData } from "@ecc/lexicons";
import { Client, Collections } from "@ecc/core/server";
import type { SectionType } from "#lib/types.ts";
import { COOKIE_OPTIONS, GUEST_HANDLE_COOKIE } from "#lib/auth/guest.ts";
import * as GuestSession from "#lib/auth/guest-session.server.ts";
import { requireWritable } from "#lib/server/writable.ts";
import { APP_DID, appUri, getLoom } from "#lib/server/loom.ts";
import { getActor } from "#lib/auth/session.server.ts";

const SIBLING_TYPES: Record<SectionType, SectionType[]> = {
  top: ["mid", "bot"],
  mid: ["top", "bot"],
  bot: ["top", "mid"],
};

export interface Sibling {
  id: string;
  uri: string;
  type: SectionType;
  title: string;
  artist: string;
  drawing: DrawingData;
}

/** Two random sections to draw against, for the section the artist picked. */
export const getSiblings = query(SectionTypeSchema, async (type) => {
  const { client } = await getLoom();
  const sections = await Promise.all(
    SIBLING_TYPES[type].map((sibling) => client.Sections.random(sibling)),
  );
  const siblings: Partial<Record<SectionType, Sibling>> = {};

  for (const section of sections) {
    if (!section) continue;
    siblings[section.type] = {
      id: section.rkey,
      uri: section.uri,
      type: section.type,
      title: section.title,
      artist: section.artist ?? "",
      drawing: section.drawing,
    };
  }

  return siblings;
});

/** Two random lowercase words, used as the default section title. */
export const randomTitle = query(async () => {
  return joyful({ segments: 2, separator: " " }).toLowerCase();
});

const SaveInput = v.object({
  type: SectionTypeSchema,
  title: v.pipe(v.string(), v.maxLength(40)),
  artist: v.pipe(v.string(), v.maxLength(30)),
  drawing: DrawingDataSchema,
  siblings: v.object({
    top: v.optional(v.string()),
    mid: v.optional(v.string()),
    bot: v.optional(v.string()),
  }),
});

export const saveDrawing = command(SaveInput, async (input) => {
  await requireWritable();
  const event = getRequestEvent();
  // Signed in, the section goes into the artist's own repo and carries no typed
  // name (the byline is their handle). A guest draws into the app's repo.
  const actor = await getActor(event.cookies);
  if (!actor && GuestSession.enabled && (await GuestSession.read(event.cookies)) === undefined) {
    error(403, "start a new drawing to refresh your guest session");
  }
  const artist = actor
    ? ""
    : input.artist.trim() || event.cookies.get(GUEST_HANDLE_COOKIE) || "anonymous";

  const { client } = await getLoom();
  const saved = await client.Sections.tryDraw(actor?.did ?? APP_DID, {
    type: input.type,
    title: input.title,
    artist,
    drawingJson: JSON.stringify(input.drawing),
    siblings: input.siblings,
  });
  if (saved instanceof Client.SiblingSectionError)
    error(400, "one of the other sections is missing. start over?");
  if (saved instanceof Client.DrawingTooLargeError) error(413, saved.message);
  const { section, corpse } = saved;

  // Remember a typed artist name as the default for this visitor's next drawing.
  if (!actor && input.artist.trim()) {
    // The draw page reads this one, so it can't be httpOnly (SvelteKit's default).
    event.cookies.set(GUEST_HANDLE_COOKIE, artist, { ...COOKIE_OPTIONS, httpOnly: false });
  }
  return {
    corpseId: corpse.rkey,
    sectionId: section.rkey,
    sectionUri: section.uri,
    corpseUri: appUri(Collections.CORPSE_COLLECTION, corpse.rkey),
  };
});
