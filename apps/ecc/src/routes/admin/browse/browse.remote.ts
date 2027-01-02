import { command, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";
import { getLoom } from "#lib/server/loom.ts";
import { corpseView } from "#lib/server/loom-views.ts";
import { forgetThumbs } from "#lib/server/thumbs.ts";
import { recentActions, summaries } from "../admin.remote.ts";
import {
  applyHidden,
  context,
  corpseTarget,
  findCorpse,
  findSection,
  HideInput,
} from "../admin.server.ts";

/**
 * Hides or unhides one or more items (hiding a section also hides its corpses).
 * Hiding clears their thumbs from Blobs and the CDN; pages drop them within
 * about a minute as their cache refreshes.
 */
export const setHidden = command(HideInput, async (input) => {
  const { did } = await context();
  const cascaded = await applyHidden(did, input);
  await summaries().refresh();
  await recentActions().refresh();
  return { cascaded };
});

/* --------------------------------------------------------------- delete */

/** The corpses a deleted section leaves a gap in. They stay; only the section goes. */
export const sectionDeletePreview = query(v.string(), async (id) => {
  await context();
  const section = await findSection(id);
  if (section === undefined) error(404, "section not found");
  const { client } = await getLoom();
  const featured = await client.Corpses.forSection(section.uri, { includeHidden: true });
  return { section, corpses: featured.map(corpseView) };
});

export const corpseDeletePreview = query(v.string(), async (id) => {
  await context();
  const corpse = await findCorpse(id);
  if (corpse === undefined) error(404, "corpse not found");
  return corpse;
});

export const deleteSection = command(v.string(), async (id) => {
  const { did } = await context();
  const { client } = await getLoom();
  const section = await findSection(id);
  if (section === undefined) error(404, "section not found");
  // Their renders show this drawing too, hidden ones included.
  const featured = await client.Corpses.forSection(section.uri, { includeHidden: true });
  await client.Admin.remove(did, "sections", section.uri);
  await forgetThumbs([
    { collection: "sections", id, did: section.did },
    ...featured.map((corpse) => corpseTarget(corpse.uri)),
  ]);
  await summaries().refresh();
  await recentActions().refresh();
  return { ok: true };
});

export const deleteCorpse = command(v.string(), async (id) => {
  const { did } = await context();
  const { client } = await getLoom();
  const corpse = await findCorpse(id);
  if (corpse === undefined) error(404, "corpse not found");
  await client.Admin.remove(did, "corpses", corpse.uri);
  await forgetThumbs([{ collection: "corpses", id, did: corpse.did }]);
  await summaries().refresh();
  await recentActions().refresh();
  return { ok: true };
});

/* ---------------------------------------------------------- item tools */

export const makeCorpse = command(v.string(), async (sectionId) => {
  await context();
  const { client } = await getLoom();
  const section = await findSection(sectionId);
  if (section === undefined) error(404, "section not found");
  const corpse = await client.Corpses.make(section.uri);
  if (corpse === null) error(409, "that section is hidden: unhide it first");
  await summaries().refresh();
  await recentActions().refresh();
  return { corpseId: corpse.rkey };
});

/** CIDs key the thumb URL, so a re-render needs no admin action; kept for the UI. */
export const updateThumb = command(v.string(), async () => {
  await context();
  return { ok: true };
});

export const downloadPaths = command(v.string(), async (id) => {
  await context();
  const { client } = await getLoom();
  const section = await findSection(id);
  if (section === undefined) error(404, "section not found");
  const detail = await client.Sections.detail(section.uri, { includeHidden: true });
  if (detail === null) error(404, "section not found");
  return { drawing: detail.drawing };
});
