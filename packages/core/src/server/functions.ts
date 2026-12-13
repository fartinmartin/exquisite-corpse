import { createHash } from "node:crypto";
import { ValidationError, asId, nextTid, v, type Ctx } from "@loom-sdk/app";
import type {
  CorpseIndex,
  CorpsePanel,
  CorpseWithPanels,
  DrawingData,
  GalleryPageOf,
  LikeState,
  SectionIndex,
  SectionType,
} from "@ecc/lexicons";
import {
  CORPSE_COLLECTION,
  LIKE_COLLECTION,
  SECTION_COLLECTION,
  SECTION_TYPES,
  isCollection,
  isSectionType,
  type Collection,
} from "./constants.js";
import { RECORD_LEXICONS, assertValidEccRecord, corpseRecord, sectionRecord } from "./records.js";
import { LegacyBlob, MAX_DRAWING_BYTES } from "@ecc/lexicons";
import {
  app,
  tables,
  type AuditRow,
  type CorpseRow,
  type ItemStateRow,
  type SectionRow,
} from "./model.js";

export class DrawingTooLargeError extends Error {
  override readonly name = "DrawingTooLargeError";
  constructor(readonly kb: number) {
    super(
      `that drawing is too big to save (${kb} kb, limit ${Math.round(MAX_DRAWING_BYTES / 1000)} kb)`,
    );
  }
}

export interface FunctionOptions {
  readonly appDid: string;
  readonly now?: () => number;
  readonly random?: () => number;
}

type CtxTables = Ctx<typeof tables>;

const iso = (options: FunctionOptions): string =>
  new Date(options.now?.() ?? Date.now()).toISOString();

function sectionUri(did: string, rkey: string): string {
  return `at://${did}/${SECTION_COLLECTION}/${rkey}`;
}

/**
 * What only this app knows about a record (the `itemState` table): hidden,
 * who hid it, and the frozen legacy like count. No row means the defaults.
 */
export interface ItemState {
  readonly hidden: boolean;
  readonly hiddenBy: string;
  readonly legacyLikes: number;
}

export const NO_STATE: ItemState = { hidden: false, hiddenBy: "", legacyLikes: 0 };

type States = ReadonlyMap<string, ItemStateRow>;

const stateOf = (states: States, uri: string): ItemState => states.get(uri) ?? NO_STATE;

/** Every `itemState` row, by uri. Rows exist only for hidden or legacy-liked items, so this is small. */
async function loadStates(ctx: CtxTables): Promise<States> {
  return new Map((await ctx.db.itemState.where({}).collect()).map((row) => [row.uri, row]));
}

async function loadState(ctx: CtxTables, uri: string): Promise<ItemState> {
  return (await ctx.db.itemState.get(asId<"itemState">(uri))) ?? NO_STATE;
}

/** Upserts a uri's state; a state back at the defaults deletes its row. */
async function saveState(ctx: CtxTables, uri: string, patch: Partial<ItemState>): Promise<void> {
  const id = asId<"itemState">(uri);
  const existing = await ctx.db.itemState.get(id);
  const next = { ...(existing ?? NO_STATE), ...patch };
  const isDefault = !next.hidden && next.hiddenBy === "" && next.legacyLikes === 0;
  if (isDefault) {
    if (existing !== undefined) await ctx.db.itemState.delete(id);
    return;
  }
  const fields = { hidden: next.hidden, hiddenBy: next.hiddenBy, legacyLikes: next.legacyLikes };
  if (existing === undefined) await ctx.db.itemState.insert({ id, uri, ...fields });
  else await ctx.db.itemState.update(id, fields);
}

export function toSection(row: SectionRow, state: ItemState = NO_STATE): SectionIndex {
  return {
    did: row.did,
    rkey: row.rkey,
    uri: row.uri,
    cid: row.cid,
    type: row.type as SectionType,
    title: row.title,
    ...(row.artist === "" ? {} : { artist: row.artist }),
    createdAt: row.createdAt,
    drawing: JSON.parse(row.drawingJson) as DrawingData,
    ...(state.legacyLikes > 0 ? { legacyLikes: state.legacyLikes } : {}),
    hidden: state.hidden,
    ...(state.hiddenBy === "" ? {} : { hiddenBy: state.hiddenBy }),
  };
}

export function toCorpse(row: CorpseRow, state: ItemState = NO_STATE): CorpseIndex {
  return {
    refs: { top: row.topUri, mid: row.midUri, bot: row.botUri },
    did: row.did,
    rkey: row.rkey,
    uri: row.uri,
    cid: row.cid,
    title: row.title,
    createdAt: row.createdAt,
    ...(state.legacyLikes > 0 ? { legacyLikes: state.legacyLikes } : {}),
    hidden: state.hidden,
    ...(state.hiddenBy === "" ? {} : { hiddenBy: state.hiddenBy }),
  };
}

