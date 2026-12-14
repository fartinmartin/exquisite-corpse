export * as Functions from "./index.js";

import { gallery } from "./gallery.js";
import { legacyImport } from "./legacy-import.js";
import { likes } from "./likes.js";
import { moderation } from "./moderation.js";
import { rebuild } from "./rebuild.js";
import type { Options } from "./types.js";

export type { Options } from "./types.js";
export type { Sort } from "./gallery.js";
export { DrawingTooLargeError } from "./drawing-data.js";

export type Instance = ReturnType<typeof create>;

/** Loom uses these keys for handler calls and references to durable work. */
export function create(options: Options) {
  const now = () => new Date(options.now?.() ?? Date.now()).toISOString();
  return {
    ...gallery(options, now),
    ...likes(options.appDid, now),
    ...moderation(options.appDid, now),
    ...rebuild(),
    ...legacyImport(options.appDid),
  };
}
