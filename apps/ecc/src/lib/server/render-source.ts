import type { Compose } from "@ecc/core/render";
import { Collections } from "@ecc/core/server";
import { getLoom } from "#lib/server/loom.ts";
import { imageVersion } from "#lib/thumbs.ts";
import type { Collection } from "#lib/types.ts";

export interface RenderSource {
  panels: Compose.Panel[];
  /** The `?v=` these panels belong to. Only a render under it may be stored. */
  version: string;
  /** Only an admin can see it, so it's never cached. */
  hidden: boolean;
}

/**
 * What a thumb or link card shows. Visible items are always rendered as the
 * public sees them, even for admins, because the result is shared; admins also
 * get hidden items.
 */
export async function renderSource({
  collection,
  did,
  rkey,
  admin,
}: {
  collection: Collection;
  did: string;
  rkey: string;
  admin: boolean;
}): Promise<RenderSource | null> {
  const { client } = await getLoom();
  const uri = Collections.uri(
    did,
    collection === "sections" ? Collections.SECTION_COLLECTION : Collections.CORPSE_COLLECTION,
    rkey,
  );

  if (collection === "sections") {
    const section =
      (await client.Sections.detail(uri)) ??
      (admin ? await client.Sections.detail(uri, { includeHidden: true }) : null);
    if (section === null) return null;
    return {
      panels: [{ kind: "drawing", drawing: section.drawing }],
      version: imageVersion(section),
      hidden: section.hidden,
    };
  }

  const corpse =
    (await client.Corpses.detail(uri)) ??
    (admin ? await client.Corpses.detail(uri, { includeHidden: true }) : null);
  if (corpse === null) return null;
  return {
    panels: (["top", "mid", "bot"] as const).map((type) => {
      const panel = corpse.panels[type];
      return panel.state === "present" && panel.section !== undefined
        ? { kind: "drawing", drawing: panel.section.drawing }
        : { kind: "tombstone" };
    }),
    version: imageVersion(corpse),
    hidden: corpse.hidden,
  };
}
