import { defineApp, defineTable, v, type Row } from "@loom-sdk/app";

/**
 * The index (D3). Every row mirrors a repo record and carries its DID, rkey,
 * uri and CID; `hidden`, `hiddenBy` and `legacyLikes` are app-only columns that
 * live beside the records and survive a rebuild.
 */

export const sections = defineTable("sections", {
  did: v.did().server(),
  rkey: v.string().server(),
  uri: v.string().server(),
  cid: v.string().server(),
  type: v.string().server(),
  title: v.string().server(),
  /** Empty when the repo owner drew it; guests carry a free-text name. */
  artist: v.string().server(),
  /** Serialized canvas-paint DrawingData, the full drawing JSON (D6). */
  drawingJson: v.string().server(),
  createdAt: v.string().server(),
  legacyLikes: v.number().server(),
  hidden: v.boolean().server(),
  hiddenBy: v.string().server(),
});

export const corpses = defineTable("corpses", {
  did: v.did().server(),
  rkey: v.string().server(),
  uri: v.string().server(),
  cid: v.string().server(),
  title: v.string().server(),
  createdAt: v.string().server(),
  topUri: v.string().server(),
  topCid: v.string().server(),
  midUri: v.string().server(),
  midCid: v.string().server(),
  botUri: v.string().server(),
  botCid: v.string().server(),
  legacyLikes: v.number().server(),
  hidden: v.boolean().server(),
  hiddenBy: v.string().server(),
});

export const likes = defineTable("likes", {
  did: v.did().server(),
  rkey: v.string().server(),
  uri: v.string().server(),
  cid: v.string().server(),
  subjectUri: v.string().server(),
  subjectCid: v.string().server(),
  createdAt: v.string().server(),
});

export const auditActions = defineTable("auditActions", {
  did: v.did().server(),
  at: v.string().server(),
  action: v.string().server(),
  collection: v.string().server(),
  idsJson: v.string().server(),
  cascadedJson: v.string().server(),
  detail: v.string().server(),
  undoneBy: v.string().server(),
  undoes: v.string().server(),
});

export const app = defineApp({ sections, corpses, likes, auditActions });
export const tables = app.tables;

export type SectionRow = Row<typeof sections>;
export type CorpseRow = Row<typeof corpses>;
export type LikeRow = Row<typeof likes>;
export type AuditRow = Row<typeof auditActions>;
