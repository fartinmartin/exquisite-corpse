import * as v from "valibot";
import { StrongRefSchema } from "./refs.js";

/**
 * club.exquisitecorpse.like record.
 * Lives in the liker's repo and points at the liked section or corpse.
 */
export const LikeRecordSchema = v.object({
  $type: v.literal("club.exquisitecorpse.like"),
  subject: StrongRefSchema,
  createdAt: v.pipe(v.string(), v.isoTimestamp()),
});

export type LikeRecord = v.InferOutput<typeof LikeRecordSchema>;
