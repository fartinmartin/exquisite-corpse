/**
 * Handle typeahead for sign-in, from the community service at typeahead.waow.tech
 * (docs: https://typeahead.waow.tech/llms.txt).
 *
 * Privacy: what the person types in the handle field (a prefix, from the second
 * character) is sent to this third-party service. That is acceptable here
 * because handles are public identifiers, nothing secret is in the field, and
 * the same prefix would go to Bluesky's own search anyway. Suggestions are only
 * a convenience: errors are swallowed and a typed handle always works.
 *
 * No `X-Client` header on purpose: it would force a CORS preflight per keystroke.
 */

/** The one place the endpoint lives. `app.bsky.actor.searchActorsTypeahead` on the same host is equivalent. */
export const TYPEAHEAD_URL = "https://typeahead.waow.tech/xrpc/tech.waow.typeahead.searchActors";

export const MIN_QUERY_LENGTH = 2;
export const MAX_SUGGESTIONS = 6;

export interface Suggestion {
  did: string;
  handle: string;
  displayName?: string;
  avatar?: string;
}

/** A trimmed query without its leading `@`, or null while it is too short to ask about. */
export function normalizeQuery(raw: string): string | null {
  const query = raw.trim().replace(/^@/, "").trim();
  return query.length >= MIN_QUERY_LENGTH ? query : null;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/** At most `MAX_SUGGESTIONS` well-formed actors from a response body; anything else is dropped. */
export function mapActors(body: unknown): Suggestion[] {
  const actors = (body as { actors?: unknown } | null)?.actors;
  if (!Array.isArray(actors)) return [];
  const out: Suggestion[] = [];
  for (const actor of actors) {
    if (out.length >= MAX_SUGGESTIONS) break;
    const did = text(actor?.did);
    const handle = text(actor?.handle);
    if (!did || !handle) continue;
    const displayName = text(actor.displayName);
    const avatar = text(actor.avatar);
    out.push({
      did,
      handle,
      ...(displayName ? { displayName } : {}),
      // an avatar is an <img src>: only ever load it over https
      ...(avatar?.startsWith("https://") ? { avatar } : {}),
    });
  }
  return out;
}

/** Results per normalized query, kept in memory for the session. */
export function createSuggestionCache() {
  const results = new Map<string, Suggestion[]>();
  return {
    get: (query: string) => results.get(query.toLowerCase()),
    set: (query: string, value: Suggestion[]) => void results.set(query.toLowerCase(), value),
    get size() {
      return results.size;
    },
  };
}

export type SuggestionCache = ReturnType<typeof createSuggestionCache>;

/**
 * Suggestions for a normalized query: from the cache, else the service. Never
 * throws; a network failure, 429, 503 or aborted request is an empty list that
 * is not cached.
 */
export async function searchActors(
  query: string,
  options: { signal?: AbortSignal; cache?: SuggestionCache; fetch?: typeof fetch } = {},
): Promise<Suggestion[]> {
  const cached = options.cache?.get(query);
  if (cached) return cached;
  try {
    const url = new URL(TYPEAHEAD_URL);
    url.searchParams.set("q", query);
    url.searchParams.set("limit", String(MAX_SUGGESTIONS));
    const response = await (options.fetch ?? fetch)(url, { signal: options.signal });
    if (!response.ok) return [];
    const actors = mapActors(await response.json());
    options.cache?.set(query, actors);
    return actors;
  } catch {
    return [];
  }
}
