import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Lexicons, BlobRef, type LexiconDoc } from "@atproto/lexicon";
import { jsonToIpld } from "@atproto/common-web";
import { describe, expect, it } from "vitest";
import * as v from "valibot";
import {
  CorpseRecordSchema,
  LikeRecordSchema,
  SectionRecordSchema,
  type CorpseRecord,
  type LikeRecord,
  type SectionRecord,
} from "../src/index.js";
import { fixtureDrawing } from "./fixtures.js";

/**
 * Loom's validator, loaded from the linked checkout (D11). Its wrappers
 * compile a single document, so records that reference a global lexicon
 * (`com.atproto.repo.strongRef`) can't be checked by `assertValidRecord`
 * alone; the record checks below load the strongRef document too.
 */
const loomEntry =
  process.env.ECC_LOOM_ATPROTO ??
  fileURLToPath(new URL("../../../../../loom/packages/atproto/dist/repo/index.js", import.meta.url));

if (!existsSync(loomEntry)) {
  throw new Error(
    `loom's built atproto package was not found at ${loomEntry}. ` +
      "Check out loom beside this repo or set ECC_LOOM_ATPROTO (D11).",
  );
}

const loom = (await import(pathToFileURL(loomEntry).href)) as {
  assertValidLexiconDoc(document: unknown): unknown;
};

/** The canonical global definition the records reference, from the atproto repo. */
const strongRefDoc: LexiconDoc = {
  lexicon: 1,
  id: "com.atproto.repo.strongRef",
  description: "A URI with a content-hash fingerprint.",
  defs: {
    main: {
      type: "object",
      required: ["uri", "cid"],
      properties: {
        uri: { type: "string", format: "at-uri" },
        cid: { type: "string", format: "cid" },
      },
    },
  },
};

const generated = fileURLToPath(new URL("../generated", import.meta.url));
const read = (id: string) => JSON.parse(readFileSync(`${generated}/${id}.json`, "utf8")) as LexiconDoc;

const documents = [
  "club.exquisitecorpse.section",
  "club.exquisitecorpse.corpse",
  "club.exquisitecorpse.like",
].map(read);
const lexicons = new Lexicons([strongRefDoc, ...documents]);

const drawing = fixtureDrawing();
const drawingJson = JSON.stringify(drawing);
const size = Buffer.byteLength(drawingJson);

const DID = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const CID = "bafyreie5737gdxlw5i64vzichcalba3z2v5n6icifvx5xytvske7mr3hpm";
const TID = "3jzfcijpj2z2a";
const createdAt = new Date("2026-12-10T12:00:00.000Z").toISOString();

const sectionUri = (third: string) => `at://${DID}/club.exquisitecorpse.section/${third}`;

const sectionRecord: SectionRecord = {
  $type: "club.exquisitecorpse.section",
  type: "top",
  title: "a lopsided hat",
  artist: "anon-a",
  drawing: { $type: "blob", ref: { $link: CID }, mimeType: "application/json", size },
  createdAt,
};

const corpseRecord: CorpseRecord = {
  $type: "club.exquisitecorpse.corpse",
  top: { uri: sectionUri(TID), cid: CID },
  mid: { uri: sectionUri("3jzfcijpj2z2b"), cid: CID },
  bot: { uri: sectionUri("3jzfcijpj2z2c"), cid: CID },
  title: "sunday creature",
  createdAt,
};

const likeRecord: LikeRecord = {
  $type: "club.exquisitecorpse.like",
  subject: { uri: sectionUri(TID), cid: CID },
  createdAt,
};

describe("generated lexicon JSON", () => {
  it.each(documents)("$id is a valid lexicon document", (document) => {
    expect(() => loom.assertValidLexiconDoc(document)).not.toThrow();
    expect(document.lexicon).toBe(1);
    expect(document.defs?.main?.type).toBe("record");
  });

  it("publishes the drawing as an application/json blob", () => {
    const section = documents.find((doc) => doc.id === "club.exquisitecorpse.section")!;
    const record = section.defs!.main as { record: { properties: Record<string, { type: string; accept?: string[] }> } };
    expect(record.record.properties.drawing.type).toBe("blob");
    expect(record.record.properties.drawing.accept).toEqual(["application/json"]);
  });

  it("pins corpse thirds and like subjects to com.atproto.repo.strongRef", () => {
    // `Lexicons` rewrites refs to its internal `lex:` form, so read the
    // generated files again to assert what will be published.
    const raw = (id: string) => JSON.parse(readFileSync(`${generated}/${id}.json`, "utf8")) as LexiconDoc;
    for (const id of ["club.exquisitecorpse.corpse", "club.exquisitecorpse.like"]) {
      const main = raw(id).defs!.main as { record: { properties: Record<string, { type: string; ref?: string }> } };
      const fields = id.endsWith(".like") ? ["subject"] : ["top", "mid", "bot"];
      for (const field of fields) {
        expect(main.record.properties[field]).toMatchObject({
          type: "ref",
          ref: "com.atproto.repo.strongRef",
        });
      }
    }
  });

  it("declares no number fields in record properties", () => {
    const walk = (value: unknown): string[] => {
      if (Array.isArray(value)) return value.flatMap(walk);
      if (value && typeof value === "object") {
        const node = value as Record<string, unknown>;
        return [
          ...(node.type === "number" || node.type === "integer" ? [String(node.type)] : []),
          ...Object.values(node).flatMap(walk),
        ];
      }
      return [];
    };

    for (const document of documents) expect(walk(document.defs!.main)).toEqual([]);
  });
});

describe("sample records built from a fixture drawing", () => {
  it("validates a guest section record against the schema and the lexicon", () => {
    expect(() => v.parse(SectionRecordSchema, sectionRecord)).not.toThrow();
    // @atproto/lexicon's blob validator wants a BlobRef (with a CID instance),
    // not the JSON form.
    const blob = BlobRef.asBlobRef({
      $type: "blob",
      ref: jsonToIpld({ $link: CID }),
      mimeType: "application/json",
      size,
    });
    expect(blob).not.toBeNull();
    expect(() =>
      lexicons.assertValidRecord("club.exquisitecorpse.section", { ...sectionRecord, drawing: blob }),
    ).not.toThrow();
    expect(JSON.parse(drawingJson)).toEqual(drawing);
  });

  it("validates a corpse record whose strongRefs point at sections", () => {
    expect(() => v.parse(CorpseRecordSchema, corpseRecord)).not.toThrow();
    expect(() => lexicons.assertValidRecord("club.exquisitecorpse.corpse", corpseRecord)).not.toThrow();
  });

  it("validates a like record", () => {
    expect(() => v.parse(LikeRecordSchema, likeRecord)).not.toThrow();
    expect(() => lexicons.assertValidRecord("club.exquisitecorpse.like", likeRecord)).not.toThrow();
  });

  it("rejects a record with a missing required field or a wrong value", () => {
    const { title: _title, ...withoutTitle } = sectionRecord;
    expect(() => lexicons.assertValidRecord("club.exquisitecorpse.section", withoutTitle)).toThrow();
    expect(() =>
      lexicons.assertValidRecord("club.exquisitecorpse.section", { ...sectionRecord, type: "side" }),
    ).toThrow();
    expect(() => v.parse(SectionRecordSchema, { ...sectionRecord, type: "side" })).toThrow();
  });
});
