export * as Archive from "./archive.js";

import { open, readFile } from "node:fs/promises";
import * as v from "valibot";
import * as errore from "errore";

/**
 * The Firestore export archive: one JSON document, written by
 * `export-firestore` and read by `migrate-to-loom` and `verify-import`. It is
 * the only thing the import needs, so the import never touches Firestore.
 *
 * Thumbnails and `likedBy` (opaque guest cookie ids) are left out on purpose:
 * the new site renders thumbs from the drawing, and likes are carried as a
 * count. Drawings are kept exactly as stored (legacy command maps included);
 * conversion happens at import time with `Drawing.toDrawingData`.
 */

export const SCHEMA_VERSION = 1;

/** A Firestore timestamp as an ISO string, or null when the document had none. */
const Iso = v.nullable(v.string());

export const SectionSchema = v.object({
  id: v.string(),
  type: v.string(),
  title: v.string(),
  /** The old free-text name; empty when the document had none. */
  artist: v.string(),
  date: Iso,
  /** The legacy like count (`likes`). */
  likes: v.number(),
  hidden: v.boolean(),
  hiddenBy: v.string(),
  /** As stored: a legacy `{ [path]: command[] }` map or canvas-paint data. */
  drawing: v.unknown(),
});

export const CorpseSchema = v.object({
  id: v.string(),
  title: v.string(),
  date: Iso,
  likes: v.number(),
  hidden: v.boolean(),
  /** `manual`, `section:<firestore id>` or empty. */
  hiddenBy: v.string(),
  /** Section ids; empty when the document had none. */
  sections: v.object({ top: v.string(), mid: v.string(), bot: v.string() }),
});

export const AdminActionSchema = v.object({
  id: v.string(),
  at: Iso,
  action: v.string(),
  collection: v.string(),
  ids: v.array(v.string()),
  cascaded: v.array(v.string()),
  detail: v.string(),
  undoneBy: v.string(),
  undoes: v.string(),
});

export const ManifestSchema = v.object({
  kind: v.literal("ecc-firestore-export"),
  schemaVersion: v.literal(SCHEMA_VERSION),
  exportedAt: v.string(),
  projectId: v.string(),
  databaseId: v.string(),
  counts: v.object({ sections: v.number(), corpses: v.number(), adminActions: v.number() }),
});

export const DataSchema = v.object({
  manifest: ManifestSchema,
  sections: v.array(SectionSchema),
  corpses: v.array(CorpseSchema),
  adminActions: v.array(AdminActionSchema),
});

export type Section = v.InferOutput<typeof SectionSchema>;
export type Corpse = v.InferOutput<typeof CorpseSchema>;
export type AdminAction = v.InferOutput<typeof AdminActionSchema>;
export type Manifest = v.InferOutput<typeof ManifestSchema>;
export type Data = v.InferOutput<typeof DataSchema>;

export class ArchiveError extends errore.createTaggedError({
  name: "ArchiveError",
  message: "$reason",
}) {}

/**
 * Reads and checks an archive: the shape, the schema version and that every
 * collection holds as many documents as the manifest says (a half-written
 * file fails here, not halfway through an import).
 */
export async function read(path: string): Promise<Data> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (cause) {
    throw new ArchiveError({
      reason: `cannot read the archive ${path}: ${(cause as Error).message}`,
      cause,
    });
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (cause) {
    throw new ArchiveError({ reason: `${path} is not valid JSON (a truncated export?)`, cause });
  }
  const parsed = v.safeParse(DataSchema, json);
  if (!parsed.success) {
    const issue = parsed.issues[0]!;
    const where = (issue.path ?? []).map((part) => String(part.key)).join(".");
    throw new ArchiveError({
      reason: `${path} is not an ecc-firestore-export v${SCHEMA_VERSION}: ${where} ${issue.message}`,
    });
  }
  const { manifest, ...collections } = parsed.output;
  for (const [name, items] of Object.entries(collections)) {
    const expected = manifest.counts[name as keyof Manifest["counts"]];
    if (items.length !== expected)
      throw new ArchiveError({
        reason: `${path}: the manifest says ${expected} ${name} but the file holds ${items.length}`,
      });
  }
  return parsed.output;
}

/**
 * Writes the archive item by item, so a large export never builds one huge
 * string. Refuses to overwrite (`wx`), and the file is private to the owner.
 */
export async function write(path: string, archive: Data): Promise<number> {
  const file = await open(path, "wx", 0o600);
  let bytes = 0;
  const put = async (text: string) => {
    bytes += Buffer.byteLength(text);
    await file.write(text);
  };
  try {
    await put(`{\n"manifest": ${JSON.stringify(archive.manifest)}`);
    for (const [name, items] of [
      ["sections", archive.sections],
      ["corpses", archive.corpses],
      ["adminActions", archive.adminActions],
    ] as const) {
      await put(`,\n${JSON.stringify(name)}: [`);
      for (const [index, item] of items.entries())
        await put(`${index === 0 ? "\n" : ",\n"}${JSON.stringify(item)}`);
      await put("\n]");
    }
    await put("\n}\n");
  } finally {
    await file.close();
  }
  return bytes;
}
