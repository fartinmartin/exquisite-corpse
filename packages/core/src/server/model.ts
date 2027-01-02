export * as Model from "./model.js";

import { defineApp, defineTable, defineView, field, v, type Did, type Row } from "@loom-sdk/app";
import { strongRefLexicon } from "@loom-sdk/app/lexicons";
import { Collections } from "./collections.js";
import { Records } from "./records.js";

/**
 * The index (D3). `sections`, `corpses` and `likes` mirror repo records and
 * carry their DID, rkey, uri and CID: they are record-derived, so they can be
 * wiped and rebuilt from the repos. Everything only this app knows lives in
 * its own tables (`itemState`, `deletions`, `artists`, `auditActions`), which a
 * rebuild never touches. Reads join `itemState` back in by record uri.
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
});

/**
 * Moderation state and frozen Firestore-era like counts, per record uri (a
 * section or a corpse). App-only: no repo record says it. A row exists only
 * while something is set (hidden, or `legacyLikes` above zero); an item with
 * no row is visible with no legacy likes. Keyed by uri rather than by the
 * record's row, so it outlives a wipe of the record tables and applies to the
 * rebuilt row of the same uri. `hiddenBy` is empty, an admin DID, or
 * `section:<uri>` when hiding a section hid the corpse.
 */
export const itemState = defineTable("itemState", {
  uri: v.string().server(),
  hidden: v.boolean().server(),
  hiddenBy: v.string().server(),
  legacyLikes: v.number().server(),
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
 * reads these repos along with the app's; loom's session table cannot list who
 * has signed in, so the index keeps its own roll. App data: a rebuild never
 * truncates it.
 */
export const artists = defineTable("artists", {
  did: v.did().server(),
  seenAt: v.string().server(),
});

const strongRef = () => field(v.object({ uri: v.string(), cid: v.string() }));

/**
 * How `ctx.records` turns a record the app publishes into its index row. Row ids
 * are the record keys, as the import and the rebuild write them.
 */
export const views = {
  likes: defineView({
    collection: Collections.LIKE_COLLECTION,
    table: "likes",
    row: { subject: strongRef(), createdAt: v.string() },
    map: (body, record) => ({
      did: record.did as Did,
      rkey: record.rkey,
      uri: record.uri,
      cid: record.cid,
      subjectUri: body.subject.uri,
      subjectCid: body.subject.cid,
      createdAt: body.createdAt,
    }),
    key: (record) => record.rkey,
    lexicon: Records.RECORD_LEXICONS[Collections.LIKE_COLLECTION],
    lexicons: [strongRefLexicon],
  }),
  corpses: defineView({
    collection: Collections.CORPSE_COLLECTION,
    table: "corpses",
    row: {
      top: strongRef(),
      mid: strongRef(),
      bot: strongRef(),
      title: v.string(),
      createdAt: v.string(),
    },
    map: (body, record) => ({
      did: record.did as Did,
      rkey: record.rkey,
      uri: record.uri,
      cid: record.cid,
      title: body.title,
      createdAt: body.createdAt,
      topUri: body.top.uri,
      topCid: body.top.cid,
      midUri: body.mid.uri,
      midCid: body.mid.cid,
      botUri: body.bot.uri,
      botCid: body.bot.cid,
    }),
    key: (record) => record.rkey,
    lexicon: Records.RECORD_LEXICONS[Collections.CORPSE_COLLECTION],
    lexicons: [strongRefLexicon],
  }),
};

/** `createBackend` reads the views from here; a view left out fails only when `ctx.records` runs. */
export const app = defineApp({
  tables: { sections, corpses, likes, itemState, auditActions, deletions, artists },
  views,
});
export const tables = app.tables;

export type SectionRow = Row<typeof sections>;
export type CorpseRow = Row<typeof corpses>;
export type ItemStateRow = Row<typeof itemState>;
export type LikeRow = Row<typeof likes>;
export type AuditRow = Row<typeof auditActions>;
export type DeletionRow = Row<typeof deletions>;
