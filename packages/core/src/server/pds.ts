export * as Pds from "./pds.js";

import {
  appPasswordRepo,
  pdsRepo,
  type Atproto,
  type AtprotoNetwork,
  type Did,
} from "@loom-sdk/app";
import { nodeNetwork } from "@loom-sdk/app/node";
import { assertValidLexiconDoc } from "@loom-sdk/app/lexicons";
import { blobCid, walkRepos, type PdsOptions } from "@loom-sdk/app/repo";
import { MAX_DRAWING_BYTES } from "@ecc/lexicons";
import type { Client } from "./client.js";
import { Collections } from "./collections.js";
import { Thrown } from "./thrown.js";
import { Records } from "./records.js";

export { RepoRequestError } from "@loom-sdk/app";
export { appPasswordSession } from "@loom-sdk/app/repo";

/** The app's repo on a PDS, signed in with the server's self-renewing app password (L15). */
export function appRepo(options: Parameters<typeof appPasswordRepo>[0]) {
  return appPasswordRepo(options);
}

/** The app's repo for a run without a credential: reads work, every write throws. */
export function readOnlyRepo(options: {
  readonly service: string;
  readonly network: AtprotoNetwork;
}): Atproto {
  return pdsRepo({
    ...options,
    token: async (): Promise<string> => {
      throw new Error("this run is read-only: it has no write credential");
    },
  });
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
  readonly appRepo: Pick<Atproto, "list" | "getBlob">;
  /** The PDS an artist's repo lives on, from their DID document, or why it is unknown. */
  readonly pdsFor: (did: Did) => string | Error | Promise<string | Error>;
  /** DIDs besides the app and the index's own roll (`Admin.artists`). */
  readonly extraDids?: readonly string[];
  /** How the artist repos are read. Absent: the public network over an SSRF-safe fetch. */
  readonly network?: AtprotoNetwork;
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
 * `walkRepos` lists the repos; ECC keeps its own ingest and pruning rather than
 * `repoIndex` with `materialize`/`reconcile`, which needs the existing index
 * migrated first (`docs/plans/loom-rebuild-migration.md`).
 */
export async function rebuildIndex(options: RebuildOptions): Promise<RebuildReport> {
  const { client, network } = options;
  const dids = [
    ...new Set([options.appDid, ...(await client.Admin.artists()), ...(options.extraDids ?? [])]),
  ];
  const counts = { sections: 0, corpses: 0, likes: 0 };
  const skipped: RebuildReport["skipped"] = [];
  const removed: string[] = [];
  const failed = new Map<string, string>();

  // A DID whose PDS cannot be resolved fails on its own, like any other repo.
  const sources: { did: Did; repo: Pick<Atproto, "list" | "getBlob"> }[] = [];
  for (const did of dids as Did[]) {
    if (did === options.appDid) {
      sources.push({ did, repo: options.appRepo });
      continue;
    }
    const service = await options.pdsFor(did);
    if (service instanceof Error) failed.set(did, service.message);
    // Reads are public: no token, and `network` rather than the global fetch,
    // because the URL comes from the artist's DID document.
    else sources.push({ did, repo: pdsRepo({ service, network: network ?? nodeNetwork() }) });
  }
  const repos = new Map(sources.map((source) => [source.did as string, source.repo]));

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
            repo: repos.get(did)!,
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
  repo: Pick<Atproto, "getBlob">;
  did: string;
  rkey: string;
  cid: string;
  record: Record<string, unknown>;
};

async function ingestSection(options: RebuildOptions, input: IngestInput): Promise<boolean> {
  const { repo, did, rkey, cid, record } = input;
  const type = String(record.type);
  if (!Collections.isSectionType(type)) throw new Error(`unknown section type ${type}`);
  const link = blobCid(record.drawing);
  if (link === undefined) throw new Error("the section's drawing is not a blob ref");
  const bytes = await repo.getBlob({ repo: did as Did, cid: link, maxBytes: MAX_DRAWING_BYTES });
  if (bytes === undefined) throw new Error("the drawing blob is not in the repo");
  return options.client.Admin.ingestSection({
    did,
    rkey,
    cid,
    type,
    title: String(record.title),
    artist: typeof record.artist === "string" ? record.artist : "",
    drawingJson: new TextDecoder().decode(bytes),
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
