import { Drawing } from "@ecc/firestore";
import { LegacyBlob, MAX_DRAWING_BYTES } from "@ecc/lexicons";
import { describe, expect, it } from "vite-plus/test";
import { Convert } from "../../src/import/convert.js";
import { APP, fid, legacyDrawing } from "../support/archive.js";

const base = {
  id: fid("S", 1),
  type: "top",
  title: "a hat",
  artist: "Gus",
  date: "2020-05-01T10:00:00.000Z",
  likes: 3,
  hidden: false,
  hiddenBy: "",
  drawing: legacyDrawing(1),
};

describe("Convert.section", () => {
  it("converts a legacy drawing and is deterministic, so a re-run sees the same CID", async () => {
    const first = await Convert.section(base, { appDid: APP });
    const second = await Convert.section({ ...base }, { appDid: APP });
    expect(first).toMatchObject({
      rkey: base.id,
      uri: `at://${APP}/club.exquisitecorpse.section/${base.id}`,
      type: "top",
      artist: "Gus",
      createdAt: base.date,
      state: { hidden: false, hiddenBy: "", legacyLikes: 3 },
    });
    expect(JSON.parse((first as Convert.SectionCandidate).drawingJson).version).toBe("legacy");
    expect((first as Convert.SectionCandidate).cid).toBe((second as Convert.SectionCandidate).cid);
    const changed = await Convert.section({ ...base, title: "a cap" }, { appDid: APP });
    expect((changed as Convert.SectionCandidate).cid).not.toBe(
      (first as Convert.SectionCandidate).cid,
    );
  });

  it("converts every legacy command mode, including fill, erase and clear", async () => {
    const drawing = {
      "0": [
        { mode: "draw", color: "#f44e3b", size: 5, x1: 1, y1: 2, x2: 30, y2: 40 },
        { mode: "erase", size: 12, x1: 5, y1: 5, x2: 6, y2: 6 },
        { mode: "fill", color: "#0064ff", x2: 100, y2: 50 },
      ],
      "1": [{ mode: "clear" }, { mode: "draw", x1: 700, y1: 20, x2: 710, y2: 30 }],
    };
    const converted = (await Convert.section(
      { ...base, drawing },
      { appDid: APP },
    )) as Convert.SectionCandidate;
    const data = JSON.parse(converted.drawingJson);
    expect(data.paths.map((path: { mode: string }) => path.mode)).toEqual([
      "draw",
      "erase",
      "fill",
      "clear",
      "draw",
    ]);
    // a drawing recorded in the mobile space keeps its wider frame
    expect(data.width).toBe(1080);
  });

  it("keeps canvas-paint data as it is", async () => {
    const drawing = { width: 540, height: 180, version: "2", paths: [] };
    const converted = (await Convert.section(
      { ...base, drawing },
      { appDid: APP },
    )) as Convert.SectionCandidate;
    expect(JSON.parse(converted.drawingJson)).toEqual(drawing);
    expect(converted.notes).toContain("blank drawing (no strokes)");
  });

  it("reports what it cannot import instead of dropping it", async () => {
    const reasons = async (patch: Partial<typeof base>) =>
      ((await Convert.section({ ...base, ...patch }, { appDid: APP })) as Convert.Problem).reason;
    expect(await reasons({ type: "side" })).toMatch(/unknown section type "side"/);
    expect(await reasons({ drawing: null as never })).toMatch(/no drawing/);
    expect(await reasons({ drawing: "x" as never })).toMatch(/neither a legacy command map/);
    expect(await reasons({ drawing: { "0": "nope" } as never })).toMatch(
      /not valid canvas-paint data/,
    );
    expect(await reasons({ id: "a/b" })).toMatch(/cannot be a record key/);
  });

  it("keeps every legacy command when expanded paths exceed the blob budget", async () => {
    const drawing = {
      "0": Array.from({ length: 8000 }, (_, i) => ({
        mode: "draw" as const,
        x1: i,
        y1: 2,
        x2: i + 1,
        y2: 3,
        color: "#fedc00",
        size: 4,
      })),
      "1": [{ mode: "clear" as const }, { mode: "fill" as const, x2: 5, y2: 6 }],
    };
    const original = JSON.stringify(Drawing.toDrawingData(drawing));
    expect(Buffer.byteLength(original)).toBeGreaterThan(MAX_DRAWING_BYTES);
    const result = await Convert.section({ ...base, drawing }, { appDid: APP });
    if ("reason" in result) throw new Error(result.reason);
    expect(result.bytes).toBeLessThan(MAX_DRAWING_BYTES);
    expect(JSON.stringify(LegacyBlob.decode(JSON.parse(result.drawingJson)))).toBe(original);
  });

  it("refuses a drawing still over the 900 kB limit after compaction, with its size", async () => {
    const big = {
      "0": Array.from({ length: 22_000 }, () => ({
        mode: "draw",
        x1: 1,
        y1: 2,
        x2: 3,
        y2: 4,
        color: "#000000",
        size: 5,
      })),
    };
    const problem = (await Convert.section(
      { ...base, drawing: big },
      { appDid: APP },
    )) as Convert.Problem;
    expect(problem.reason).toMatch(/kB, over the 900 kB limit/);
  });

  it("fills a missing title and date the same way every run, and says so", async () => {
    const converted = (await Convert.section(
      { ...base, title: " ", date: null, artist: "" },
      { appDid: APP },
    )) as Convert.SectionCandidate;
    expect(converted).toMatchObject({
      title: "untitled",
      artist: "",
      createdAt: Convert.LEGACY_EPOCH,
    });
    expect(converted.notes).toEqual([`no date: used ${Convert.LEGACY_EPOCH}`]);
  });

  it("cuts a long title to what the lexicon allows", async () => {
    const converted = (await Convert.section(
      { ...base, title: "é".repeat(150) },
      { appDid: APP },
    )) as Convert.SectionCandidate;
    // 200 bytes of two-byte characters
    expect(new TextEncoder().encode(converted.title).byteLength).toBeLessThanOrEqual(200);
    expect(converted.title).toBe("é".repeat(100));
    expect(converted.notes).toEqual(["title cut to 200 characters"]);
    expect(Convert.fit("👨‍👩‍👧".repeat(10)).text).toBe("👨‍👩‍👧".repeat(10));
  });
});

