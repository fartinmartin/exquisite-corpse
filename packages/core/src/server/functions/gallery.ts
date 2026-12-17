import { asId, nextTid, v } from "@loom-sdk/app";
import type { CorpseIndex, CorpseWithPanels, GalleryPageOf, SectionIndex } from "@ecc/lexicons";
import { Collections } from "../collections.js";
import { Model } from "../model.js";
import { Records } from "../records.js";
import { checkType, drawingBytes, parseDrawing } from "./drawing-data.js";
import { loadState, loadStates, NO_STATE, stateOf, type States } from "./item-state.js";
import { rememberArtist, requireCid } from "./record-writes.js";
import type { Context, Options } from "./types.js";
import { corpsesUsing, panelRows, toCorpse, toCorpses, toSection } from "./views.js";

export type Sort = "date" | "likes";

export function gallery(options: Options, now: () => string) {
  const random = options.random ?? Math.random;

  const saveSection = Model.app.mutation({
    input: {
      type: v.string(),
      title: v.string(),
      artist: v.string(),
      drawingJson: v.string(),
    },
    handler: async (ctx, input): Promise<SectionIndex> => {
      const type = checkType(input.type);
      const drawing = parseDrawing(input.drawingJson);
      const actor = await ctx.auth.requireActor();
      const rkey = nextTid();

      const drawingJson = JSON.stringify(drawing);
      const createdAt = now();
      const bytes = drawingBytes(drawingJson);
      const blob = await ctx.atproto.uploadBlob({
        data: bytes,
        type: "application/json",
      });

      const record = Records.sectionRecord(
        { type, title: input.title, artist: input.artist, createdAt },
        blob,
      );
      const published = await ctx.atproto.publish({
        kind: "repo",
        repo: actor.did,
        collection: Collections.SECTION_COLLECTION,
        rkey,
        record,
        lexicon: Records.RECORD_LEXICONS[Collections.SECTION_COLLECTION],
      });

      await rememberArtist(ctx, { did: actor.did, appDid: options.appDid, at: createdAt });
      const row = await ctx.db.sections.insert({
        id: asId<"sections">(rkey),
        did: actor.did,
        rkey,
        uri: published.uri,
        cid: requireCid(published),
        type,
        title: input.title,
        artist: input.artist,
        drawingJson,
        createdAt,
      });

      return toSection(row, NO_STATE);
    },
  });

  const assembleCorpse = Model.app.mutation({
    input: {
      title: v.string(),
      topUri: v.string(),
      topCid: v.string(),
      midUri: v.string(),
      midCid: v.string(),
      botUri: v.string(),
      botCid: v.string(),
    },
    handler: async (ctx, input): Promise<CorpseIndex> => {
      const actor = await ctx.auth.requireActor();
      const rkey = nextTid();
      const createdAt = now();
      const record = Records.corpseRecord({
        top: { uri: input.topUri, cid: input.topCid },
        mid: { uri: input.midUri, cid: input.midCid },
        bot: { uri: input.botUri, cid: input.botCid },
        title: input.title,
        createdAt,
      });
      const published = await ctx.atproto.publish({
        kind: "repo",
        repo: actor.did,
        collection: Collections.CORPSE_COLLECTION,
        rkey,
        record,
        lexicon: Records.RECORD_LEXICONS[Collections.CORPSE_COLLECTION],
      });

      const row = await ctx.db.corpses.insert({
        id: asId<"corpses">(rkey),
        did: actor.did,
        rkey,
        uri: published.uri,
        cid: requireCid(published),
        title: input.title,
        createdAt,
        topUri: input.topUri,
        topCid: input.topCid,
        midUri: input.midUri,
        midCid: input.midCid,
        botUri: input.botUri,
        botCid: input.botCid,
      });

      return toCorpse(row, NO_STATE);
    },
  });

  const getSection = Model.app.query({
    input: { uri: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<SectionIndex | null> => {
      const row = await ctx.db.sections.where({ uri: input.uri }).first();
      if (row === undefined) return null;
      const state = await loadState(ctx, row.uri);
      if (state.hidden && !input.includeHidden) return null;
      return toSection(row, state);
    },
  });

  const getCorpse = Model.app.query({
    input: { uri: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<CorpseWithPanels | null> => {
      const row = await ctx.db.corpses.where({ uri: input.uri }).first();
      if (row === undefined) return null;
      if ((await loadState(ctx, row.uri)).hidden && !input.includeHidden) return null;
      return panelRows(ctx, row, { includeHidden: input.includeHidden });
    },
  });

  const listSections = Model.app.query({
    input: {
      offset: v.number(),
      limit: v.number(),
      sort: v.string(),
      type: v.string(),
      did: v.string(),
      artist: v.string(),
      includeHidden: v.boolean(),
    },
    handler: async (ctx, input): Promise<GalleryPageOf<SectionIndex>> => {
      const where = {
        ...(input.type === "" ? {} : { type: input.type }),
        ...(input.did === "" ? {} : { did: input.did as `did:${string}` }),
        ...(input.artist === "" ? {} : { artist: input.artist }),
      };
      const states = await loadStates(ctx);
      const { rows, page, hasMore, totals } = await ranked(ctx, {
        find: (extra) => ctx.db.sections.query({ where, ...extra }).collect(),
        states,
        ...input,
      });
      return {
        items: rows.map((row, index) => ({
          ...toSection(row, stateOf(states, row.uri)),
          likes: totals[index]!,
        })),
        page,
        hasMore,
      };
    },
  });

  const listCorpses = Model.app.query({
    input: { offset: v.number(), limit: v.number(), sort: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<GalleryPageOf<CorpseIndex>> => {
      const states = await loadStates(ctx);
      const { rows, page, hasMore, totals } = await ranked(ctx, {
        find: (extra) => ctx.db.corpses.query({ where: {}, ...extra }).collect(),
        states,
        ...input,
      });
      const corpses = await toCorpses(ctx, rows, states);
      return {
        items: corpses.map((corpse, index) => ({ ...corpse, likes: totals[index]! })),
        page,
        hasMore,
      };
    },
  });

  /**
   * L8: a random visible sibling. There is no loom-native random query yet, so
   * this scans the (small) index. Replace with the loom primitive when it lands.
   */
  const randomSibling = Model.app.query({
    input: { type: v.string(), excludeUri: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<SectionIndex | null> => {
      const type = checkType(input.type);
      const states = await loadStates(ctx);
      const picked = await randomVisible({
        table: ctx.db.sections.where({ type }),
        states,
        skip: input.excludeUri,
        includeHidden: input.includeHidden,
        random,
      });
      return picked === undefined ? null : toSection(picked, stateOf(states, picked.uri));
    },
  });

  /** A random visible corpse out of all of them, skipping the one on screen. */
  const randomCorpse = Model.app.query({
    input: { excludeUri: v.string() },
    handler: async (ctx, input): Promise<CorpseIndex | null> => {
      const states = await loadStates(ctx);
      const row = await randomVisible({
        table: ctx.db.corpses.where({}),
        states,
        skip: input.excludeUri,
        includeHidden: false,
        random,
      });
      return row === undefined ? null : toCorpse(row, stateOf(states, row.uri));
    },
  });

  /** Every visible corpse that uses the section, newest first. */
  const corpsesForSection = Model.app.query({
    input: { uri: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<CorpseIndex[]> => {
      const states = await loadStates(ctx);
      const rows = (await corpsesUsing(ctx, input.uri)).filter(
        (row) => input.includeHidden || !stateOf(states, row.uri).hidden,
      );
      return toCorpses(ctx, rows, states);
    },
  });

  return {
    saveSection,
    assembleCorpse,
    getSection,
    getCorpse,
    listSections,
    listCorpses,
    randomSibling,
    randomCorpse,
    corpsesForSection,
  };
}

/** Tries a few uniform picks before reading everything: hidden rows are rare. */
async function randomVisible<Row extends { uri: string }>({
  table,
  states,
  skip,
  includeHidden,
  random,
}: {
  table: {
    random(pick?: () => number): Promise<Row | undefined>;
    collect(): Promise<readonly Row[]>;
  };
  states: States;
  skip: string;
  includeHidden: boolean;
  random: () => number;
}): Promise<Row | undefined> {
  const acceptable = (row: Row) =>
    row.uri !== skip && (includeHidden || !stateOf(states, row.uri).hidden);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await table.random(random);
    if (row === undefined) return undefined;
    if (acceptable(row)) return row;
  }
  const candidates = (await table.collect()).filter(acceptable);
  return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
}

/**
 * One page of rows, newest or most liked first. By date the store pages: it
 * reads `offset + limit + 1` rows plus one per hidden item that could be in
 * the way. "Most liked" has to rank every match, so it reads them all.
 */
async function ranked<Row extends { uri: string; createdAt: string }>(
  ctx: Context,
  {
    find,
    states,
    offset,
    limit,
    sort,
    includeHidden,
  }: {
    find: (extra: {
      orderBy?: { by: "createdAt"; direction: "desc" };
      limit?: number;
    }) => Promise<readonly Row[]>;
    states: States;
    offset: number;
    limit: number;
    sort: string;
    includeHidden: boolean;
  },
) {
  const visible = (row: Row) => includeHidden || !stateOf(states, row.uri).hidden;
  const legacy = (row: Row) => stateOf(states, row.uri).legacyLikes;
  const wanted = offset + limit;
  let sorted: readonly Row[];
  let totals: number[];
  if (sort === "likes") {
    const records = await ctx.db.likes.where({}).countBy("subjectUri");
    const total = (row: Row) => legacy(row) + (records.get(row.uri) ?? 0);
    sorted = (await find({}))
      .filter(visible)
      .sort((a, b) => total(b) - total(a) || b.createdAt.localeCompare(a.createdAt));
    totals = sorted.slice(offset, wanted).map(total);
  } else {
    const hidden = includeHidden ? 0 : [...states.values()].filter((state) => state.hidden).length;
    sorted = (
      await find({ orderBy: { by: "createdAt", direction: "desc" }, limit: wanted + 1 + hidden })
    ).filter(visible);
    totals = await Promise.all(
      sorted
        .slice(offset, wanted)
        .map(
          async (row) => legacy(row) + (await ctx.db.likes.where({ subjectUri: row.uri }).count()),
        ),
    );
  }
  return {
    rows: sorted.slice(offset, wanted),
    totals,
    page: Math.max(0, Math.floor(offset / Math.max(1, limit))),
    hasMore: sorted.length > wanted,
  };
}
