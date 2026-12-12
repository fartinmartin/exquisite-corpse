import * as v from "valibot";
import { DrawingDataSchema } from "./drawing.js";
import { StrongRefSchema } from "./refs.js";
import { SectionTypeSchema } from "./section.js";

/**
 * Shapes the app reads from its index. The index is a rebuildable view of the
 * repos (D3): every row carries the record's DID, rkey, uri and CID, while
 * `hidden`, `hiddenBy` and `legacyLikes` are app-only data that lives beside
 * the records and survives a rebuild.
 */

export const CollectionSchema = v.picklist(["sections", "corpses"]);

export const SectionIndexSchema = v.object({
  did: v.string(),
  rkey: v.string(),
  uri: v.string(),
  cid: v.string(),
  type: SectionTypeSchema,
  title: v.string(),
  artist: v.optional(v.string()),
  createdAt: v.pipe(v.string(), v.isoTimestamp()),
  /** The full drawing JSON is stored in the index row (D6). */
  drawing: DrawingDataSchema,
  /** Frozen Firestore-era like count; displayed likes add the like records. */
  legacyLikes: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  hidden: v.boolean(),
  hiddenBy: v.optional(v.string()),
  /** What's displayed: `legacyLikes` plus the like records. Set on listings. */
  likes: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
});

/** Why a corpse panel does not show its section: gone, or changed since the pin. */
export const PanelStateSchema = v.picklist(["present", "missing", "changed"]);

export const CorpsePanelSchema = v.object({
  /** The strongRef stored in the corpse record. */
  ref: StrongRefSchema,
  state: PanelStateSchema,
  /** The panel's index row when it still resolves; absent for a missing record. */
  section: v.optional(SectionIndexSchema),
});

export const CorpsePanelsSchema = v.object({
  top: CorpsePanelSchema,
  mid: CorpsePanelSchema,
  bot: CorpsePanelSchema,
});

const corpseFields = {
  did: v.string(),
  rkey: v.string(),
  uri: v.string(),
  cid: v.string(),
  title: v.string(),
  createdAt: v.pipe(v.string(), v.isoTimestamp()),
  legacyLikes: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  hidden: v.boolean(),
  hiddenBy: v.optional(v.string()),
} as const;

/** A corpse row for listings, without its panels. */
export const CorpseIndexSchema = v.object({
  ...corpseFields,
  likes: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  /** The section URIs its record pins. */
  refs: v.optional(v.object({ top: v.string(), mid: v.string(), bot: v.string() })),
  /** Changes whenever what the public sees in any section changes; part of image URLs. */
  panelKey: v.optional(v.string()),
});

/** A corpse with its three panels, as the corpse page builds them. */
export const CorpseWithPanelsSchema = v.object({
  ...CorpseIndexSchema.entries,
  panels: CorpsePanelsSchema,
});

export const LikeStateSchema = v.object({
  likes: v.pipe(v.number(), v.integer(), v.minValue(0)),
  liked: v.boolean(),
});

export const GalleryItemSchema = v.union([SectionIndexSchema, CorpseIndexSchema]);

export const GalleryPageSchema = v.object({
  items: v.array(GalleryItemSchema),
  page: v.pipe(v.number(), v.integer(), v.minValue(0)),
  hasMore: v.boolean(),
});

export const AuditActionSchema = v.picklist([
  "hide",
  "unhide",
  "delete",
  "make-corpse",
  "rerender-thumb",
  "site-mode",
  "reset-likes",
  "repair-refs",
]);

/** One admin action; `did` is the signed-in admin (D10). */
export const AuditEntrySchema = v.object({
  id: v.string(),
  at: v.pipe(v.string(), v.isoTimestamp()),
  action: AuditActionSchema,
  did: v.string(),
  collection: v.optional(CollectionSchema),
  ids: v.array(v.string()),
  cascaded: v.optional(v.array(v.string())),
  detail: v.optional(v.string()),
  undoneBy: v.optional(v.string()),
  undoes: v.optional(v.string()),
});

export type Collection = v.InferOutput<typeof CollectionSchema>;
export type SectionIndex = v.InferOutput<typeof SectionIndexSchema>;
export type PanelState = v.InferOutput<typeof PanelStateSchema>;
export type CorpsePanel = v.InferOutput<typeof CorpsePanelSchema>;
export type CorpsePanels = v.InferOutput<typeof CorpsePanelsSchema>;
export type CorpseIndex = v.InferOutput<typeof CorpseIndexSchema>;
export type CorpseWithPanels = v.InferOutput<typeof CorpseWithPanelsSchema>;
export type LikeState = v.InferOutput<typeof LikeStateSchema>;
export type GalleryItem = v.InferOutput<typeof GalleryItemSchema>;
export type GalleryPageOf<T> = { items: T[]; page: number; hasMore: boolean };
export type GalleryPage = GalleryPageOf<GalleryItem>;
export type AuditAction = v.InferOutput<typeof AuditActionSchema>;
export type AuditEntry = v.InferOutput<typeof AuditEntrySchema>;
