import { assertValidRecord, strongRefLexicon } from "@loom-sdk/app";
import corpse from "@ecc/lexicons/generated/club.exquisitecorpse.corpse.json" with { type: "json" };
import like from "@ecc/lexicons/generated/club.exquisitecorpse.like.json" with { type: "json" };
import section from "@ecc/lexicons/generated/club.exquisitecorpse.section.json" with { type: "json" };
import { CORPSE_COLLECTION, LIKE_COLLECTION, SECTION_COLLECTION } from "./constants.js";

/** The published lexicon per collection; the publish calls pass these so the repo write path validates. */
export const RECORD_LEXICONS: Record<string, unknown> = {
  [SECTION_COLLECTION]: section,
  [CORPSE_COLLECTION]: corpse,
  [LIKE_COLLECTION]: like,
};

/**
 * Checks a record against its published lexicon before it is written, so a bad
 * record fails here (also on the in-memory backend) rather than as a PDS
 * rejection at flush time. The publish calls also carry `lexicon`, which the
 * real repo write path enforces. The corpse and like lexicons ref
 * `com.atproto.repo.strongRef`, so its document goes along.
 *
 * @throws ValidationError
 */
export function assertValidEccRecord(collection: string, record: unknown): void {
  assertValidRecord(RECORD_LEXICONS[collection], collection, record, {
    lexicons: [strongRefLexicon],
  });
}
