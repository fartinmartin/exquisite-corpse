import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import * as v from "valibot";
import {
  CorpseRecordSchema,
  MAX_DRAWING_BYTES,
  LikeRecordSchema,
  SectionRecordSchema,
  type CorpseRecord,
  type LikeRecord,
  type SectionRecord,
} from "../src/index.js";
import { fixtureDrawing } from "./fixtures.js";

/** Loom's validator, loaded from the linked checkout's build (D11). */
const loomEntry =
  process.env.ECC_LOOM_ATPROTO ??
  fileURLToPath(
    new URL("../../../../../loom/packages/atproto/dist/repo/index.js", import.meta.url),
  );

if (!existsSync(loomEntry)) {
  throw new Error(
    `loom's built atproto package was not found at ${loomEntry}. ` +
      "Check out loom beside this repo or set ECC_LOOM_ATPROTO (D11).",
  );
}

const loom = (await import(pathToFileURL(loomEntry).href)) as {
  assertValidLexiconDoc(document: unknown, options?: { lexicons?: readonly unknown[] }): unknown;
  assertValidRecord(
    lexicon: unknown,
    input: { collection: string; record: unknown; lexicons?: readonly unknown[] },
  ): void;
  strongRefLexicon: unknown;
};

/** What a record that refs `com.atproto.repo.strongRef` is validated with. */
const withStrongRef = { lexicons: [loom.strongRefLexicon] };

const generated = fileURLToPath(new URL("../generated", import.meta.url));
type LexiconDoc = { id: string; lexicon: number; defs?: Record<string, unknown> };
const read = (id: string) =>
  JSON.parse(readFileSync(`${generated}/${id}.json`, "utf8")) as LexiconDoc;

const documents = [
  "club.exquisitecorpse.section",
  "club.exquisitecorpse.corpse",
  "club.exquisitecorpse.like",
].map(read);

const drawing = fixtureDrawing();
const drawingJson = JSON.stringify(drawing);
const size = Buffer.byteLength(drawingJson);

const DID = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const CID = "bafyreie5737gdxlw5i64vzichcalba3z2v5n6icifvx5xytvske7mr3hpm";
const TID = "3jzfcijpj2z2a";
const createdAt = new Date("2026-12-10T12:00:00.000Z").toISOString();

const sectionUri = (section: string) => `at://${DID}/club.exquisitecorpse.section/${section}`;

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
  title: "sunday corpse",
  createdAt,
};

const likeRecord: LikeRecord = {
  $type: "club.exquisitecorpse.like",
  subject: { uri: sectionUri(TID), cid: CID },
  createdAt,
};

describe("generated lexicon JSON", () => {
  it.each(documents)("$id is a valid lexicon document", (document) => {
    expect(() => loom.assertValidLexiconDoc(document, withStrongRef)).not.toThrow();
    expect(document.lexicon).toBe(1);
    expect(document.defs?.main?.type).toBe("record");
  });

  it("publishes the drawing as an application/json blob", () => {
    const section = documents.find((doc) => doc.id === "club.exquisitecorpse.section")!;
    const record = section.defs!.main as {
      record: { properties: Record<string, { type: string; accept?: string[] }> };
    };
    expect(record.record.properties.drawing.type).toBe("blob");
    expect(record.record.properties.drawing.accept).toEqual(["application/json"]);
  });

  it("pins corpse sections and like subjects to com.atproto.repo.strongRef", () => {
    // `Lexicons` rewrites refs to its internal `lex:` form, so read the
    // generated files again to assert what will be published.
    const raw = (id: string) =>
      JSON.parse(readFileSync(`${generated}/${id}.json`, "utf8")) as LexiconDoc;
    for (const id of ["club.exquisitecorpse.corpse", "club.exquisitecorpse.like"]) {
      const main = raw(id).defs!.main as {
        record: { properties: Record<string, { type: string; ref?: string }> };
      };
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

const validate = (collection: string, record: unknown) =>
  loom.assertValidRecord(
    documents.find((document) => document.id === collection),
    { collection, record, ...withStrongRef },
  );

describe("sample records built from a fixture drawing", () => {
  it("validates a guest section record against the schema and the lexicon", () => {
    expect(() => v.parse(SectionRecordSchema, sectionRecord)).not.toThrow();
    // the blob ref in the JSON form a PDS returns, no conversion needed
    expect(() => validate("club.exquisitecorpse.section", sectionRecord)).not.toThrow();
    expect(JSON.parse(drawingJson)).toEqual(drawing);
  });

  it("validates a corpse record whose strongRefs point at sections", () => {
    expect(() => v.parse(CorpseRecordSchema, corpseRecord)).not.toThrow();
    expect(() => validate("club.exquisitecorpse.corpse", corpseRecord)).not.toThrow();
  });

  it("validates a like record", () => {
    expect(() => v.parse(LikeRecordSchema, likeRecord)).not.toThrow();
    expect(() => validate("club.exquisitecorpse.like", likeRecord)).not.toThrow();
  });

  it("rejects a record with a missing required field or a wrong value", () => {
    const { title: _title, ...withoutTitle } = sectionRecord;
    expect(() => validate("club.exquisitecorpse.section", withoutTitle)).toThrow();
    // `type` is a closed `enum`, so the lexicon refuses it too.
    expect(() =>
      validate("club.exquisitecorpse.section", { ...sectionRecord, type: "side" }),
    ).toThrow();
    expect(() =>
      validate("club.exquisitecorpse.section", { ...sectionRecord, drawing: "nope" }),
    ).toThrow();
    expect(() => v.parse(SectionRecordSchema, { ...sectionRecord, type: "side" })).toThrow();
    expect(() =>
      validate("club.exquisitecorpse.corpse", {
        ...corpseRecord,
        top: { uri: "not a uri", cid: CID },
      }),
    ).toThrow();
  });

  it("caps the drawing blob at the Firestore budget", () => {
    const blob = (size: number) => ({
      ...sectionRecord,
      drawing: { ...sectionRecord.drawing, size },
    });
    expect(() => validate("club.exquisitecorpse.section", blob(MAX_DRAWING_BYTES))).not.toThrow();
    expect(() => validate("club.exquisitecorpse.section", blob(MAX_DRAWING_BYTES + 1))).toThrow(
      /at most/,
    );
    expect(MAX_DRAWING_BYTES).toBe(900_000);
  });

  it("needs the strongRef document, and says so", () => {
    expect(() =>
      loom.assertValidRecord(documents[1], {
        collection: "club.exquisitecorpse.corpse",
        record: corpseRecord,
      }),
    ).toThrow(/strongRef/);
  });
});
