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

/**
 * An admin delete of a record that lives in someone else's repo removes only
 * the index row (D4); the record stays in their repo. The index row was the one
 * place that remembered the delete, so this remembers it for a rebuild.
 */
export const deletions = defineTable("deletions", {
  uri: v.string().server(),
  collection: v.string().server(),
  did: v.did().server(),
  at: v.string().server(),
  by: v.string().server(),
});

/**
 * Every DID that has written a section or a like from its own repo. A rebuild
 * reads these repos along with the club's; loom's session table cannot list who
 * has signed in, so the index keeps its own roll. App data: a rebuild never
 * truncates it.
 */
export const artists = defineTable("artists", {
  did: v.did().server(),
  seenAt: v.string().server(),
});

export const app = defineApp({ sections, corpses, likes, auditActions, deletions, artists });
export const tables = app.tables;

export type SectionRow = Row<typeof sections>;
export type CorpseRow = Row<typeof corpses>;
export type LikeRow = Row<typeof likes>;
export type AuditRow = Row<typeof auditActions>;
export type DeletionRow = Row<typeof deletions>;
