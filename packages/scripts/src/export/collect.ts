export * as Collect from "./collect.js";

import type { Archive } from "../archive.js";

/**
 * Turns Firestore documents into the archive. It only ever sees a `Source`,
 * which can list pages and nothing else: the export cannot write, by type.
 */

/** A document as plain JSON: timestamps are `{ $timestamp: iso }`, references `{ $ref: path }`. */
export interface Doc {
  readonly id: string;
  readonly data: Readonly<Record<string, unknown>>;
}

export type CollectionName = "sections" | "corpses" | "adminActions";

/** The one capability the export has: read a page of a collection, ordered by id. */
export interface Source {
  readonly projectId: string;
  readonly databaseId: string;
  page(
    collection: CollectionName,
    options: { readonly after?: string; readonly limit: number },
  ): Promise<readonly Doc[]>;
}

const PAGE_SIZE: Record<CollectionName, number> = { sections: 25, corpses: 200, adminActions: 200 };

export interface Options {
  readonly source: Source;
  readonly now?: () => Date;
  /** Progress lines; safe to tail. */
  readonly log?: (line: string) => void;
}

export async function collect(options: Options): Promise<Archive.Data> {
  const { source } = options;
  const log = options.log ?? (() => {});
  const pull = async <T>(name: CollectionName, map: (doc: Doc) => T): Promise<T[]> => {
    const items: T[] = [];
    let after: string | undefined;
    for (;;) {
      const docs = await source.page(name, {
        limit: PAGE_SIZE[name],
        ...(after === undefined ? {} : { after }),
      });
      for (const doc of docs) items.push(map(doc));
      log(`${name}: ${items.length}`);
      if (docs.length < PAGE_SIZE[name]) return items;
      after = docs.at(-1)!.id;
    }
  };

  const sections = await pull("sections", section);
  const corpses = await pull("corpses", corpse);
  const adminActions = await pull("adminActions", action);

  return {
    manifest: {
      kind: "ecc-firestore-export",
      schemaVersion: 1,
      exportedAt: (options.now?.() ?? new Date()).toISOString(),
      projectId: source.projectId,
      databaseId: source.databaseId,
      counts: {
        sections: sections.length,
        corpses: corpses.length,
        adminActions: adminActions.length,
      },
    },
    sections,
    corpses,
    adminActions,
  };
}

/** The Firestore fields each collection's export reads (a field mask: no thumbs, no `likedBy`). */
export const FIELDS: Record<CollectionName, readonly string[] | undefined> = {
  sections: ["type", "title", "artist", "date", "likes", "hidden", "hiddenBy", "drawing"],
  corpses: ["title", "date", "likes", "sections", "hidden", "hiddenBy"],
  adminActions: undefined,
};

/** An ISO string from a timestamp, a date string or epoch milliseconds; null when there is none. */
export function iso(value: unknown): string | null {
  const stamp =
    typeof value === "object" && value !== null && "$timestamp" in value
      ? (value as { $timestamp: unknown }).$timestamp
      : value;
  const millis =
    typeof stamp === "number" ? stamp : typeof stamp === "string" ? Date.parse(stamp) : Number.NaN;
  return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
}

/** The id of a document reference (`{ $ref: "sections/abc" }`) or a plain id. */
export function refId(value: unknown): string {
  if (typeof value === "string") return value;
  const path =
    typeof value === "object" && value !== null ? (value as { $ref?: unknown }).$ref : undefined;
  return typeof path === "string" ? (path.split("/").at(-1) ?? "") : "";
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;
const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(refId).filter(Boolean) : [];

export function section(doc: Doc): Archive.Section {
  const { data } = doc;
  return {
    id: doc.id,
    type: text(data.type),
    title: text(data.title),
    artist: text(data.artist),
    date: iso(data.date),
    likes: count(data.likes),
    hidden: data.hidden === true,
    hiddenBy: text(data.hiddenBy),
    drawing: data.drawing ?? null,
  };
}

export function corpse(doc: Doc): Archive.Corpse {
  const { data } = doc;
  const sections = (data.sections ?? {}) as Record<string, unknown>;
  return {
    id: doc.id,
    title: text(data.title),
    date: iso(data.date),
    likes: count(data.likes),
    hidden: data.hidden === true,
    hiddenBy: text(data.hiddenBy),
    sections: { top: refId(sections.top), mid: refId(sections.mid), bot: refId(sections.bot) },
  };
}

export function action(doc: Doc): Archive.AdminAction {
  const { data } = doc;
  return {
    id: doc.id,
    at: iso(data.at),
    action: text(data.action),
    collection: text(data.collection),
    ids: ids(data.ids),
    cascaded: ids(data.cascaded),
    detail: text(data.detail),
    undoneBy: text(data.undoneBy),
    undoes: text(data.undoes),
  };
}
