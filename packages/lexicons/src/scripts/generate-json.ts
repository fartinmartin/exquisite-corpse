/**
 * Generates atproto lexicon JSON files from the canonical Valibot shapes.
 * Run with: pnpm lexicons:generate
 *
 * The JSON is committed (it used to be git-ignored): it is the document that
 * gets published to the app repo, and the unit test validates it.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_DRAWING_BYTES } from "../schemas/section.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, "../../generated");
mkdirSync(outDir, { recursive: true });

type LexProperty =
  | { type: "string"; format?: string; enum?: string[]; maxLength?: number; maxGraphemes?: number }
  | { type: "integer"; minimum?: number }
  | { type: "boolean" }
  | { type: "blob"; accept: string[]; maxSize?: number }
  | { type: "ref"; ref: string };

interface LexRecord {
  type: "record";
  key: "tid" | "any" | `literal:${string}`;
  description?: string;
  record: {
    type: "object";
    required: string[];
    properties: Record<string, LexProperty>;
  };
}

function lexicon(id: string, description: string, main: LexRecord) {
  return { lexicon: 1, id, description, defs: { main } };
}

const strongRef: LexProperty = { type: "ref", ref: "com.atproto.repo.strongRef" };
const createdAt: LexProperty = { type: "string", format: "datetime" };
const label: LexProperty = { type: "string", maxLength: 200, maxGraphemes: 200 };

/**
 * `key: "any"` on sections and corpses because Phase 8 writes migrated items
 * under their Firestore ids; likes are written by the app and use TIDs.
 */
const section = lexicon("club.exquisitecorpse.section", "A drawn section of an exquisite corpse.", {
  type: "record",
  key: "any",
  description:
    "One drawn section. Guest drawings live in the app repo with a free-text artist; a signed-in artist draws into their own repo and omits it.",
  record: {
    type: "object",
    required: ["type", "title", "drawing", "createdAt"],
    properties: {
      type: {
        type: "string",
        enum: ["top", "mid", "bot"],
        description: "Which section of the corpse.",
      },
      title: { ...label, description: "The drawing's title." },
      artist: {
        ...label,
        description:
          "Free-text name for a guest drawing; omitted when the repo owner is the artist.",
      },
      drawing: {
        type: "blob",
        accept: ["application/json"],
        maxSize: MAX_DRAWING_BYTES,
        description:
          "canvas-paint drawing JSON, published as a blob so the record stays small and float-free.",
      },
      createdAt,
    },
  },
});

const corpse = lexicon(
  "club.exquisitecorpse.corpse",
  "Three sections assembled into a complete corpse.",
  {
    type: "record",
    key: "any",
    description: "A corpse pinned to the exact version of each section that was assembled.",
    record: {
      type: "object",
      required: ["top", "mid", "bot", "title", "createdAt"],
      properties: {
        top: strongRef,
        mid: strongRef,
        bot: strongRef,
        title: { ...label, description: "The corpse's title." },
        createdAt,
      },
    },
  },
);

const like = lexicon("club.exquisitecorpse.like", "A like on a section or corpse.", {
  type: "record",
  key: "tid",
  record: {
    type: "object",
    required: ["subject", "createdAt"],
    properties: {
      subject: { ...strongRef, description: "The liked section or corpse." },
      createdAt,
    },
  },
});

function write(document: { id: string }) {
  const path = join(outDir, `${document.id}.json`);
  writeFileSync(path, JSON.stringify(document, null, 2) + "\n");
  console.log(`wrote ${path}`);
}

for (const document of [section, corpse, like]) write(document);
console.log("done");
