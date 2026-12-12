import * as v from "valibot";
import { StrongRefSchema } from "./refs.js";

/**
 * club.exquisitecorpse.corpse record.
 * Each section is pinned to the section version that was assembled, so an
 * edited section cannot change a published corpse.
 */
export const CorpseRecordSchema = v.object({
  $type: v.literal("club.exquisitecorpse.corpse"),
  top: StrongRefSchema,
  mid: StrongRefSchema,
  bot: StrongRefSchema,
  title: v.pipe(v.string(), v.maxLength(200)),
  createdAt: v.pipe(v.string(), v.isoTimestamp()),
});

export type CorpseRecord = v.InferOutput<typeof CorpseRecordSchema>;
