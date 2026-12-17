import type { Context } from "./types.js";

/** Every repo loom writes to returns the record's CID; strongRefs depend on it. */
export function requireCid(published: { uri: string; cid?: string }): string {
  if (published.cid === undefined) throw new Error(`the repo returned no CID for ${published.uri}`);
  return published.cid;
}

export async function rememberArtist(
  ctx: Context,
  { did, appDid, at }: { did: string; appDid: string; at: string },
): Promise<void> {
  if (did === appDid) return;
  const known = did as `did:${string}`;
  if ((await ctx.db.artists.where({ did: known }).first()) === undefined)
    await ctx.db.artists.insert({ did: known, seenAt: at });
}
