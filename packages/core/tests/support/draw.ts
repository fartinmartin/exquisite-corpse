import type { Client } from "../../src/server/client.js";

type Loom = ReturnType<typeof Client.create>;

/** Draw a section, throwing the tagged error `tryDraw` would have returned. */
export async function drawSection(
  client: Loom,
  actorDid: string,
  input: Parameters<Loom["Sections"]["tryDraw"]>[1],
): Promise<Client.Drawn> {
  const result = await client.Sections.tryDraw(actorDid, input);
  if (result instanceof Error) throw result;
  return result;
}
