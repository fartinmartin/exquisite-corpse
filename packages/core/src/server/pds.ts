import { assertValidLexiconDoc, pdsRepo, type Atproto, type Did } from "@loom-sdk/app";
import corpseLexicon from "@ecc/lexicons/generated/club.exquisitecorpse.corpse.json" with { type: "json" };
import likeLexicon from "@ecc/lexicons/generated/club.exquisitecorpse.like.json" with { type: "json" };
import sectionLexicon from "@ecc/lexicons/generated/club.exquisitecorpse.section.json" with { type: "json" };
/** The app's self-renewing app-password credential, from loom (L15). */
export { RepoRequestError, appPasswordSession } from "@loom-sdk/app";
import type { LoomClient } from "./client.js";
import {
  CORPSE_COLLECTION,
  LIKE_COLLECTION,
  SECTION_COLLECTION,
  isSectionType,
} from "./constants.js";
import { assertValidEccRecord } from "./records.js";

/** The app's repo on a PDS, written with the server's credential. */
export function appPdsRepo(options: {
  service: string;
  token: () => Promise<string>;
  fetch?: typeof fetch;
}): Atproto {
  return pdsRepo({
    service: options.service,
    token: options.token,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
}

export const LEXICON_DOCUMENTS = [sectionLexicon, corpseLexicon, likeLexicon] as const;

/**
 * Publishes the three lexicons as `com.atproto.lexicon.schema` records in the
 * app repo (the rkey is the lexicon id). The `_lexicon` DNS record that makes
 * them resolvable on the real network is the owner's. Idempotent: a put.
 */
export async function publishLexicons(
  repo: Atproto,
  appDid: string,
): Promise<{ uri: string; cid?: string }[]> {
  const published: { uri: string; cid?: string }[] = [];
  for (const document of LEXICON_DOCUMENTS) {
    const doc = assertValidLexiconDoc(document);
    published.push(
      await repo.publish({
        kind: "repo",
        actor: { did: appDid as Did },
        repo: appDid as Did,
        collection: "com.atproto.lexicon.schema",
        rkey: doc.id,
        record: doc,
      }),
    );
  }
  return published;
}

export interface RebuildOptions {
  readonly client: LoomClient;
  readonly appDid: string;
  /** The app's repo (a read is public; the app credential works too). */
  readonly appRepo: Pick<Atproto, "list">;
  /** The PDS a DID's repo lives on (from its DID document); used for artist repos and blobs. */
  readonly pdsFor: (did: string) => string | Promise<string>;
  /** DIDs besides the app and the index's own roll (`Admin.artists`). */
  readonly extraDids?: readonly string[];
  readonly fetch?: typeof fetch;
}

export interface RebuildReport {
  readonly sources: string[];
  readonly sections: number;
  readonly corpses: number;
  readonly likes: number;
  /** Records a deleted-by-admin row or an undecodable record kept out. */
  readonly skipped: { uri: string; reason: string }[];
  /** Rows dropped because their record is no longer in the repo. */
  readonly removed: string[];
  /** Repos whose walk did not finish; nothing is pruned for them. */
  readonly failed: { did: string; error: string }[];
}

/** A blob ref as a repo's `list` returns it (a CID object) or as JSON (`{ $link }`). */
interface BlobRef {
  readonly ref?: { readonly $link?: string } | { toString(): string };
  readonly mimeType?: string;
}

function blobLink(blob: BlobRef): string | undefined {
  const ref = blob.ref;
  if (ref === undefined || ref === null) return undefined;
  if ("$link" in ref && typeof ref.$link === "string") return ref.$link;
  // SDK CIDs supply their own stringifier; a plain object isn't a blob link.
  const stringify = ref.toString;
  if (typeof stringify !== "function" || stringify === Object.prototype.toString) return undefined;
  const text = stringify.call(ref);
  return text.startsWith("[object") ? undefined : text;
}

/**
 * Rebuilds the record-derived index from the repos (D3, D13): every
 * `listRecords` page of the app repo and of every known artist repo is
 * validated and ingested into the record-derived tables (`sections`, `corpses`,
 * `likes`) only. The app-only tables (`itemState`: hidden and legacy likes;
 * `deletions`, `artists`, `auditActions`) are never written or truncated, so
 * they survive a wipe of the record tables and apply to the rebuilt rows by
 * uri. Rows whose record is gone are removed, but only for a repo whose walk
 * finished.
 *
 * Hand-rolled over `repoIndex` because that read model projects into rows it
 * owns (`_loomIndex`); ECC's app-only data lives in tables of its own.
 */
export async function rebuildIndex(options: RebuildOptions): Promise<RebuildReport> {
  const request = options.fetch ?? fetch;
  const { client } = options;
  const dids = [
    ...new Set([options.appDid, ...(await client.Admin.artists()), ...(options.extraDids ?? [])]),
  ];
  const report = { sections: 0, corpses: 0, likes: 0 };
  const skipped: RebuildReport["skipped"] = [];
  const removed: string[] = [];
  const failed: RebuildReport["failed"] = [];

  for (const did of dids) {
    const repo: Pick<Atproto, "list"> =
      did === options.appDid
        ? options.appRepo
        : pdsRepo({ service: await options.pdsFor(did), fetch: request });
    const seen: Record<string, string[]> = {
      [SECTION_COLLECTION]: [],
      [CORPSE_COLLECTION]: [],
      [LIKE_COLLECTION]: [],
    };
    try {
      for (const collection of Object.keys(seen)) {
        let cursor: string | undefined;
        do {
          const page = await repo.list({
            repo: did as Did,
            collection,
            limit: 100,
            ...(cursor === undefined ? {} : { cursor }),
          });
          for (const entry of page.records) {
            const rkey = entry.uri.split("/").pop() ?? "";
            const cid = entry.cid ?? "";
            seen[collection]!.push(entry.uri);
            try {
              assertValidEccRecord(collection, entry.value);
              if (
                await ingest(
                  options,
                  request,
                  did,
                  rkey,
                  cid,
                  collection,
                  entry.value as Record<string, unknown>,
                )
              ) {
                report[
                  collection === SECTION_COLLECTION
                    ? "sections"
                    : collection === CORPSE_COLLECTION
                      ? "corpses"
                      : "likes"
                ] += 1;
              } else {
                skipped.push({ uri: entry.uri, reason: "deleted by an admin" });
              }
            } catch (error) {
              skipped.push({
                uri: entry.uri,
                reason: error instanceof Error ? error.message : String(error),
              });
            }
          }
          cursor = page.cursor;
        } while (cursor !== undefined);
      }
    } catch (error) {
      failed.push({ did, error: error instanceof Error ? error.message : String(error) });
      continue;
    }
    for (const [collection, uris] of Object.entries(seen)) {
      removed.push(...(await client.Admin.pruneUnseen(did, collection, uris)));
    }
  }
  return { sources: dids, ...report, skipped, removed, failed };
}

async function ingest(
  options: RebuildOptions,
  request: typeof fetch,
  did: string,
  rkey: string,
  cid: string,
  collection: string,
  record: Record<string, unknown>,
): Promise<boolean> {
  const { Admin } = options.client;
  if (collection === SECTION_COLLECTION) {
    const type = String(record.type);
    if (!isSectionType(type)) throw new Error(`unknown section type ${type}`);
    const blob = record.drawing as BlobRef;
    const link = blobLink(blob);
    if (link === undefined) throw new Error("the section's drawing is not a blob ref");
    const url = new URL("/xrpc/com.atproto.sync.getBlob", await options.pdsFor(did));
    url.searchParams.set("did", did);
    url.searchParams.set("cid", link);
    const response = await request(url);
    if (!response.ok) throw new Error(`the drawing blob could not be fetched: ${response.status}`);
    return Admin.ingestSection({
      did,
      rkey,
      cid,
      type,
      title: String(record.title),
      artist: typeof record.artist === "string" ? record.artist : "",
      drawingJson: await response.text(),
      createdAt: String(record.createdAt),
    });
  }
  if (collection === CORPSE_COLLECTION) {
    const ref = (key: string) => record[key] as { uri: string; cid: string };
    return Admin.ingestCorpse({
      did,
      rkey,
      cid,
      title: String(record.title),
      createdAt: String(record.createdAt),
      topUri: ref("top").uri,
      topCid: ref("top").cid,
      midUri: ref("mid").uri,
      midCid: ref("mid").cid,
      botUri: ref("bot").uri,
      botCid: ref("bot").cid,
    });
  }
  const subject = record.subject as { uri: string; cid: string };
  await Admin.ingestLike({
    did,
    rkey,
    cid,
    subjectUri: subject.uri,
    subjectCid: subject.cid,
    createdAt: String(record.createdAt),
  });
  return true;
}
