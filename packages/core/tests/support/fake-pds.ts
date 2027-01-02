import type { memoryRepos } from "@loom-sdk/app";

/** A PDS in front of memory repos: `listRecords` and `getBlob`, which is all a rebuild reads. */
export function fakePds(env: { readonly repos: ReturnType<typeof memoryRepos> }): typeof fetch {
  return async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.endsWith("com.atproto.repo.listRecords")) {
      const repo = env.repos.of(url.searchParams.get("repo") as `did:${string}`);
      const collection = url.searchParams.get("collection");
      const records = repo.records
        .filter((entry) => entry.collection === collection)
        .map((entry) => ({ uri: entry.uri, cid: entry.cid, value: entry.record }));
      return Response.json({ records });
    }
    if (url.pathname.endsWith("com.atproto.sync.getBlob")) {
      const repo = env.repos.of(url.searchParams.get("did") as `did:${string}`);
      const cid = url.searchParams.get("cid");
      const blob = repo.blobs.find((entry) => entry.ref.ref.$link === cid);
      if (blob !== undefined) return new Response(new Uint8Array(blob.data));
    }
    return new Response("not found", { status: 404 });
  };
}
