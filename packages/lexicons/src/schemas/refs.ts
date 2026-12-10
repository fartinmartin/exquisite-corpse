import * as v from "valibot";

/** An atproto `com.atproto.repo.strongRef`: a record URI pinned to a CID. */
export const StrongRefSchema = v.object({
  uri: v.string(),
  cid: v.string(),
});

/**
 * A blob reference as it appears in record JSON.
 * The blob itself (the drawing) is uploaded alongside the record.
 */
export const BlobRefSchema = v.object({
  $type: v.literal("blob"),
  ref: v.object({ $link: v.string() }),
  mimeType: v.string(),
  size: v.pipe(v.number(), v.integer(), v.minValue(0)),
});

export type StrongRef = v.InferOutput<typeof StrongRefSchema>;
export type BlobRef = v.InferOutput<typeof BlobRefSchema>;
