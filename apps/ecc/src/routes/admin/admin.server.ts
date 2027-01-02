import { getRequestEvent } from "$app/server";
import { Collections } from "@ecc/core/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";
import { requireAdmin } from "#lib/server/admin.ts";
import { forgetThumbs } from "#lib/server/thumbs.ts";
import { getLoom, resolveHandles } from "#lib/server/loom.ts";
import { corpseView, sectionView } from "#lib/server/loom-views.ts";
import type { Corpse, Section } from "#lib/types.ts";

export const rkeyOf = Collections.rkeyOf;
const didOf = Collections.didOf;
export const corpseTarget = (uri: string) => ({
  collection: "corpses" as const,
  id: rkeyOf(uri),
  did: didOf(uri),
});

export async function context() {
  const event = getRequestEvent();
  const did = await requireAdmin(event);
  return { event, did };
}

export async function allSections(includeHidden = true): Promise<Section[]> {
  const { client } = await getLoom();
  const page = await client.Sections.list({ limit: 1000, includeHidden });
  const handles = await resolveHandles(page.items.map((item) => item.did));
  return page.items.map((item) => sectionView(item, handles));
}

export async function allCorpses(includeHidden = true): Promise<Corpse[]> {
  const { client } = await getLoom();
  const page = await client.Corpses.list({ limit: 1000, includeHidden });
  return page.items.map(corpseView);
}

export async function findSection(id: string): Promise<Section | undefined> {
  return (await allSections(true)).find((item) => item.id === id);
}

export async function findCorpse(id: string): Promise<Corpse | undefined> {
  return (await allCorpses(true)).find((item) => item.id === id);
}

async function uriFor(collection: "sections" | "corpses", id: string): Promise<string> {
  const item = collection === "sections" ? await findSection(id) : await findCorpse(id);
  if (item === undefined) error(404, `${collection}/${id} not found`);
  return item.uri;
}

export const HideInput = v.object({
  collection: v.picklist(["sections", "corpses"]),
  ids: v.pipe(v.array(v.string()), v.minLength(1), v.maxLength(100)),
  hidden: v.boolean(),
});

export async function applyHidden(
  admin: string,
  { collection, ids, hidden, undoes = "" }: v.InferOutput<typeof HideInput> & { undoes?: string },
): Promise<string[]> {
  const { client } = await getLoom();
  const cascaded: string[] = [];
  const targets: Parameters<typeof forgetThumbs>[0] = [];
  for (const id of ids) {
    const uri = await uriFor(collection, id);
    targets.push({ collection, id, did: didOf(uri) });
    const changed = hidden
      ? await client.Admin.hide(admin, { collection, uri, undoes })
      : await client.Admin.unhide(admin, { collection, uri, undoes });
    cascaded.push(...changed);
  }

  if (hidden) {
    await forgetThumbs([...targets, ...cascaded.map(corpseTarget)]);
  }

  return cascaded.map(rkeyOf);
}
