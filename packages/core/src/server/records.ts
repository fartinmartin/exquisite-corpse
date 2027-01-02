export * as Records from "./records.js";

import { assertValidRecord, strongRefLexicon } from "@loom-sdk/app/lexicons";
import { cidForBlob, cidForRecord } from "@loom-sdk/app/repo";
import corpse from "@ecc/lexicons/generated/club.exquisitecorpse.corpse.json" with { type: "json" };
import like from "@ecc/lexicons/generated/club.exquisitecorpse.like.json" with { type: "json" };
import section from "@ecc/lexicons/generated/club.exquisitecorpse.section.json" with { type: "json" };
import { Collections } from "./collections.js";

/** The published lexicon per collection; the publish calls pass these so the repo write path validates. */
export const RECORD_LEXICONS: Record<string, unknown> = {
  [Collections.SECTION_COLLECTION]: section,
  [Collections.CORPSE_COLLECTION]: corpse,
  [Collections.LIKE_COLLECTION]: like,
};

/**
 * Checks a record read back from a repo (a rebuild) against its published
 * lexicon. Writes need no call of their own: the publish calls carry `lexicon`,
 * and the PDS repo and the memory repo (`validateRecord`) both enforce it. The
 * corpse and like lexicons ref `com.atproto.repo.strongRef`, so its document
 * goes along.
 *
 * @throws ValidationError
 */
export function assertValidEccRecord(collection: string, record: unknown): void {
  assertValidRecord(RECORD_LEXICONS[collection], {
    collection,
    record,
    lexicons: [strongRefLexicon],
  });
}

/** A strongRef: the record's URI and the CID the corpse pinned. */
export interface Ref {
  readonly uri: string;
  readonly cid: string;
}

export interface SectionRecordInput {
  readonly type: string;
  readonly title: string;
  /** Empty means "the repo owner drew it": the field is omitted. */
  readonly artist: string;
  readonly createdAt: string;
}

/** What a PDS returns for an uploaded blob, and what a record embeds. */
export interface DrawingBlob {
  readonly $type: "blob";
  readonly ref: { readonly $link: string };
  readonly mimeType: string;
  readonly size: number;
}

/** The section record for a drawing blob. One shape for draws, the import and the expected CID. */
export function sectionRecord(input: SectionRecordInput, drawing: unknown) {
  return {
    $type: Collections.SECTION_COLLECTION,
    type: input.type,
    title: input.title,
    ...(input.artist === "" ? {} : { artist: input.artist }),
    drawing,
    createdAt: input.createdAt,
  };
}

export interface CorpseRecordInput {
  readonly title: string;
  readonly createdAt: string;
  readonly top: Ref;
  readonly mid: Ref;
  readonly bot: Ref;
}

export function corpseRecord(input: CorpseRecordInput) {
  return {
    $type: Collections.CORPSE_COLLECTION,
    top: { uri: input.top.uri, cid: input.top.cid },
    mid: { uri: input.mid.uri, cid: input.mid.cid },
    bot: { uri: input.bot.uri, cid: input.bot.cid },
    title: input.title,
    createdAt: input.createdAt,
  };
}

/**
 * The CID a section record will have once its drawing is uploaded, computed
 * without a PDS: the blob CID is the drawing bytes' hash and the record CID is
 * the DAG-CBOR hash of the record. The import uses it to tell what a re-run
 * would change; a PDS that answers with another CID only makes the import
 * rewrite that record (a put), never lose it.
 */
export async function expectedSectionCid(
  input: SectionRecordInput,
  drawingBytes: Uint8Array,
): Promise<string> {
  const blob: DrawingBlob = {
    $type: "blob",
    ref: { $link: await cidForBlob(drawingBytes) },
    mimeType: "application/json",
    size: drawingBytes.byteLength,
  };
  return cidForRecord(sectionRecord(input, blob));
}

export function expectedCorpseCid(input: CorpseRecordInput): Promise<string> {
  return cidForRecord(corpseRecord(input));
}
