// TEMPORARY (2026-12-12): which redirect forms does Netlify leave alone? Removed right after.
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ url }) => {
  const mode = url.searchParams.get("mode");
  const target =
    mode === "abs"
      ? `${url.origin}/gallery`
      : mode === "empty"
        ? "/gallery?"
        : mode === "own"
          ? "/gallery?a=1"
          : mode === "hash"
            ? "/gallery#top"
            : "/gallery";
  return new Response(null, { status: 303, headers: { location: target } });
};
