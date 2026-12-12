import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

const src = join(dirname(fileURLToPath(import.meta.url)), "../../src");

/** Everything of the export that touches Firestore (`destination.ts` is path logic). */
const files = ["export-firestore.ts", "export/source.ts", "export/collect.ts"].map((name) =>
  join(src, name),
);

/** Write APIs of firebase-admin's Firestore (and `Client`, which owns the connection). */
const WRITES = [
  /\.set\s*\(/,
  /\.add\s*\(/,
  /\.update\s*\(/,
  /\.delete\s*\(/,
  /\.create\s*\(/,
  /\.commit\s*\(/,
  /\bbatch\s*\(/,
  /\bbulkWriter\b/,
  /\bBulkWriter\b/,
  /\brunTransaction\b/,
  /\brecursiveDelete\b/,
  /\bFieldValue\b/,
  /\bWriteBatch\b/,
  /\bsettings\s*\(/,
];

describe("export-firestore is read-only", () => {
  it("names no Firestore write API anywhere in the export", () => {
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const write of WRITES) expect(text, `${file} matches ${write}`).not.toMatch(write);
    }
  });

  it("reads only through the page source: collection, orderBy, select, startAfter, limit, get", () => {
    const text = readFileSync(join(src, "export/source.ts"), "utf8");
    for (const method of ["collection", "orderBy", "select", "startAfter", "limit", "get"])
      expect(text).toContain(`${method}(`);
  });

  it("gives the collector a source that can only list pages", () => {
    const text = readFileSync(join(src, "export/collect.ts"), "utf8");
    expect(text).toMatch(/interface Source \{[^}]*page\(/s);
    expect(text).not.toMatch(/firebase-admin|@ecc\/firestore/);
  });
});
