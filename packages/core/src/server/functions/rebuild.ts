import { asId, v } from "@loom-sdk/app";
import { Collections } from "../collections.js";
import { Model } from "../model.js";
import { checkType, parseDrawing } from "./drawing-data.js";

export function rebuild() {
  /**
   * A rebuild's way in (Phase 6): the section a repo record describes. A uri
   * an admin deleted stays out. Only the record-derived table is written: the
   * app-only state (`itemState`) is keyed by uri and applies to the new row.
   */
  const ingestSection = Model.app.mutation({
    input: {
      did: v.string(),
      rkey: v.string(),
      cid: v.string(),
      type: v.string(),
      title: v.string(),
      artist: v.string(),
      drawingJson: v.string(),
      createdAt: v.string(),
    },
    handler: async (ctx, input): Promise<{ ingested: boolean }> => {
      const did = input.did as `did:${string}`;
      const uri = `at://${did}/${Collections.SECTION_COLLECTION}/${input.rkey}`;
      if ((await ctx.db.deletions.where({ uri }).first()) !== undefined) return { ingested: false };
      const fields = {
        cid: input.cid,
        type: checkType(input.type),
        title: input.title,
        artist: input.artist,
        drawingJson: JSON.stringify(parseDrawing(input.drawingJson, "blob")),
        createdAt: input.createdAt,
      };
      const existing = await ctx.db.sections.where({ uri }).first();
      if (existing !== undefined) {
        await ctx.db.sections.update(existing.id, fields);
      } else {
        await ctx.db.sections.insert({
          id: asId<"sections">(input.rkey),
          did,
          rkey: input.rkey,
          uri,
          ...fields,
        });
      }
      return { ingested: true };
    },
  });

  /** A rebuild's way in for a corpse record. */
  const ingestCorpse = Model.app.mutation({
    input: {
      did: v.string(),
      rkey: v.string(),
      cid: v.string(),
      title: v.string(),
      createdAt: v.string(),
      topUri: v.string(),
      topCid: v.string(),
      midUri: v.string(),
      midCid: v.string(),
      botUri: v.string(),
      botCid: v.string(),
    },
    handler: async (ctx, input): Promise<{ ingested: boolean }> => {
      const did = input.did as `did:${string}`;
      const uri = `at://${did}/${Collections.CORPSE_COLLECTION}/${input.rkey}`;
      if ((await ctx.db.deletions.where({ uri }).first()) !== undefined) return { ingested: false };
      const { did: _did, rkey: _rkey, ...fields } = input;
      const existing = await ctx.db.corpses.where({ uri }).first();
      if (existing !== undefined) {
        await ctx.db.corpses.update(existing.id, fields);
      } else {
        await ctx.db.corpses.insert({
          id: asId<"corpses">(input.rkey),
          did,
          rkey: input.rkey,
          uri,
          ...fields,
        });
      }
      return { ingested: true };
    },
  });

  const ingestLike = Model.app.mutation({
    input: {
      did: v.string(),
      rkey: v.string(),
      cid: v.string(),
      subjectUri: v.string(),
      subjectCid: v.string(),
      createdAt: v.string(),
    },
    handler: async (ctx, input): Promise<{ ingested: boolean }> => {
      const did = input.did as `did:${string}`;
      const uri = `at://${did}/${Collections.LIKE_COLLECTION}/${input.rkey}`;
      const { did: _did, rkey: _rkey, ...fields } = input;
      const existing = await ctx.db.likes.where({ uri }).first();
      if (existing !== undefined) {
        await ctx.db.likes.update(existing.id, fields);
      } else {
        await ctx.db.likes.insert({
          id: asId<"likes">(input.rkey),
          did,
          rkey: input.rkey,
          uri,
          ...fields,
        });
      }
      return { ingested: true };
    },
  });

  /**
   * After a complete walk of a repo: drop the index rows of that DID whose
   * record the walk did not see (deleted or never published). Only the record
   * tables; app data is never pruned.
   */
  const pruneUnseen = Model.app.mutation({
    input: { did: v.string(), collection: v.string(), seenJson: v.string() },
    handler: async (ctx, input): Promise<{ removed: string[] }> => {
      const did = input.did as `did:${string}`;
      const seen = new Set(JSON.parse(input.seenJson) as string[]);
      const table =
        input.collection === Collections.SECTION_COLLECTION
          ? ctx.db.sections
          : input.collection === Collections.CORPSE_COLLECTION
            ? ctx.db.corpses
            : ctx.db.likes;
      const removed: string[] = [];
      for (const row of await (table as typeof ctx.db.sections).where({ did }).collect()) {
        if (seen.has(row.uri)) continue;
        await (table as typeof ctx.db.sections).delete(row.id);
        removed.push(row.uri);
      }
      return { removed };
    },
  });

  const knownArtists = Model.app.query({
    input: {},
    handler: async (ctx): Promise<string[]> =>
      (await ctx.db.artists.where({}).collect()).map((row) => row.did),
  });

  const deletedUris = Model.app.query({
    input: {},
    handler: async (ctx): Promise<string[]> =>
      (await ctx.db.deletions.where({}).collect()).map((row) => row.uri),
  });

  return { ingestSection, ingestCorpse, ingestLike, pruneUnseen, knownArtists, deletedUris };
}
