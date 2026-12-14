import { asId, nextTid, v } from "@loom-sdk/app";
import type { CorpseIndex, CorpseWithPanels, GalleryPageOf, SectionIndex } from "@ecc/lexicons";
import { Collections } from "../collections.js";
import { Model } from "../model.js";
import { Records } from "../records.js";
import { checkType, drawingBytes, parseDrawing } from "./drawing-data.js";
import { loadState, loadStates, stateOf, type States } from "./item-state.js";
import { rememberArtist, requireCid } from "./record-writes.js";
import type { Context, Options } from "./types.js";
import { panelRows, toCorpse, toCorpses, toSection } from "./views.js";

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
      Records.assertValidEccRecord(Collections.SECTION_COLLECTION, record);
      const published = await ctx.atproto.publish({
        kind: "repo",
        repo: actor.did,
        collection: Collections.SECTION_COLLECTION,
        rkey,
        record,
        lexicon: Records.RECORD_LEXICONS[Collections.SECTION_COLLECTION],
      });

      await rememberArtist(ctx, actor.did, options.appDid, createdAt);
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

      return toSection(row);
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
      Records.assertValidEccRecord(Collections.CORPSE_COLLECTION, record);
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

      return toCorpse(row);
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
      return panelRows(ctx, row, input.includeHidden);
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
      const { rows, page, hasMore, total } = await ranked(
        ctx,
        (await ctx.db.sections.where(where).collect()).filter(
          (row) => input.includeHidden || !stateOf(states, row.uri).hidden,
        ),
        states,
        input,
      );
      return {
        items: rows.map((row) => ({
          ...toSection(row, stateOf(states, row.uri)),
          likes: total(row),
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
      const { rows, page, hasMore, total } = await ranked(
        ctx,
        (await ctx.db.corpses.where({}).collect()).filter(
          (row) => input.includeHidden || !stateOf(states, row.uri).hidden,
        ),
        states,
        input,
      );
      const corpses = await toCorpses(ctx, rows);
      return {
        items: corpses.map((corpse, index) => ({ ...corpse, likes: total(rows[index]!) })),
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
      const rows = await ctx.db.sections.query({ where: { type } }).collect();
      const candidates = rows.filter(
        (row) =>
          row.uri !== input.excludeUri && (input.includeHidden || !stateOf(states, row.uri).hidden),
      );
      if (candidates.length === 0) return null;
      const picked =
        candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))]!;
      return toSection(picked, stateOf(states, picked.uri));
    },
  });

  /** A random visible corpse out of all of them, skipping the one on screen. */
  const randomCorpse = Model.app.query({
    input: { excludeUri: v.string() },
    handler: async (ctx, input): Promise<CorpseIndex | null> => {
      const states = await loadStates(ctx);
      // Hidden state is in its own table, so the visible set is a filter, not a `where`.
      const others = (await ctx.db.corpses.where({}).collect()).filter(
        (entry) => entry.uri !== input.excludeUri && !stateOf(states, entry.uri).hidden,
      );
      const row = others[Math.floor(random() * others.length)];
      return row === undefined ? null : toCorpse(row, stateOf(states, row.uri));
    },
  });

  /** Every visible corpse that uses the section, newest first. */
  const corpsesForSection = Model.app.query({
    input: { uri: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<CorpseIndex[]> => {
      const states = await loadStates(ctx);
      const rows = await ctx.db.corpses
        .query({ where: {}, orderBy: { by: "createdAt", direction: "desc" } })
        .collect();
      return toCorpses(
        ctx,
        rows.filter(
          (row) =>
            (row.topUri === input.uri || row.midUri === input.uri || row.botUri === input.uri) &&
            (input.includeHidden || !stateOf(states, row.uri).hidden),
        ),
      );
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

/**
 * One page of rows, newest or most liked first. "Most liked" has to rank every
 * match before paging, so likes are counted for all of them.
 */
async function ranked<Row extends { uri: string; createdAt: string }>(
  ctx: Context,
  rows: readonly Row[],
  states: States,
  input: { offset: number; limit: number; sort: string },
) {
  const records = await ctx.db.likes.where({}).countBy("subjectUri");
  const total = (row: Row) => stateOf(states, row.uri).legacyLikes + (records.get(row.uri) ?? 0);
  const sorted = [...rows].sort(
    (a, b) =>
      (input.sort === "likes" ? total(b) - total(a) : 0) || b.createdAt.localeCompare(a.createdAt),
  );
  return {
    rows: sorted.slice(input.offset, input.offset + input.limit),
    page: Math.max(0, Math.floor(input.offset / Math.max(1, input.limit))),
    hasMore: sorted.length > input.offset + input.limit,
    total,
  };
}
