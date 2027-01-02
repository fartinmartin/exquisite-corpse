export * as Convert from "./convert.js";

import { Drawing, type StoredDrawing } from "@ecc/firestore";
import { DrawingDataSchema, LegacyBlob, MAX_DRAWING_BYTES } from "@ecc/lexicons";
import { type Client, Collections, Records } from "@ecc/core/server";
import * as v from "valibot";
import type { Archive } from "../archive.js";

/**
 * Archive items to what the import writes: pure and deterministic (the same
 * archive always gives the same records and CIDs), so a re-run can tell what
 * changed. Nothing here touches a network or a database.
 */

/** A date the archive does not have is this one, so re-runs agree. */
export const LEGACY_EPOCH = "2020-01-01T00:00:00.000Z";

/** The longest title or artist a record may carry (`maxLength` bytes and `maxGraphemes`). */
const MAX_TEXT = 200;

export type Kind = "section" | "corpse" | "audit";

/** An item that cannot be imported, and why. Never dropped silently: it is in the report. */
export interface Problem {
  readonly kind: Kind;
  readonly id: string;
  readonly reason: string;
}

/** An item that is imported, adjusted. */
export interface Note {
  readonly kind: Kind;
  readonly id: string;
  readonly message: string;
}

export interface SectionCandidate {
  readonly kind: "section";
  readonly id: string;
  readonly rkey: string;
  readonly uri: string;
  readonly type: Collections.SectionType;
  readonly title: string;
  readonly artist: string;
  readonly createdAt: string;
  /** Canonical JSON of the converted drawing: the blob's bytes. */
  readonly drawingJson: string;
  readonly bytes: number;
  /** The CID the record will have, computed locally. */
  readonly cid: string;
  readonly state: Client.ImportItemState;
  readonly notes: readonly string[];
}

export interface CorpseCandidate {
  readonly kind: "corpse";
  readonly id: string;
  readonly rkey: string;
  readonly uri: string;
  readonly title: string;
  readonly createdAt: string;
  /** The Firestore section ids, per slot. */
  readonly sections: Readonly<Record<Collections.SectionType, string>>;
  readonly state: Client.ImportItemState;
  readonly notes: readonly string[];
}

export interface AuditCandidate {
  readonly kind: "audit";
  readonly id: string;
  readonly input: Client.ImportAuditInput;
  readonly notes: readonly string[];
}

export const sectionUri = (appDid: string, id: string) =>
  Collections.uri(appDid, Collections.SECTION_COLLECTION, id);
export const corpseUri = (appDid: string, id: string) =>
  Collections.uri(appDid, Collections.CORPSE_COLLECTION, id);

/** What a record key may be (atproto `key: any`); Firestore ids are 20 letters and digits. */
export function validRkey(id: string): boolean {
  return /^[A-Za-z0-9._:~-]{1,512}$/.test(id) && id !== "." && id !== "..";
}

/** Cuts `text` to what a lexicon string allows: 200 graphemes and 200 UTF-8 bytes. */
export function fit(text: string): { text: string; cut: boolean } {
  const encoder = new TextEncoder();
  const graphemes = [...new Intl.Segmenter().segment(text)].map((part) => part.segment);
  let kept = graphemes.slice(0, MAX_TEXT);
  while (kept.length > 0 && encoder.encode(kept.join("")).byteLength > MAX_TEXT) kept.pop();
  return { text: kept.join(""), cut: kept.length < graphemes.length };
}

function clean(
  value: string,
  { fallback, label, notes }: { fallback: string; label: string; notes: string[] },
): string {
  const trimmed = value.trim();
  const { text, cut } = fit(trimmed === "" ? fallback : trimmed);
  if (cut) notes.push(`${label} cut to ${MAX_TEXT} characters`);
  return text;
}

function dateOf(date: string | null, notes: string[]): string {
  if (date !== null) return date;
  notes.push(`no date: used ${LEGACY_EPOCH}`);
  return LEGACY_EPOCH;
}

/**
 * The app-only state an item carries over. `hiddenBy` in Firestore is `manual`
 * (an admin hid it by hand) or `section:<id>` (hiding a section hid it); the
 * index stores an admin DID or `section:<uri>`, so `manual` becomes the club
 * account (the legacy admin had no DID) and the id becomes a uri.
 */
export function stateOf(
  item: { hidden: boolean; hiddenBy: string; likes: number },
  appDid: string,
): Client.ImportItemState {
  const likes = Math.max(0, Math.trunc(item.likes));
  if (!item.hidden) return { hidden: false, hiddenBy: "", legacyLikes: likes };
  const by = item.hiddenBy.startsWith("section:")
    ? `section:${sectionUri(appDid, item.hiddenBy.slice("section:".length))}`
    : item.hiddenBy === "manual"
      ? appDid
      : item.hiddenBy;
  return { hidden: true, hiddenBy: by, legacyLikes: likes };
}

