import { asId, ValidationError, v } from "@loom-sdk/app";
import { Collections } from "../collections.js";
import { Model } from "../model.js";
import { Records } from "../records.js";
import { checkType, drawingBytes, parseDrawing } from "./drawing-data.js";
import { loadStates, saveState } from "./item-state.js";
import { requireCid } from "./record-writes.js";

export function legacyImport(appDid: string) {
  /**
   * The Phase 8 import, one section: a put of the record under the Firestore
   * id (`publish` with a fixed rkey replaces, so a re-run is idempotent), the
   * index row upserted by uri (never `insert` on an existing id, L10), and the
   * legacy app-only state set in the same transaction. Only the app may
   * import: the records go to the club repo.
   */
  const importSection = Model.app.mutation({
    input: {
      rkey: v.string(),
      type: v.string(),
      title: v.string(),
      artist: v.string(),
      drawingJson: v.string(),
      createdAt: v.string(),
      hidden: v.boolean(),
      hiddenBy: v.string(),
      legacyLikes: v.number(),
    },
    handler: async (ctx, input): Promise<{ uri: string; cid: string; created: boolean }> => {
      const actor = await ctx.auth.requireActor();
      if (actor.did !== appDid)
        throw new ValidationError({ message: "only the app account imports" });
      const type = checkType(input.type);
      const bytes = drawingBytes(input.drawingJson);
      const drawingJson = JSON.stringify(parseDrawing(input.drawingJson, "blob"));
      const fields = { type, title: input.title, artist: input.artist, createdAt: input.createdAt };

      const blob = await ctx.atproto.uploadBlob({ data: bytes, type: "application/json" });
      const record = Records.sectionRecord(fields, blob);
      Records.assertValidEccRecord(Collections.SECTION_COLLECTION, record);
      const published = await ctx.atproto.publish({
        kind: "repo",
        repo: actor.did,
        collection: Collections.SECTION_COLLECTION,
        rkey: input.rkey,
        record,
        lexicon: Records.RECORD_LEXICONS[Collections.SECTION_COLLECTION],
      });
      const cid = requireCid(published);
      const uri = published.uri;

      const row = { cid, ...fields, drawingJson };
      const existing = await ctx.db.sections.where({ uri }).first();
      if (existing !== undefined) await ctx.db.sections.update(existing.id, row);
      else
        await ctx.db.sections.insert({
          id: asId<"sections">(input.rkey),
          did: actor.did,
          rkey: input.rkey,
          uri,
          ...row,
        });
      await saveState(ctx, uri, {
        hidden: input.hidden,
        hiddenBy: input.hiddenBy,
        legacyLikes: input.legacyLikes,
      });
      return { uri, cid, created: existing === undefined };
    },
  });

  /** The Phase 8 import, one corpse: its refs are the CIDs the sections were written with. */
  const importCorpse = Model.app.mutation({
    input: {
      rkey: v.string(),
      title: v.string(),
      createdAt: v.string(),
      topUri: v.string(),
      topCid: v.string(),
      midUri: v.string(),
      midCid: v.string(),
      botUri: v.string(),
      botCid: v.string(),
      hidden: v.boolean(),
      hiddenBy: v.string(),
      legacyLikes: v.number(),
    },
    handler: async (ctx, input): Promise<{ uri: string; cid: string; created: boolean }> => {
      const actor = await ctx.auth.requireActor();
      if (actor.did !== appDid)
        throw new ValidationError({ message: "only the app account imports" });
      const record = Records.corpseRecord({
        title: input.title,
        createdAt: input.createdAt,
        top: { uri: input.topUri, cid: input.topCid },
        mid: { uri: input.midUri, cid: input.midCid },
        bot: { uri: input.botUri, cid: input.botCid },
      });
      Records.assertValidEccRecord(Collections.CORPSE_COLLECTION, record);
      const published = await ctx.atproto.publish({
        kind: "repo",
        repo: actor.did,
        collection: Collections.CORPSE_COLLECTION,
        rkey: input.rkey,
        record,
        lexicon: Records.RECORD_LEXICONS[Collections.CORPSE_COLLECTION],
      });
      const cid = requireCid(published);
      const uri = published.uri;

      const row = {
        cid,
        title: input.title,
        createdAt: input.createdAt,
        topUri: input.topUri,
        topCid: input.topCid,
        midUri: input.midUri,
        midCid: input.midCid,
        botUri: input.botUri,
        botCid: input.botCid,
      };
      const existing = await ctx.db.corpses.where({ uri }).first();
      if (existing !== undefined) await ctx.db.corpses.update(existing.id, row);
      else
        await ctx.db.corpses.insert({
          id: asId<"corpses">(input.rkey),
          did: actor.did,
          rkey: input.rkey,
          uri,
          ...row,
        });
      await saveState(ctx, uri, {
        hidden: input.hidden,
        hiddenBy: input.hiddenBy,
        legacyLikes: input.legacyLikes,
      });
      return { uri, cid, created: existing === undefined };
    },
  });

  /** The import's way to bring a record's app-only state in line when the record itself is unchanged. */
  const importItemState = Model.app.mutation({
    input: { uri: v.string(), hidden: v.boolean(), hiddenBy: v.string(), legacyLikes: v.number() },
    handler: async (ctx, input): Promise<boolean> => {
      const actor = await ctx.auth.requireActor();
      if (actor.did !== appDid)
        throw new ValidationError({ message: "only the app account imports" });
      await saveState(ctx, input.uri, {
        hidden: input.hidden,
        hiddenBy: input.hiddenBy,
        legacyLikes: input.legacyLikes,
      });
      return true;
    },
  });

  /** One imported audit entry under a fixed id (an upsert), with its original time. */
  const importAudit = Model.app.mutation({
    input: {
      id: v.string(),
      did: v.string(),
      at: v.string(),
      action: v.string(),
      collection: v.string(),
      idsJson: v.string(),
      cascadedJson: v.string(),
      detail: v.string(),
      undoneBy: v.string(),
      undoes: v.string(),
    },
    handler: async (ctx, input): Promise<boolean> => {
      const actor = await ctx.auth.requireActor();
      if (actor.did !== appDid)
        throw new ValidationError({ message: "only the app account imports" });
      const { id, ...fields } = { ...input, did: input.did as `did:${string}` };
      const key = asId<"auditActions">(id);
      const existing = await ctx.db.auditActions.get(key);
      if (existing === undefined) await ctx.db.auditActions.insert({ id: key, ...fields });
      else await ctx.db.auditActions.update(key, fields);
      return existing === undefined;
    },
  });

  /**
   * What the import compares an archive against: the record rows' CIDs, every
   * app-only state, the audit rows and the like count. Small: no drawings.
   */
  const importSnapshot = Model.app.query({
    input: {},
    handler: async (ctx) => ({
      sections: (await ctx.db.sections.where({}).collect()).map((row) => ({
        uri: row.uri,
        cid: row.cid,
      })),
      corpses: (await ctx.db.corpses.where({}).collect()).map((row) => ({
        uri: row.uri,
        cid: row.cid,
      })),
      states: [...(await loadStates(ctx)).values()].map((row) => ({
        uri: row.uri,
        hidden: row.hidden,
        hiddenBy: row.hiddenBy,
        legacyLikes: row.legacyLikes,
      })),
      audit: [...(await ctx.db.auditActions.where({}).collect())],
      likes: await ctx.db.likes.where({}).count(),
    }),
  });

  return { importSection, importCorpse, importItemState, importAudit, importSnapshot };
}
