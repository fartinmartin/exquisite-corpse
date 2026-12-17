import { createHash } from "node:crypto";
import type {
  CorpseIndex,
  CorpsePanel,
  CorpseWithPanels,
  DrawingData,
  SectionIndex,
  SectionType,
} from "@ecc/lexicons";
import { Collections } from "../collections.js";
import type { Model } from "../model.js";
import { loadState, NO_STATE, stateOf, type ItemState, type States } from "./item-state.js";
import type { Context } from "./types.js";

export function toSection(row: Model.SectionRow, state: ItemState): SectionIndex {
  return {
    did: row.did,
    rkey: row.rkey,
    uri: row.uri,
    cid: row.cid,
    type: row.type as SectionType,
    title: row.title,
    ...(row.artist === "" ? {} : { artist: row.artist }),
    createdAt: row.createdAt,
    drawing: JSON.parse(row.drawingJson) as DrawingData,
    ...(state.legacyLikes > 0 ? { legacyLikes: state.legacyLikes } : {}),
    hidden: state.hidden,
    ...(state.hiddenBy === "" ? {} : { hiddenBy: state.hiddenBy }),
  };
}

export function toCorpse(row: Model.CorpseRow, state: ItemState): CorpseIndex {
  return {
    refs: { top: row.topUri, mid: row.midUri, bot: row.botUri },
    did: row.did,
    rkey: row.rkey,
    uri: row.uri,
    cid: row.cid,
    title: row.title,
    createdAt: row.createdAt,
    ...(state.legacyLikes > 0 ? { legacyLikes: state.legacyLikes } : {}),
    hidden: state.hidden,
    ...(state.hiddenBy === "" ? {} : { hiddenBy: state.hiddenBy }),
  };
}

/** A hash of what the public sees in each section: the section's CID, or nothing. */

/** Corpses with their panel keys; only the sections these corpses use are read. */
export async function toCorpses(
  ctx: Context,
  rows: readonly Model.CorpseRow[],
  states: States,
): Promise<CorpseIndex[]> {
  const uris = new Set(rows.flatMap((row) => [row.topUri, row.midUri, row.botUri]));
  const sections = new Map<string, { row: Model.SectionRow; state: ItemState }>();
  await Promise.all(
    [...uris].map(async (uri) => {
      const section = await ctx.db.sections.where({ uri }).first();
      if (section !== undefined) sections.set(uri, { row: section, state: stateOf(states, uri) });
    }),
  );
  return rows.map((row) => ({
    ...toCorpse(row, stateOf(states, row.uri)),
    panelKey: panelKey(row, (uri) => sections.get(uri)),
  }));
}

export async function panelRows(
  ctx: Context,
  row: Model.CorpseRow,
  { includeHidden }: { includeHidden: boolean },
): Promise<CorpseWithPanels> {
  const refs = {
    top: { uri: row.topUri, cid: row.topCid },
    mid: { uri: row.midUri, cid: row.midCid },
    bot: { uri: row.botUri, cid: row.botCid },
  };

  const panels = {} as Record<SectionType, CorpsePanel>;
  const found = new Map<string, { row: Model.SectionRow; state: ItemState }>();
  const [corpseState] = await Promise.all([
    loadState(ctx, row.uri),
    ...Collections.SECTION_TYPES.map(async (type) => {
      const section = await ctx.db.sections.where({ uri: refs[type].uri }).first();
      if (section !== undefined)
        found.set(section.uri, { row: section, state: await loadState(ctx, section.uri) });
    }),
  ]);
  for (const type of Collections.SECTION_TYPES) {
    panels[type] = panel(refs[type], { found: found.get(refs[type].uri), includeHidden });
  }

  return {
    ...toCorpse(row, corpseState),
    panelKey: panelKey(row, (uri) => found.get(uri)),
    panels,
  };
}

function panelKey(
  row: Model.CorpseRow,
  find: (uri: string) => { row: Model.SectionRow; state: ItemState } | undefined,
): string {
  const seen = [
    [row.topUri, row.topCid],
    [row.midUri, row.midCid],
    [row.botUri, row.botCid],
  ].map(([uri, cid]) => {
    const section = find(uri!);
    return section !== undefined && !section.state.hidden && section.row.cid === cid ? cid : "";
  });
  return createHash("sha256").update(seen.join(",")).digest("hex").slice(0, 16);
}

function panel(
  ref: { uri: string; cid: string },
  {
    found,
    includeHidden,
  }: { found: { row: Model.SectionRow; state: ItemState } | undefined; includeHidden: boolean },
): CorpsePanel {
  if (found === undefined || (found.state.hidden && !includeHidden))
    return { ref, state: "missing" };
  const section = toSection(found.row, found.state);
  if (found.row.cid !== ref.cid) return { ref, state: "changed", section };
  return { ref, state: "present", section };
}