/** A legacy or canvas-paint drawing as canonical JSON, or why it cannot be. */
export function drawingJson(
  raw: unknown,
): { json: string; compact?: boolean } | { problem: string } {
  if (raw === null || raw === undefined) return { problem: "the section has no drawing" };
  if (typeof raw !== "object" || Array.isArray(raw))
    return { problem: "the drawing is neither a legacy command map nor canvas-paint data" };
  try {
    const data = Drawing.toDrawingData(raw as StoredDrawing);
    // a corrupt legacy command converts to nonsense without throwing: check the result
    const checked = v.safeParse(DrawingDataSchema, data);
    if (!checked.success) {
      const issue = checked.issues[0]!;
      const where = (issue.path ?? []).map((part) => String(part.key)).join(".");
      return { problem: `the drawing is not valid canvas-paint data (${where}: ${issue.message})` };
    }
    const json = JSON.stringify(data);
    if (!Drawing.isDrawingData(raw) && Buffer.byteLength(json) > MAX_DRAWING_BYTES)
      return { json: LegacyBlob.encode(data), compact: true };
    return { json };
  } catch (cause) {
    return { problem: `the drawing cannot be converted: ${(cause as Error).message}` };
  }
}

export async function section(
  item: Archive.Section,
  options: { readonly appDid: string },
): Promise<SectionCandidate | Problem> {
  const problem = (reason: string): Problem => ({ kind: "section", id: item.id, reason });
  if (!validRkey(item.id)) return problem(`"${item.id}" cannot be a record key`);
  if (!Collections.isSectionType(item.type)) return problem(`unknown section type "${item.type}"`);

  const drawing = drawingJson(item.drawing);
  if ("problem" in drawing) return problem(drawing.problem);
  const bytes = new TextEncoder().encode(drawing.json);
  if (bytes.byteLength > MAX_DRAWING_BYTES)
    return problem(
      `the converted drawing is ${Math.round(bytes.byteLength / 1000)} kB, over the ${Math.round(MAX_DRAWING_BYTES / 1000)} kB limit`,
    );

  const notes: string[] = [];
  const fields = {
    type: item.type,
    title: clean(item.title, { fallback: "untitled", label: "title", notes }),
    artist: clean(item.artist, { fallback: "", label: "artist", notes }),
    createdAt: dateOf(item.date, notes),
  };
  if (drawing.compact) notes.push("lossless compact legacy drawing");
  else if (JSON.parse(drawing.json).paths.length === 0) notes.push("blank drawing (no strokes)");

  return {
    kind: "section",
    id: item.id,
    rkey: item.id,
    uri: sectionUri(options.appDid, item.id),
    ...fields,
    drawingJson: drawing.json,
    bytes: bytes.byteLength,
    cid: await Records.expectedSectionCid(fields, bytes),
    state: stateOf(item, options.appDid),
    notes,
  };
}

export function corpse(
  item: Archive.Corpse,
  options: { readonly appDid: string },
): CorpseCandidate | Problem {
  if (!validRkey(item.id))
    return { kind: "corpse", id: item.id, reason: `"${item.id}" cannot be a record key` };
  const notes: string[] = [];
  return {
    kind: "corpse",
    id: item.id,
    rkey: item.id,
    uri: corpseUri(options.appDid, item.id),
    title: clean(item.title, { fallback: "untitled", label: "title", notes }),
    createdAt: dateOf(item.date, notes),
    sections: item.sections,
    state: stateOf(item, options.appDid),
    notes,
  };
}

/** The deterministic id an imported audit entry gets, so a re-run replaces rather than repeats it. */
export const auditId = (id: string) => `legacy-${id}`;

export function audit(
  entry: Archive.AdminAction,
  options: {
    readonly appDid: string;
    readonly sectionIds: ReadonlySet<string>;
    readonly corpseIds: ReadonlySet<string>;
  },
): AuditCandidate | Problem {
  if (entry.action === "")
    return { kind: "audit", id: entry.id, reason: "the entry has no action" };
  const notes: string[] = [];
  const { appDid } = options;
  /** An id names a section or a corpse; where the archive cannot tell, the entry's own collection does. */
  const uriOf = (id: string, hint: "sections" | "corpses"): string => {
    const section = options.sectionIds.has(id);
    const corpse = options.corpseIds.has(id);
    const collection = section && !corpse ? "sections" : corpse && !section ? "corpses" : hint;
    return collection === "sections" ? sectionUri(appDid, id) : corpseUri(appDid, id);
  };
  const hint = entry.collection === "corpses" ? "corpses" : "sections";
  const other = hint === "sections" ? "corpses" : "sections";
  const link = (id: string) => (id === "" ? "" : auditId(id));
  return {
    kind: "audit",
    id: entry.id,
    notes,
    input: {
      id: auditId(entry.id),
      // the legacy admin signed in with a password and had no DID: the club account stands in
      did: appDid,
      at: dateOf(entry.at, notes),
      action: entry.action,
      collection: entry.collection,
      idsJson: JSON.stringify(entry.ids.map((id) => uriOf(id, hint))),
      cascadedJson: JSON.stringify(entry.cascaded.map((id) => uriOf(id, other))),
      detail: entry.detail,
      undoneBy: link(entry.undoneBy),
      undoes: link(entry.undoes),
    },
  };
}