/** A hash of what the public sees in each section: the section's CID, or nothing. */
function panelKey(
  row: CorpseRow,
  find: (uri: string) => { row: SectionRow; state: ItemState } | undefined,
): string {
  const seen = [
    [row.topUri, row.topCid],
    [row.midUri, row.midCid],
    [row.botUri, row.botCid],
  ].map(([uri, cid]) => {
    const section = find(uri!);
    return section !== undefined && !section.state.hidden && section.row.cid === cid ? cid : "";
  });
  return createHash("sha256").update(seen.join(",")).digest("hex").slice(0, 16);
}

async function toCorpses(ctx: CtxTables, rows: readonly CorpseRow[]): Promise<CorpseIndex[]> {
  const states = await loadStates(ctx);
  const sections = new Map(
    (await ctx.db.sections.where({}).collect()).map((section) => [
      section.uri,
      { row: section, state: stateOf(states, section.uri) },
    ]),
  );
  return rows.map((row) => ({
    ...toCorpse(row, stateOf(states, row.uri)),
    panelKey: panelKey(row, (uri) => sections.get(uri)),
  }));
}

function panel(
  ref: { uri: string; cid: string },
  found: { row: SectionRow; state: ItemState } | undefined,
  includeHidden: boolean,
): CorpsePanel {
  if (found === undefined || (found.state.hidden && !includeHidden))
    return { ref, state: "missing" };
  const section = toSection(found.row, found.state);
  if (found.row.cid !== ref.cid) return { ref, state: "changed", section };
  return { ref, state: "present", section };
}

async function panelRows(
  ctx: CtxTables,
  row: CorpseRow,
  includeHidden: boolean,
): Promise<CorpseWithPanels> {
  const refs = {
    top: { uri: row.topUri, cid: row.topCid },
    mid: { uri: row.midUri, cid: row.midCid },
    bot: { uri: row.botUri, cid: row.botCid },
  };

  const panels = {} as Record<SectionType, CorpsePanel>;
  const found = new Map<string, { row: SectionRow; state: ItemState }>();
  for (const type of SECTION_TYPES) {
    const section = await ctx.db.sections.where({ uri: refs[type].uri }).first();
    if (section !== undefined)
      found.set(section.uri, { row: section, state: await loadState(ctx, section.uri) });
    panels[type] = panel(refs[type], found.get(refs[type].uri), includeHidden);
  }

  return {
    ...toCorpse(row, await loadState(ctx, row.uri)),
    panelKey: panelKey(row, (uri) => found.get(uri)),
    panels,
  };
}

function checkType(value: string): SectionType {
  if (!isSectionType(value))
    throw new ValidationError({ message: `unknown section type: ${value}` });
  return value;
}

function checkCollection(value: string): Collection {
  if (!isCollection(value)) throw new ValidationError({ message: `unknown collection: ${value}` });
  return value;
}

function parseDrawing(json: string, source: "editor" | "blob" = "editor"): DrawingData {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new ValidationError({ message: "drawing is not valid JSON" });
  }
  if (source === "blob") {
    const legacy = LegacyBlob.decode(value);
    if (legacy) return legacy;
  }
  if (typeof value !== "object" || value === null || !Array.isArray((value as DrawingData).paths)) {
    throw new ValidationError({ message: "drawing is not a canvas-paint DrawingData" });
  }
  return value as DrawingData;
}

/** Every repo loom writes to returns the record's CID; strongRefs depend on it. */
function requireCid(published: { uri: string; cid?: string }): string {
  if (published.cid === undefined) throw new Error(`the repo returned no CID for ${published.uri}`);
  return published.cid;
}

export type Sort = "date" | "likes";

/**
 * One page of rows, newest or most liked first. "Most liked" has to rank every
 * match before paging, so likes are counted for all of them.
 */
async function ranked<Row extends { uri: string; createdAt: string }>(
  ctx: CtxTables,
  rows: readonly Row[],
  states: States,
  input: { offset: number; limit: number; sort: string },
) {
  const records = await ctx.db.likes.where({}).countBy("subjectUri");
  const total = (row: Row) => stateOf(states, row.uri).legacyLikes + (records.get(row.uri) ?? 0);
  const sorted = [...rows].sort(
    (a, b) =>
      (input.sort === "likes" ? total(b) - total(a) : 0) || b.createdAt.localeCompare(a.createdAt),
  );
  return {
    rows: sorted.slice(input.offset, input.offset + input.limit),
    page: Math.max(0, Math.floor(input.offset / Math.max(1, input.limit))),
    hasMore: sorted.length > input.offset + input.limit,
    total,
  };
}