describe("Convert.stateOf", () => {
  it("maps who hid an item onto the new vocabulary", () => {
    expect(Convert.stateOf({ hidden: true, hiddenBy: "manual", likes: 2 }, APP)).toEqual({
      hidden: true,
      hiddenBy: APP,
      legacyLikes: 2,
    });
    expect(Convert.stateOf({ hidden: true, hiddenBy: "section:abc", likes: 0 }, APP)).toEqual({
      hidden: true,
      hiddenBy: `section:at://${APP}/club.exquisitecorpse.section/abc`,
      legacyLikes: 0,
    });
    // a hidden flag with no recorded reason stays hidden
    expect(Convert.stateOf({ hidden: true, hiddenBy: "", likes: 0 }, APP).hidden).toBe(true);
    // a visible item forgets any stale reason; a bad like count cannot go negative
    expect(Convert.stateOf({ hidden: false, hiddenBy: "manual", likes: -4.7 }, APP)).toEqual({
      hidden: false,
      hiddenBy: "",
      legacyLikes: 0,
    });
  });
});

describe("Convert.validRkey", () => {
  it("accepts Firestore ids and refuses what atproto refuses", () => {
    expect(Convert.validRkey("8v2nQ0ZpXkC3mA9bT1yE")).toBe(true);
    for (const bad of ["", ".", "..", "a/b", "a b", "é", "x".repeat(513)])
      expect(Convert.validRkey(bad)).toBe(false);
  });
});
