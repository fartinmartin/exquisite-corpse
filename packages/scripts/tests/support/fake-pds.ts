import type { MemoryRepo } from "@loom-sdk/app/adapters";

/** A PDS in front of one memory repo: `listRecords`, `getRecord` and `getBlob`, which is all a rebuild or a verification reads. */
export function fakePds(repo: MemoryRepo): typeof fetch {
  return async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.endsWith("com.atproto.repo.listRecords")) {
      const collection = url.searchParams.get("collection");
      const all = repo.records.filter((entry) => entry.collection === collection);
      const start = Number(url.searchParams.get("cursor") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const page = all.slice(start, start + limit);
      return Response.json({
        records: page.map((entry) => ({ uri: entry.uri, cid: entry.cid, value: entry.record })),
        ...(start + limit < all.length ? { cursor: String(start + limit) } : {}),
      });
    }
    if (url.pathname.endsWith("com.atproto.repo.getRecord")) {
      const uri = `at://${url.searchParams.get("repo")}/${url.searchParams.get("collection")}/${url.searchParams.get("rkey")}`;
      const entry = repo.records.find((record) => record.uri === uri);
      if (entry === undefined)
        return Response.json({ error: "RecordNotFound", message: "not found" }, { status: 400 });
      return Response.json({ uri: entry.uri, cid: entry.cid, value: entry.record });
    }
    if (url.pathname.endsWith("com.atproto.sync.getBlob")) {
      const cid = url.searchParams.get("cid");
      const blob = repo.blobs.find((entry) => entry.ref.ref.$link === cid);
      if (blob !== undefined) return new Response(blob.data as unknown as BodyInit);
    }
    return new Response("not found", { status: 404 });
  };
}
