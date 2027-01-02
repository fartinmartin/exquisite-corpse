import { v } from "@loom-sdk/app";
import type { LikeState } from "@ecc/lexicons";
import { Model } from "../model.js";
import { loadState } from "./item-state.js";
import { rememberArtist } from "./record-writes.js";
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
        const createdAt = now();
        await ctx.records.create("likes", {
          subject: { uri: input.subjectUri, cid: input.subjectCid },
          createdAt,
        });
        await rememberArtist(ctx, { did: actor.did, appDid, at: createdAt });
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
        await ctx.records.delete("likes", row.rkey);
        // Loom leaves a row without its mirror marker (one written before
        // `ctx.records`, or by a rebuild), so remove it here.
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
  const [rows, state] = await Promise.all([
    ctx.db.likes.where({ subjectUri }).collect(),
    loadState(ctx, subjectUri),
  ]);
  return {
    likes: state.legacyLikes + rows.length,
    liked: liker !== "" && rows.some((row) => row.did === liker),
  };
}
