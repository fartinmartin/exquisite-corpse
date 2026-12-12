export * as Source from "./source.js";

import { getApps } from "firebase-admin/app";
import { DocumentReference, FieldPath, Timestamp } from "firebase-admin/firestore";
import { Client } from "@ecc/firestore";
import { FIELDS, type CollectionName, type Doc, type Source } from "./collect.js";

/**
 * The read-only Firestore source. This file may call only `collection`,
 * `orderBy`, `select`, `startAfter`, `limit` and `get`; the test in
 * `tests/export/read-only.test.ts` fails if a write API name appears here.
 */

/** Firestore values as plain JSON (what the archive stores). */
export function plain(value: unknown): unknown {
  if (value instanceof Timestamp) return { $timestamp: value.toDate().toISOString() };
  if (value instanceof DocumentReference) return { $ref: value.path };
  if (value instanceof Uint8Array) return { $bytes: Buffer.from(value).toString("base64") };
  if (Array.isArray(value)) return value.map(plain);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
  return value;
}

export function firestore(): Source {
  const db = Client.db();
  return {
    projectId: getApps()[0]?.options.projectId ?? process.env.FIREBASE_PROJECT_ID ?? "",
    databaseId: process.env.FIRESTORE_DATABASE_ID ?? "(default)",
    async page(name: CollectionName, { after, limit }): Promise<readonly Doc[]> {
      let query = db.collection(name).orderBy(FieldPath.documentId());
      const fields = FIELDS[name];
      if (fields !== undefined) query = query.select(...fields);
      if (after !== undefined) query = query.startAfter(after);
      const snap = await query.limit(limit).get();
      return snap.docs.map((doc) => ({ id: doc.id, data: plain(doc.data()) as Doc["data"] }));
    },
  };
}
