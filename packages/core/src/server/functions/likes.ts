import { asId, nextTid, v } from "@loom-sdk/app";
import type { LikeState } from "@ecc/lexicons";
import { Collections } from "../collections.js";
import { Model } from "../model.js";
import { Records } from "../records.js";
import { loadState } from "./item-state.js";
import { rememberArtist, requireCid } from "./record-writes.js";
import type { Context } from "./types.js";

export function likes(appDid: string, now: () => string) {
  const like = Model.app.mutation({
    input: { subjectUri: v.string(), subjectCid: v.string() },
    handler: async (ctx, input): Promise<LikeState> => {
      const actor = await ctx.auth.requireActor();
      const existing = await ctx.db.likes
        .where({ did: actor.did, subjectUri: input.subjectUri })
        .first();
      if (existing === undefined) {
        const rkey = nextTid();
        const createdAt = now();
        const record = {
          $type: Collections.LIKE_COLLECTION,
          subject: { uri: input.subjectUri, cid: input.subjectCid },
          createdAt,
        };
        Records.assertValidEccRecord(Collections.LIKE_COLLECTION, record);
        const published = await ctx.atproto.publish({
          kind: "repo",
          repo: actor.did,
          collection: Collections.LIKE_COLLECTION,
          rkey,
          record,
          lexicon: Records.RECORD_LEXICONS[Collections.LIKE_COLLECTION],
        });
        await rememberArtist(ctx, actor.did, appDid, createdAt);
        await ctx.db.likes.insert({
          id: asId<"likes">(rkey),
          did: actor.did,
          rkey,
          uri: published.uri,
          cid: requireCid(published),
          subjectUri: input.subjectUri,
          subjectCid: input.subjectCid,
          createdAt,
        });
      }
      return likeStateFor(ctx, input.subjectUri, actor.did);
    },
  });

  const unlike = Model.app.mutation({
    input: { subjectUri: v.string() },
    handler: async (ctx, input): Promise<LikeState> => {
      const actor = await ctx.auth.requireActor();
      const rows = await ctx.db.likes
        .where({ did: actor.did, subjectUri: input.subjectUri })
        .collect();
      for (const row of rows) {
        await ctx.atproto.publish({
          kind: "repo",
          repo: actor.did,
          collection: Collections.LIKE_COLLECTION,
          rkey: row.rkey,
          operation: "delete",
          record: {
            $type: Collections.LIKE_COLLECTION,
            subject: { uri: row.subjectUri, cid: row.subjectCid },
          },
        });
        await ctx.db.likes.delete(row.id);
      }
      return likeStateFor(ctx, input.subjectUri, actor.did);
    },
  });

  const likeState = Model.app.query({
    input: { subjectUri: v.string(), liker: v.string() },
    handler: async (ctx, input): Promise<LikeState> =>
      likeStateFor(ctx, input.subjectUri, input.liker),
  });

  return { like, unlike, likeState };
}

async function likeStateFor(ctx: Context, subjectUri: string, liker: string): Promise<LikeState> {
  const rows = await ctx.db.likes.where({ subjectUri }).collect();
  return {
    likes: (await loadState(ctx, subjectUri)).legacyLikes + rows.length,
    liked: liker !== "" && rows.some((row) => row.did === liker),
  };
}
