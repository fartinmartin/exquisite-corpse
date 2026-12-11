import { assertValidRecord, strongRefLexicon } from "@loom-sdk/app";
import corpse from "@ecc/lexicons/generated/club.exquisitecorpse.corpse.json" with { type: "json" };
import like from "@ecc/lexicons/generated/club.exquisitecorpse.like.json" with { type: "json" };
import section from "@ecc/lexicons/generated/club.exquisitecorpse.section.json" with { type: "json" };
import { CORPSE_COLLECTION, LIKE_COLLECTION, SECTION_COLLECTION } from "./constants.js";

const documents: Record<string, unknown> = {
  [SECTION_COLLECTION]: section,
  [CORPSE_COLLECTION]: corpse,
  [LIKE_COLLECTION]: like,
};

/**
 * Checks a record against its published lexicon before it is written. The
 * corpse and like lexicons ref `com.atproto.repo.strongRef`, so its document
 * goes along. A bad record fails here, not as a PDS rejection at flush time.
 *
 * @throws ValidationError
 */
export function assertValidEccRecord(collection: string, record: unknown): void {
  assertValidRecord(documents[collection], collection, record, { lexicons: [strongRefLexicon] });
}
