import * as v from "valibot";
import { BlobRefSchema } from "./refs.js";

export const SectionTypeSchema = v.picklist(["top", "mid", "bot"]);

/**
 * club.exquisitecorpse.section record.
 * The drawing is a `application/json` blob (D6): the record holds no drawing
 * data, so it stays small and free of floating-point fields.
 */
export const SectionRecordSchema = v.object({
  $type: v.literal("club.exquisitecorpse.section"),
  type: SectionTypeSchema,
  title: v.pipe(v.string(), v.maxLength(200)),
  /** Free-text name for a guest drawing; omitted when the repo owner drew it. */
  artist: v.optional(v.pipe(v.string(), v.maxLength(200))),
  drawing: BlobRefSchema,
  createdAt: v.pipe(v.string(), v.isoTimestamp()),
});

export type SectionType = v.InferOutput<typeof SectionTypeSchema>;
export type SectionRecord = v.InferOutput<typeof SectionRecordSchema>;