/** Inserts, updates and deletes stage their own publish through the handler. */
export function createFunctions(options: FunctionOptions) {
  const now = () => iso(options);
  const random = options.random ?? Math.random;

  const saveSection = app.mutation({
    input: {
      type: v.string(),
      title: v.string(),
      artist: v.string(),
      drawingJson: v.string(),
    },
    handler: async (ctx, input): Promise<SectionIndex> => {
      const type = checkType(input.type);
      const drawing = parseDrawing(input.drawingJson);
      const actor = await ctx.auth.requireActor();
      const rkey = nextTid();

      const drawingJson = JSON.stringify(drawing);
      const createdAt = now();
      const bytes = new TextEncoder().encode(drawingJson);
      if (bytes.byteLength > MAX_DRAWING_BYTES)
        throw new DrawingTooLargeError(Math.round(bytes.byteLength / 1000));
      const blob = await ctx.atproto.uploadBlob({
        data: bytes,
        type: "application/json",
      });

      const record = {
        $type: SECTION_COLLECTION,
        type,
        title: input.title,
        ...(input.artist === "" ? {} : { artist: input.artist }),
        drawing: blob,
        createdAt,
      };
      assertValidEccRecord(SECTION_COLLECTION, record);
      const published = await ctx.atproto.publish({
        kind: "repo",
        repo: actor.did,
        collection: SECTION_COLLECTION,
        rkey,
        record,
        lexicon: RECORD_LEXICONS[SECTION_COLLECTION],
      });

      await rememberArtist(ctx, actor.did, options.appDid, createdAt);
      const row = await ctx.db.sections.insert({
        id: asId<"sections">(rkey),
        did: actor.did,
        rkey,
        uri: published.uri,
        cid: requireCid(published),
        type,
        title: input.title,
        artist: input.artist,
        drawingJson,
        createdAt,
      });

      return toSection(row);
    },
  });

  const assembleCorpse = app.mutation({
    input: {
      title: v.string(),
      topUri: v.string(),
      topCid: v.string(),
      midUri: v.string(),
      midCid: v.string(),
      botUri: v.string(),
      botCid: v.string(),
    },
    handler: async (ctx, input): Promise<CorpseIndex> => {
      const actor = await ctx.auth.requireActor();
      const rkey = nextTid();
      const createdAt = now();
      const record = {
        $type: CORPSE_COLLECTION,
        top: { uri: input.topUri, cid: input.topCid },
        mid: { uri: input.midUri, cid: input.midCid },
        bot: { uri: input.botUri, cid: input.botCid },
        title: input.title,
        createdAt,
      };
      assertValidEccRecord(CORPSE_COLLECTION, record);
      const published = await ctx.atproto.publish({
        kind: "repo",
        repo: actor.did,
        collection: CORPSE_COLLECTION,
        rkey,
        record,
        lexicon: RECORD_LEXICONS[CORPSE_COLLECTION],
      });

      const row = await ctx.db.corpses.insert({
        id: asId<"corpses">(rkey),
        did: actor.did,
        rkey,
        uri: published.uri,
        cid: requireCid(published),
        title: input.title,
        createdAt,
        topUri: input.topUri,
        topCid: input.topCid,
        midUri: input.midUri,
        midCid: input.midCid,
        botUri: input.botUri,
        botCid: input.botCid,
      });

      return toCorpse(row);
    },
  });

  const getSection = app.query({
    input: { uri: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<SectionIndex | null> => {
      const row = await ctx.db.sections.where({ uri: input.uri }).first();
      if (row === undefined) return null;
      const state = await loadState(ctx, row.uri);
      if (state.hidden && !input.includeHidden) return null;
      return toSection(row, state);
    },
  });

  const getCorpse = app.query({
    input: { uri: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<CorpseWithPanels | null> => {
      const row = await ctx.db.corpses.where({ uri: input.uri }).first();
      if (row === undefined) return null;
      if ((await loadState(ctx, row.uri)).hidden && !input.includeHidden) return null;
      return panelRows(ctx, row, input.includeHidden);
    },
  });

  const listSections = app.query({
    input: {
      offset: v.number(),
      limit: v.number(),
      sort: v.string(),
      type: v.string(),
      did: v.string(),
      artist: v.string(),
      includeHidden: v.boolean(),
    },
    handler: async (ctx, input): Promise<GalleryPageOf<SectionIndex>> => {
      const where = {
        ...(input.type === "" ? {} : { type: input.type }),
        ...(input.did === "" ? {} : { did: input.did as `did:${string}` }),
        ...(input.artist === "" ? {} : { artist: input.artist }),
      };
      const states = await loadStates(ctx);
      const { rows, page, hasMore, total } = await ranked(
        ctx,
        (await ctx.db.sections.where(where).collect()).filter(
          (row) => input.includeHidden || !stateOf(states, row.uri).hidden,
        ),
        states,
        input,
      );
      return {
        items: rows.map((row) => ({
          ...toSection(row, stateOf(states, row.uri)),
          likes: total(row),
        })),
        page,
        hasMore,
      };
    },
  });

  const listCorpses = app.query({
    input: { offset: v.number(), limit: v.number(), sort: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<GalleryPageOf<CorpseIndex>> => {
      const states = await loadStates(ctx);
      const { rows, page, hasMore, total } = await ranked(
        ctx,
        (await ctx.db.corpses.where({}).collect()).filter(
          (row) => input.includeHidden || !stateOf(states, row.uri).hidden,
        ),
        states,
        input,
      );
      const corpses = await toCorpses(ctx, rows);
      return {
        items: corpses.map((corpse, index) => ({ ...corpse, likes: total(rows[index]!) })),
        page,
        hasMore,
      };
    },
  });

  /**
   * L8: a random visible sibling. There is no loom-native random query yet, so
   * this scans the (small) index. Replace with the loom primitive when it lands.
   */
  const randomSibling = app.query({
    input: { type: v.string(), excludeUri: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<SectionIndex | null> => {
      const type = checkType(input.type);
      const states = await loadStates(ctx);
      const rows = await ctx.db.sections.query({ where: { type } }).collect();
      const candidates = rows.filter(
        (row) =>
          row.uri !== input.excludeUri && (input.includeHidden || !stateOf(states, row.uri).hidden),
      );
      if (candidates.length === 0) return null;
      const picked =
        candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))]!;
      return toSection(picked, stateOf(states, picked.uri));
    },
  });

  /** A random visible corpse out of all of them, skipping the one on screen. */
  const randomCorpse = app.query({
    input: { excludeUri: v.string() },
    handler: async (ctx, input): Promise<CorpseIndex | null> => {
      const states = await loadStates(ctx);
      // Hidden state is in its own table, so the visible set is a filter, not a `where`.
      const others = (await ctx.db.corpses.where({}).collect()).filter(
        (entry) => entry.uri !== input.excludeUri && !stateOf(states, entry.uri).hidden,
      );
      const row = others[Math.floor(random() * others.length)];
      return row === undefined ? null : toCorpse(row, stateOf(states, row.uri));
    },
  });

  /** Every visible corpse that uses the section, newest first. */
  const corpsesForSection = app.query({
    input: { uri: v.string(), includeHidden: v.boolean() },
    handler: async (ctx, input): Promise<CorpseIndex[]> => {
      const states = await loadStates(ctx);
      const rows = await ctx.db.corpses
        .query({ where: {}, orderBy: { by: "createdAt", direction: "desc" } })
        .collect();
      return toCorpses(
        ctx,
        rows.filter(
          (row) =>
            (row.topUri === input.uri || row.midUri === input.uri || row.botUri === input.uri) &&
            (input.includeHidden || !stateOf(states, row.uri).hidden),
        ),
      );
    },
  });

  const like = app.mutation({
    input: { subjectUri: v.string(), subjectCid: v.string() },
    handler: async (ctx, input): Promise<LikeState> => {
      const actor = await ctx.auth.requireActor();
      const existing = await ctx.db.likes
        .where({ did: actor.did, subjectUri: input.subjectUri })
        .first();
      if (existing === undefined) {
        const rkey = nextTid();
        const createdAt = now();
        const record = {
          $type: LIKE_COLLECTION,
          subject: { uri: input.subjectUri, cid: input.subjectCid },
          createdAt,
        };
        assertValidEccRecord(LIKE_COLLECTION, record);
        const published = await ctx.atproto.publish({
          kind: "repo",
          repo: actor.did,
          collection: LIKE_COLLECTION,
          rkey,
          record,
          lexicon: RECORD_LEXICONS[LIKE_COLLECTION],
        });
        await rememberArtist(ctx, actor.did, options.appDid, createdAt);
        await ctx.db.likes.insert({
          id: asId<"likes">(rkey),
          did: actor.did,
          rkey,
          uri: published.uri,
          cid: requireCid(published),
          subjectUri: input.subjectUri,
          subjectCid: input.subjectCid,
          createdAt,
        });
      }
      return likeStateFor(ctx, input.subjectUri, actor.did);
    },
  });

  const unlike = app.mutation({
    input: { subjectUri: v.string() },
    handler: async (ctx, input): Promise<LikeState> => {
      const actor = await ctx.auth.requireActor();
      const rows = await ctx.db.likes
        .where({ did: actor.did, subjectUri: input.subjectUri })
        .collect();
      for (const row of rows) {
        await ctx.atproto.publish({
          kind: "repo",
          repo: actor.did,
          collection: LIKE_COLLECTION,
          rkey: row.rkey,
          operation: "delete",
          record: { $type: LIKE_COLLECTION, subject: { uri: row.subjectUri, cid: row.subjectCid } },
        });
        await ctx.db.likes.delete(row.id);
      }
      return likeStateFor(ctx, input.subjectUri, actor.did);
    },
  });

  const likeState = app.query({
    input: { subjectUri: v.string(), liker: v.string() },
    handler: async (ctx, input): Promise<LikeState> =>
      likeStateFor(ctx, input.subjectUri, input.liker),
  });

  /** `changed` is what the cascade touched, not the item itself. */
  const setHidden = app.mutation({
    input: { collection: v.string(), uri: v.string(), hidden: v.boolean(), by: v.string() },
    handler: async (ctx, input): Promise<{ changed: string[] }> => {
      const collection = checkCollection(input.collection);
      const changed: string[] = [];
      const hide = (hidden: boolean, by: string) => ({ hidden, hiddenBy: hidden ? by : "" });
      if (collection === "corpses") {
        const row = await ctx.db.corpses.where({ uri: input.uri }).first();
        if (row === undefined) return { changed };
        await saveState(ctx, row.uri, hide(input.hidden, input.by));
        return { changed };
      }

      const row = await ctx.db.sections.where({ uri: input.uri }).first();
      if (row === undefined) return { changed };
      await saveState(ctx, row.uri, hide(input.hidden, input.by));

      const all = await ctx.db.corpses.query({ where: {} }).collect();
      const states = await loadStates(ctx);
      const cause = `section:${input.uri}`;
      for (const corpse of all) {
        const uses =
          corpse.topUri === input.uri || corpse.midUri === input.uri || corpse.botUri === input.uri;
        if (!uses) continue;
        const state = stateOf(states, corpse.uri);
        if (input.hidden) {
          if (state.hidden) continue;
          await saveState(ctx, corpse.uri, { hidden: true, hiddenBy: cause });
          changed.push(corpse.uri);
        } else if (state.hiddenBy === cause) {
          await saveState(ctx, corpse.uri, hide(false, ""));
          changed.push(corpse.uri);
        }
      }
      return { changed };
    },
  });

  /** D4: delete the index row, and the repo record only when it is the app's. */
  const removeItem = app.mutation({
    input: { collection: v.string(), uri: v.string() },
    handler: async (ctx, input): Promise<{ deleted: boolean; recordDeleted: boolean }> => {
      const collection = checkCollection(input.collection);

      const removeRecord = async (did: string, rkey: string): Promise<boolean> => {
        if (did !== options.appDid) return false;
        const actor = await ctx.auth.requireActor();
        await ctx.atproto.publish({
          kind: "repo",
          repo: actor.did,
          collection: collection === "sections" ? SECTION_COLLECTION : CORPSE_COLLECTION,
          rkey,
          operation: "delete",
          record: { $type: collection === "sections" ? SECTION_COLLECTION : CORPSE_COLLECTION },
        });
        return true;
      };

      /** The record is still in its owner's repo: remember, so a rebuild doesn't bring the row back. */
      const remember = async (
        row: { uri: string; did: `did:${string}` },
        recordDeleted: boolean,
      ) => {
        if (recordDeleted) return;
        const actor = await ctx.auth.requireActor();
        await ctx.db.deletions.insert({
          uri: row.uri,
          collection,
          did: row.did,
          at: now(),
          by: actor.did,
        });
      };

      if (collection === "sections") {
        const row = await ctx.db.sections.where({ uri: input.uri }).first();
        if (row === undefined) return { deleted: false, recordDeleted: false };
        const recordDeleted = await removeRecord(row.did, row.rkey);
        await remember(row, recordDeleted);
        await ctx.db.sections.delete(row.id);
        await saveState(ctx, row.uri, NO_STATE);
        return { deleted: true, recordDeleted };
      }

      const row = await ctx.db.corpses.where({ uri: input.uri }).first();
      if (row === undefined) return { deleted: false, recordDeleted: false };
      const recordDeleted = await removeRecord(row.did, row.rkey);
      await remember(row, recordDeleted);
      await ctx.db.corpses.delete(row.id);
      await saveState(ctx, row.uri, NO_STATE);
      return { deleted: true, recordDeleted };
    },
  });

  const recordAudit = app.mutation({
    input: {
      action: v.string(),
      collection: v.string(),
      idsJson: v.string(),
      cascadedJson: v.string(),
      detail: v.string(),
      undoes: v.string(),
    },
    handler: async (ctx, input): Promise<AuditRow> => {
      const actor = await ctx.auth.requireActor();
      return ctx.db.auditActions.insert({
        did: actor.did,
        at: now(),
        action: input.action,
        collection: input.collection,
        idsJson: input.idsJson,
        cascadedJson: input.cascadedJson,
        detail: input.detail,
        undoneBy: "",
        undoes: input.undoes,
      });
    },
  });

  const getAudit = app.query({
    input: { id: v.string() },
    handler: async (ctx, input): Promise<AuditRow | null> =>
      (await ctx.db.auditActions.get(asId<"auditActions">(input.id))) ?? null,
  });

  const markAuditUndone = app.mutation({
    input: { id: v.string(), undoneBy: v.string() },
    handler: async (ctx, input): Promise<boolean> => {
      const row = await ctx.db.auditActions.get(asId<"auditActions">(input.id));
      if (row === undefined) return false;
      await ctx.db.auditActions.update(row.id, { undoneBy: input.undoneBy });
      return true;
    },
  });

  const recentAudit = app.query({
    input: { limit: v.number() },
    handler: async (ctx, input): Promise<readonly AuditRow[]> =>
      ctx.db.auditActions
        .query({ orderBy: { by: "at", direction: "desc" }, limit: input.limit })
        .collect(),
  });

  const summaries = app.query({
    input: {},
    handler: async (ctx) => {
      const [states, sectionRows, corpseRows, likes] = await Promise.all([
        loadStates(ctx),
        ctx.db.sections.where({}).collect(),
        ctx.db.corpses.where({}).collect(),
        ctx.db.likes.where({}).count(),
      ]);
      // State rows of a record no longer in the index (pruned) do not count.
      const rows = [...sectionRows, ...corpseRows].map((row) => stateOf(states, row.uri));
      const hidden = rows.filter((state) => state.hidden).length;
      const legacy = rows.reduce((total, state) => total + state.legacyLikes, 0);
      return {
        sections: sectionRows.length,
        corpses: corpseRows.length,
        hidden,
        likes: legacy + likes,
      };
    },
  });

  /**
   * D8: "reset likes" only clears the frozen Firestore-era counts. Real likes
   * are records in other repos and are never deleted by an admin action.
   */
  const resetLegacyLikes = app.mutation({
    input: {},
    handler: async (ctx): Promise<{ updated: number }> => {
      let updated = 0;
      for (const row of (await loadStates(ctx)).values()) {
        if (row.legacyLikes === 0) continue;
        await saveState(ctx, row.uri, { legacyLikes: 0 });
        updated += 1;
      }
      return { updated };
    },
  });

  /**
   * A rebuild's way in (Phase 6): the section a repo record describes. A uri
   * an admin deleted stays out. Only the record-derived table is written: the
   * app-only state (`itemState`) is keyed by uri and applies to the new row.
   */
  const ingestSection = app.mutation({
    input: {
      did: v.string(),
      rkey: v.string(),
      cid: v.string(),
      type: v.string(),
      title: v.string(),
      artist: v.string(),
      drawingJson: v.string(),
      createdAt: v.string(),
    },
    handler: async (ctx, input): Promise<{ ingested: boolean }> => {
      const did = input.did as `did:${string}`;
      const uri = sectionUri(did, input.rkey);
      if ((await ctx.db.deletions.where({ uri }).first()) !== undefined) return { ingested: false };
      const fields = {
        cid: input.cid,
        type: checkType(input.type),
        title: input.title,
        artist: input.artist,
        drawingJson: JSON.stringify(parseDrawing(input.drawingJson, "blob")),
        createdAt: input.createdAt,
      };
      const existing = await ctx.db.sections.where({ uri }).first();
      if (existing !== undefined) {
        await ctx.db.sections.update(existing.id, fields);
      } else {
        await ctx.db.sections.insert({
          id: asId<"sections">(input.rkey),
          did,
          rkey: input.rkey,
          uri,
          ...fields,
        });
      }
      return { ingested: true };
    },
  });

  /** A rebuild's way in for a corpse record. */
  const ingestCorpse = app.mutation({
    input: {
      did: v.string(),
      rkey: v.string(),
      cid: v.string(),
      title: v.string(),
      createdAt: v.string(),
      topUri: v.string(),
      topCid: v.string(),
      midUri: v.string(),
      midCid: v.string(),
      botUri: v.string(),
      botCid: v.string(),
    },
    handler: async (ctx, input): Promise<{ ingested: boolean }> => {
      const did = input.did as `did:${string}`;
      const uri = `at://${did}/${CORPSE_COLLECTION}/${input.rkey}`;
      if ((await ctx.db.deletions.where({ uri }).first()) !== undefined) return { ingested: false };
      const { did: _did, rkey: _rkey, ...fields } = input;
      const existing = await ctx.db.corpses.where({ uri }).first();
      if (existing !== undefined) {
        await ctx.db.corpses.update(existing.id, fields);
      } else {
        await ctx.db.corpses.insert({
          id: asId<"corpses">(input.rkey),
          did,
          rkey: input.rkey,
          uri,
          ...fields,
        });
      }
      return { ingested: true };
    },
  });

  const ingestLike = app.mutation({
    input: {
      did: v.string(),
      rkey: v.string(),
      cid: v.string(),
      subjectUri: v.string(),
      subjectCid: v.string(),
      createdAt: v.string(),
    },
    handler: async (ctx, input): Promise<{ ingested: boolean }> => {
      const did = input.did as `did:${string}`;
      const uri = `at://${did}/${LIKE_COLLECTION}/${input.rkey}`;
      const { did: _did, rkey: _rkey, ...fields } = input;
      const existing = await ctx.db.likes.where({ uri }).first();
      if (existing !== undefined) {
        await ctx.db.likes.update(existing.id, fields);
      } else {
        await ctx.db.likes.insert({
          id: asId<"likes">(input.rkey),
          did,
          rkey: input.rkey,
          uri,
          ...fields,
        });
      }
      return { ingested: true };
    },
  });

  /**
   * The Phase 8 import, one section: a put of the record under the Firestore
   * id (`publish` with a fixed rkey replaces, so a re-run is idempotent), the
   * index row upserted by uri (never `insert` on an existing id, L10), and the
   * legacy app-only state set in the same transaction. Only the app may
   * import: the records go to the club repo.
   */
  const importSection = app.mutation({
    input: {
      rkey: v.string(),
      type: v.string(),
      title: v.string(),
      artist: v.string(),
      drawingJson: v.string(),
      createdAt: v.string(),
      hidden: v.boolean(),
      hiddenBy: v.string(),
      legacyLikes: v.number(),
    },
    handler: async (ctx, input): Promise<{ uri: string; cid: string; created: boolean }> => {
      const actor = await ctx.auth.requireActor();
      if (actor.did !== options.appDid)
        throw new ValidationError({ message: "only the app account imports" });
      const type = checkType(input.type);
      const bytes = new TextEncoder().encode(input.drawingJson);
      if (bytes.byteLength > MAX_DRAWING_BYTES)
        throw new DrawingTooLargeError(Math.round(bytes.byteLength / 1000));
      const drawingJson = JSON.stringify(parseDrawing(input.drawingJson, "blob"));
      const fields = { type, title: input.title, artist: input.artist, createdAt: input.createdAt };

      const blob = await ctx.atproto.uploadBlob({ data: bytes, type: "application/json" });
      const record = sectionRecord(fields, blob);
      assertValidEccRecord(SECTION_COLLECTION, record);
      const published = await ctx.atproto.publish({
        kind: "repo",
        repo: actor.did,
        collection: SECTION_COLLECTION,
        rkey: input.rkey,
        record,
        lexicon: RECORD_LEXICONS[SECTION_COLLECTION],
      });
      const cid = requireCid(published);
      const uri = published.uri;

      const row = { cid, ...fields, drawingJson };
      const existing = await ctx.db.sections.where({ uri }).first();
      if (existing !== undefined) await ctx.db.sections.update(existing.id, row);
      else
        await ctx.db.sections.insert({
          id: asId<"sections">(input.rkey),
          did: actor.did,
          rkey: input.rkey,
          uri,
          ...row,
        });
      await saveState(ctx, uri, {
        hidden: input.hidden,
        hiddenBy: input.hiddenBy,
        legacyLikes: input.legacyLikes,
      });
      return { uri, cid, created: existing === undefined };
    },
  });

  /** The Phase 8 import, one corpse: its refs are the CIDs the sections were written with. */
  const importCorpse = app.mutation({
    input: {
      rkey: v.string(),
      title: v.string(),
      createdAt: v.string(),
      topUri: v.string(),
      topCid: v.string(),
      midUri: v.string(),
      midCid: v.string(),
      botUri: v.string(),
      botCid: v.string(),
      hidden: v.boolean(),
      hiddenBy: v.string(),
      legacyLikes: v.number(),
    },
    handler: async (ctx, input): Promise<{ uri: string; cid: string; created: boolean }> => {
      const actor = await ctx.auth.requireActor();
      if (actor.did !== options.appDid)
        throw new ValidationError({ message: "only the app account imports" });
      const record = corpseRecord({
        title: input.title,
        createdAt: input.createdAt,
        top: { uri: input.topUri, cid: input.topCid },
        mid: { uri: input.midUri, cid: input.midCid },
        bot: { uri: input.botUri, cid: input.botCid },
      });
      assertValidEccRecord(CORPSE_COLLECTION, record);
      const published = await ctx.atproto.publish({
        kind: "repo",
        repo: actor.did,
        collection: CORPSE_COLLECTION,
        rkey: input.rkey,
        record,
        lexicon: RECORD_LEXICONS[CORPSE_COLLECTION],
      });
      const cid = requireCid(published);
      const uri = published.uri;

      const row = {
        cid,
        title: input.title,
        createdAt: input.createdAt,
        topUri: input.topUri,
        topCid: input.topCid,
        midUri: input.midUri,
        midCid: input.midCid,
        botUri: input.botUri,
        botCid: input.botCid,
      };
      const existing = await ctx.db.corpses.where({ uri }).first();
      if (existing !== undefined) await ctx.db.corpses.update(existing.id, row);
      else
        await ctx.db.corpses.insert({
          id: asId<"corpses">(input.rkey),
          did: actor.did,
          rkey: input.rkey,
          uri,
          ...row,
        });
      await saveState(ctx, uri, {
        hidden: input.hidden,
        hiddenBy: input.hiddenBy,
        legacyLikes: input.legacyLikes,
      });
      return { uri, cid, created: existing === undefined };
    },
  });

  /** The import's way to bring a record's app-only state in line when the record itself is unchanged. */
  const importItemState = app.mutation({
    input: { uri: v.string(), hidden: v.boolean(), hiddenBy: v.string(), legacyLikes: v.number() },
    handler: async (ctx, input): Promise<boolean> => {
      const actor = await ctx.auth.requireActor();
      if (actor.did !== options.appDid)
        throw new ValidationError({ message: "only the app account imports" });
      await saveState(ctx, input.uri, {
        hidden: input.hidden,
        hiddenBy: input.hiddenBy,
        legacyLikes: input.legacyLikes,
      });
      return true;
    },
  });

  /** One imported audit entry under a fixed id (an upsert), with its original time. */
  const importAudit = app.mutation({
    input: {
      id: v.string(),
      did: v.string(),
      at: v.string(),
      action: v.string(),
      collection: v.string(),
      idsJson: v.string(),
      cascadedJson: v.string(),
      detail: v.string(),
      undoneBy: v.string(),
      undoes: v.string(),
    },
    handler: async (ctx, input): Promise<boolean> => {
      const actor = await ctx.auth.requireActor();
      if (actor.did !== options.appDid)
        throw new ValidationError({ message: "only the app account imports" });
      const { id, ...fields } = { ...input, did: input.did as `did:${string}` };
      const key = asId<"auditActions">(id);
      const existing = await ctx.db.auditActions.get(key);
      if (existing === undefined) await ctx.db.auditActions.insert({ id: key, ...fields });
      else await ctx.db.auditActions.update(key, fields);
      return existing === undefined;
    },
  });

  /**
   * What the import compares an archive against: the record rows' CIDs, every
   * app-only state, the audit rows and the like count. Small: no drawings.
   */
  const importSnapshot = app.query({
    input: {},
    handler: async (ctx) => ({
      sections: (await ctx.db.sections.where({}).collect()).map((row) => ({
        uri: row.uri,
        cid: row.cid,
      })),
      corpses: (await ctx.db.corpses.where({}).collect()).map((row) => ({
        uri: row.uri,
        cid: row.cid,
      })),
      states: [...(await loadStates(ctx)).values()].map((row) => ({
        uri: row.uri,
        hidden: row.hidden,
        hiddenBy: row.hiddenBy,
        legacyLikes: row.legacyLikes,
      })),
      audit: [...(await ctx.db.auditActions.where({}).collect())],
      likes: await ctx.db.likes.where({}).count(),
    }),
  });

  /**
   * After a complete walk of a repo: drop the index rows of that DID whose
   * record the walk did not see (deleted or never published). Only the record
   * tables; app data is never pruned.
   */
  const pruneUnseen = app.mutation({
    input: { did: v.string(), collection: v.string(), seenJson: v.string() },
    handler: async (ctx, input): Promise<{ removed: string[] }> => {
      const did = input.did as `did:${string}`;
      const seen = new Set(JSON.parse(input.seenJson) as string[]);
      const table =
        input.collection === SECTION_COLLECTION
          ? ctx.db.sections
          : input.collection === CORPSE_COLLECTION
            ? ctx.db.corpses
            : ctx.db.likes;
      const removed: string[] = [];
      for (const row of await (table as typeof ctx.db.sections).where({ did }).collect()) {
        if (seen.has(row.uri)) continue;
        await (table as typeof ctx.db.sections).delete(row.id);
        removed.push(row.uri);
      }
      return { removed };
    },
  });

  const knownArtists = app.query({
    input: {},
    handler: async (ctx): Promise<string[]> =>
      (await ctx.db.artists.where({}).collect()).map((row) => row.did),
  });

  const deletedUris = app.query({
    input: {},
    handler: async (ctx): Promise<string[]> =>
      (await ctx.db.deletions.where({}).collect()).map((row) => row.uri),
  });

  const integrity = app.query({
    input: {},
    handler: async (ctx) => {
      const rows = await ctx.db.corpses.query({ where: {} }).collect();
      const broken: { corpse: CorpseIndex; panels: CorpseWithPanels["panels"] }[] = [];
      for (const row of rows) {
        const withPanels = await panelRows(ctx, row, true);
        if (SECTION_TYPES.some((type) => withPanels.panels[type].state !== "present")) {
          broken.push({
            corpse: toCorpse(row, await loadState(ctx, row.uri)),
            panels: withPanels.panels,
          });
        }
      }
      return broken;
    },
  });

  return {
    saveSection,
    assembleCorpse,
    getSection,
    getCorpse,
    listSections,
    listCorpses,
    corpsesForSection,
    randomSibling,
    randomCorpse,
    like,
    unlike,
    likeState,
    setHidden,
    removeItem,
    recordAudit,
    getAudit,
    markAuditUndone,
    recentAudit,
    summaries,
    resetLegacyLikes,
    ingestSection,
    ingestCorpse,
    ingestLike,
    importSection,
    importCorpse,
    importItemState,
    importAudit,
    importSnapshot,
    pruneUnseen,
    knownArtists,
    deletedUris,
    integrity,
  };
}

async function rememberArtist(
  ctx: CtxTables,
  did: string,
  appDid: string,
  at: string,
): Promise<void> {
  if (did === appDid) return;
  const known = did as `did:${string}`;
  if ((await ctx.db.artists.where({ did: known }).first()) === undefined)
    await ctx.db.artists.insert({ did: known, seenAt: at });
}

async function likeStateFor(ctx: CtxTables, subjectUri: string, liker: string): Promise<LikeState> {
  const rows = await ctx.db.likes.where({ subjectUri }).collect();
  return {
    likes: (await loadState(ctx, subjectUri)).legacyLikes + rows.length,
    liked: liker !== "" && rows.some((row) => row.did === liker),
  };
}

export type EccFunctions = ReturnType<typeof createFunctions>;
