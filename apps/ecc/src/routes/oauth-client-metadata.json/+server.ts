import { json } from "@sveltejs/kit";
import { clientMetadata } from "@ecc/core/server";
import { getLoom } from "#lib/server/loom.ts";
import type { RequestHandler } from "./$types";

/** The client metadata atproto servers fetch from `ECC_OAUTH_CLIENT_ID` (production and previews). */
export const GET: RequestHandler = async () => {
  const { oauth } = await getLoom();
  return json(clientMetadata(oauth), { headers: { "cache-control": "public, max-age=300" } });
};
