export * as Pds from "./pds.js";

import {
  assertValidLexiconDoc,
  pdsRepo,
  walkRepos,
  type Atproto,
  type Did,
  type PdsOptions,
} from "@loom-sdk/app";
import type { Client } from "./client.js";
import { Collections } from "./collections.js";
import { Thrown } from "./thrown.js";
import { Records } from "./records.js";

/** The app's self-renewing app-password credential, from loom (L15). */
export { RepoRequestError, appPasswordSession } from "@loom-sdk/app";

/** The app's repo on a PDS, written with the server's credential. */
export function appRepo(
  options: Pick<PdsOptions, "service" | "fetch" | "telemetry"> & {
    readonly token: () => Promise<string>;
  },
): Atproto {
  return pdsRepo(options);
}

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
  for (const document of Object.values(Records.RECORD_LEXICONS)) {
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
  readonly client: Client.Instance;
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
 * finished: one unreachable or deactivated repo is reported in `failed` and
 * keeps its rows while the others rebuild.
 *
 * `walkRepos` lists the repos; ECC keeps its own decoding, blob fetching and
 * pruning because its app-only data lives in tables `repoIndex` does not own.
 */
export async function rebuildIndex(options: RebuildOptions): Promise<RebuildReport> {
  const request = options.fetch ?? fetch;
  const { client } = options;
  const dids = [
    ...new Set([options.appDid, ...(await client.Admin.artists()), ...(options.extraDids ?? [])]),
  ];
  const counts = { sections: 0, corpses: 0, likes: 0 };
  const skipped: RebuildReport["skipped"] = [];
  const removed: string[] = [];
  const failed = new Map<string, string>();

  // A DID whose PDS cannot be resolved fails on its own, like any other repo.
  const sources: { did: Did; repo: Pick<Atproto, "list"> }[] = [];
  for (const did of dids) {
    try {
      sources.push({
        did: did as Did,
        repo:
          did === options.appDid
            ? options.appRepo
            : pdsRepo({ service: await options.pdsFor(did), fetch: request }),
      });
    } catch (error) {
      failed.set(did, Thrown.message(error));
    }
  }

  for (const collection of Object.keys(INGEST)) {
    const seen = new Map<string, string[]>();
    const walk = await walkRepos({
      sources,
      collection,
      onRecord: async ({ did, uri, cid, value }) => {
        const uris = seen.get(did) ?? [];
        uris.push(uri);
        seen.set(did, uris);
        try {
          Records.assertValidEccRecord(collection, value);
          const ingested = await INGEST[collection]!.run(options, {
            request,
            did,
            rkey: Collections.rkeyOf(uri),
            cid: cid ?? "",
            record: value as Record<string, unknown>,
          });
          if (ingested) counts[INGEST[collection]!.counts] += 1;
          else skipped.push({ uri, reason: "deleted by an admin" });
        } catch (error) {
          skipped.push({ uri, reason: Thrown.message(error) });
        }
      },
    });
    for (const repo of walk.repos) {
      if (repo.ok) {
        removed.push(
          ...(await client.Admin.pruneUnseen(repo.did, collection, seen.get(repo.did) ?? [])),
        );
      } else if (!failed.has(repo.did)) {
        failed.set(repo.did, Thrown.message(repo.error));
      }
    }
  }
  return {
    sources: dids,
    ...counts,
    skipped,
    removed,
    failed: [...failed].map(([did, error]) => ({ did, error })),
  };
}

type IngestInput = {
  request: typeof fetch;
  did: string;
  rkey: string;
  cid: string;
  record: Record<string, unknown>;
};

async function ingestSection(options: RebuildOptions, input: IngestInput): Promise<boolean> {
  const { request, did, rkey, cid, record } = input;
  const type = String(record.type);
  if (!Collections.isSectionType(type)) throw new Error(`unknown section type ${type}`);
  const link = blobLink(record.drawing as BlobRef);
  if (link === undefined) throw new Error("the section's drawing is not a blob ref");
  const url = new URL("/xrpc/com.atproto.sync.getBlob", await options.pdsFor(did));
  url.searchParams.set("did", did);
  url.searchParams.set("cid", link);
  const response = await request(url);
  if (!response.ok) throw new Error(`the drawing blob could not be fetched: ${response.status}`);
  return options.client.Admin.ingestSection({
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

async function ingestCorpse(
  options: RebuildOptions,
  { did, rkey, cid, record }: IngestInput,
): Promise<boolean> {
  const ref = (key: string) => record[key] as { uri: string; cid: string };
  return options.client.Admin.ingestCorpse({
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

async function ingestLike(
  options: RebuildOptions,
  { did, rkey, cid, record }: IngestInput,
): Promise<boolean> {
  const subject = record.subject as { uri: string; cid: string };
  return options.client.Admin.ingestLike({
    did,
    rkey,
    cid,
    subjectUri: subject.uri,
    subjectCid: subject.cid,
    createdAt: String(record.createdAt),
  });
}

/** How each record collection is ingested, and which count it adds to. */
const INGEST: Record<
  string,
  {
    counts: "sections" | "corpses" | "likes";
    run: (options: RebuildOptions, input: IngestInput) => Promise<boolean>;
  }
> = {
  [Collections.SECTION_COLLECTION]: { counts: "sections", run: ingestSection },
  [Collections.CORPSE_COLLECTION]: { counts: "corpses", run: ingestCorpse },
  [Collections.LIKE_COLLECTION]: { counts: "likes", run: ingestLike },
};
