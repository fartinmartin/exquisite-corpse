import { describe, expect, it, vi } from "vite-plus/test";
import {
  MAX_SUGGESTIONS,
  TYPEAHEAD_URL,
  createSuggestionCache,
  mapActors,
  normalizeQuery,
  searchActors,
} from "#lib/auth/typeahead.ts";

describe("normalizeQuery", () => {
  it("waits for two characters after trimming and a leading @", () => {
    expect(normalizeQuery("")).toBeNull();
    expect(normalizeQuery("a")).toBeNull();
    expect(normalizeQuery(" @a ")).toBeNull();
    expect(normalizeQuery("@")).toBeNull();
    expect(normalizeQuery("al")).toBe("al");
    expect(normalizeQuery("  @alice.bsky.social ")).toBe("alice.bsky.social");
  });
});

describe("mapActors", () => {
  it("keeps well-formed actors, at most six", () => {
    const actors = Array.from({ length: 9 }, (_, i) => ({ did: `did:plc:${i}`, handle: `h${i}` }));
    expect(mapActors({ actors })).toHaveLength(MAX_SUGGESTIONS);
  });

  it("drops rows without a did or handle, and non-https avatars", () => {
    expect(
      mapActors({
        actors: [
          { did: "did:plc:1", handle: "a.test", displayName: "A", avatar: "https://x.test/a.jpg" },
          { did: "did:plc:2" },
          { handle: "c.test" },
          null,
          { did: "did:plc:4", handle: "d.test", avatar: "http://x.test/d.jpg" },
        ],
      }),
    ).toEqual([
      { did: "did:plc:1", handle: "a.test", displayName: "A", avatar: "https://x.test/a.jpg" },
      { did: "did:plc:4", handle: "d.test" },
    ]);
  });

  it("is empty for anything else", () => {
    for (const body of [null, undefined, {}, { actors: "no" }, []])
      expect(mapActors(body)).toEqual([]);
  });
});

describe("createSuggestionCache", () => {
  it("remembers results per query, ignoring case", () => {
    const cache = createSuggestionCache();
    expect(cache.get("al")).toBeUndefined();
    cache.set("Al", []);
    expect(cache.get("al")).toEqual([]);
    expect(cache.size).toBe(1);
  });
});

describe("searchActors", () => {
  const ok = (actors: unknown[]) =>
    vi.fn(async () => new Response(JSON.stringify({ actors }), { status: 200 }));

  it("asks for the prefix with a limit and no custom headers, then caches", async () => {
    const fetch = ok([{ did: "did:plc:1", handle: "alice.test" }]);
    const cache = createSuggestionCache();
    const first = await searchActors("ali", { fetch, cache });
    const second = await searchActors("ali", { fetch, cache });
    expect(first).toEqual(second);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.href).toBe(`${TYPEAHEAD_URL}?q=ali&limit=${MAX_SUGGESTIONS}`);
    expect(init.headers).toBeUndefined();
  });

  it("swallows 429, 503 and network failures, and does not cache them", async () => {
    const cache = createSuggestionCache();
    for (const status of [429, 503]) {
      const fetch = vi.fn(async () => new Response("", { status }));
      expect(await searchActors("ali", { fetch, cache })).toEqual([]);
    }
    const down = vi.fn(async () => {
      throw new TypeError("offline");
    });
    expect(await searchActors("ali", { fetch: down, cache })).toEqual([]);
    expect(cache.size).toBe(0);
  });
});
