import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { Archive } from "../../src/archive.js";
import { Collect } from "../../src/export/collect.js";

/** A fake Firestore: documents per collection, paged by id like the real source. */
function fakeSource(docs: Record<string, Collect.Doc[]>): Collect.Source & { pages: number } {
  const source = {
    projectId: "ecc-test",
    databaseId: "(default)",
    pages: 0,
    async page(name: Collect.CollectionName, { after, limit }: { after?: string; limit: number }) {
      source.pages += 1;
      const sorted = [...(docs[name] ?? [])].sort((a, b) => a.id.localeCompare(b.id));
      const from = after === undefined ? 0 : sorted.findIndex((doc) => doc.id === after) + 1;
      return sorted.slice(from, from + limit);
    },
  };
  return source;
}

const stamp = (iso: string) => ({ $timestamp: iso });

describe("collect", () => {
  it("maps documents to the archive and pages through every collection", async () => {
    const sections = Array.from({ length: 60 }, (_, index) => ({
      id: `s${String(index).padStart(3, "0")}`,
      data: {
        type: "top",
        title: `t${index}`,
        artist: index === 0 ? undefined : "Gus",
        date: stamp("2020-05-01T10:00:00.000Z"),
        likes: index,
        hidden: index === 1,
        hiddenBy: index === 1 ? "manual" : undefined,
        drawing: { "0": [{ mode: "draw", x1: 1, y1: 2, x2: 3, y2: 4 }] },
        thumb: "data:image/png;base64,AAAA",
        likedBy: ["cookie-1"],
      },
    }));
    const source = fakeSource({
      sections,
      corpses: [
        {
          id: "c1",
          data: {
            title: "a b c",
            date: stamp("2020-06-01T00:00:00.000Z"),
            likes: 3,
            sections: { top: "s000", mid: { $ref: "sections/s001" }, bot: "s002" },
            hidden: true,
            hiddenBy: "section:s001",
          },
        },
      ],
      adminActions: [
        {
          id: "a1",
          data: {
            at: stamp("2020-07-01T00:00:00.000Z"),
            action: "hide",
            collection: "sections",
            ids: ["s001"],
            cascaded: [{ $ref: "corpses/c1" }],
          },
        },
      ],
    });

    const archive = await Collect.collect({
      source,
      now: () => new Date("2026-12-12T09:00:00.000Z"),
    });

    expect(archive.manifest).toEqual({
      kind: "ecc-firestore-export",
      schemaVersion: 1,
      exportedAt: "2026-12-12T09:00:00.000Z",
      projectId: "ecc-test",
      databaseId: "(default)",
      counts: { sections: 60, corpses: 1, adminActions: 1 },
    });
    expect(archive.sections).toHaveLength(60);
    expect(archive.sections[0]).toMatchObject({ id: "s000", artist: "", hiddenBy: "", likes: 0 });
    expect(archive.sections[1]).toMatchObject({ hidden: true, hiddenBy: "manual" });
    expect(archive.sections[0]).not.toHaveProperty("thumb");
    expect(archive.sections[0]).not.toHaveProperty("likedBy");
    expect(archive.corpses[0]).toEqual({
      id: "c1",
      title: "a b c",
      date: "2020-06-01T00:00:00.000Z",
      likes: 3,
      hidden: true,
      hiddenBy: "section:s001",
      sections: { top: "s000", mid: "s001", bot: "s002" },
    });
    expect(archive.adminActions[0]).toMatchObject({
      ids: ["s001"],
      cascaded: ["c1"],
      at: "2020-07-01T00:00:00.000Z",
    });
    // 60 sections at 25 a page is three pages, the last one short
    expect(source.pages).toBe(3 + 1 + 1);
  });

  it("keeps a missing date as null instead of inventing one", () => {
    expect(Collect.section({ id: "x", data: { type: "top" } }).date).toBeNull();
    expect(Collect.iso("not a date")).toBeNull();
    expect(Collect.iso(Date.UTC(2020, 0, 1))).toBe("2020-01-01T00:00:00.000Z");
  });
});

describe("archive file", () => {
  const archive: Archive.Data = {
    manifest: {
      kind: "ecc-firestore-export",
      schemaVersion: 1,
      exportedAt: "2026-12-12T09:00:00.000Z",
      projectId: "ecc-test",
      databaseId: "(default)",
      counts: { sections: 1, corpses: 0, adminActions: 0 },
    },
    sections: [
      {
        id: "s1",
        type: "top",
        title: "t",
        artist: "",
        date: null,
        likes: 0,
        hidden: false,
        hiddenBy: "",
        drawing: { width: 544, height: 181, paths: [] },
      },
    ],
    corpses: [],
    adminActions: [],
  };

  it("round-trips, privately, and refuses to overwrite", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "ecc-archive-")), "a.json");
    await Archive.write(path, archive);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(path, "utf8")).manifest.counts.sections).toBe(1);
    expect(await Archive.read(path)).toEqual(archive);
    await expect(Archive.write(path, archive)).rejects.toThrow();
  });

  it("rejects a file that disagrees with its manifest", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "ecc-archive-")), "short.json");
    await Archive.write(path, {
      ...archive,
      manifest: { ...archive.manifest, counts: { ...archive.manifest.counts, sections: 2 } },
    });
    await expect(Archive.read(path)).rejects.toThrow(/manifest says 2 sections/);
  });
});
