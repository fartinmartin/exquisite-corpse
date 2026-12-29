export * as Fixtures from "./fixtures.js";

import type { Store } from "@loom-sdk/app";
import { cidForBlob, cidForRecord } from "@loom-sdk/app/repo";
import type { DrawingData } from "@ecc/lexicons";
import { Collections } from "./collections.js";
import type { Model } from "./model.js";

/** A doodled section, in the fixture generator's style: integer-ish strokes, floats fine. */
export function drawing(type: Collections.SectionType, seed: number): DrawingData {
  const ink = ["#231f20", "#f44e3b", "#0064ff", "#a4dd00"][seed % 4]!;
  const phase = seed * 0.7 + (type === "top" ? 0 : type === "mid" ? 1.3 : 2.6);
  const points = Array.from({ length: 16 }, (_, index) => {
    const angle = (index / 15) * Math.PI * 2;
    return {
      x:
        Math.round((270 + Math.cos(angle + phase) * (40 + (seed % 5) * 9) + index * 0.3) * 100) /
        100,
      y: Math.round((90 + Math.sin(angle + phase) * (28 + (seed % 4) * 7)) * 100) / 100,
      color: ink,
      size: 5,
    };
  });
  return {
    width: 540,
    height: 180,
    version: "2",
    paths: [{ mode: "draw", cap: "round", join: "round", tolerance: 30, points }],
  };
}

export interface Options {
  readonly appDid: string;
  readonly perType?: number;
  readonly now?: () => number;
}

const pad = (value: number) => String(value).padStart(4, "0");

/**
 * Seeds the index for `ECC_FIXTURES=1`, app-only state (`itemState`) included. Rows only: the gallery, draws and
 * admin read from the index, and a fixture corpse with a missing section proves
 * the tombstone path before any real repo exists.
 */
export async function seed(
  store: Store,
  options: Options,
): Promise<{
  sections: number;
  corpses: number;
}> {
  const perType = options.perType ?? 6;
  const did = options.appDid as Model.SectionRow["did"];
  const now = options.now?.() ?? Date.parse("2026-12-01T12:00:00.000Z");
  const rows: Model.SectionRow[] = [];
  const states: Model.ItemStateRow[] = [];
  const hiddenUris = new Set<string>();
  const state = (uri: string, fields: Partial<Model.ItemStateRow>) =>
    states.push({
      id: uri as Model.ItemStateRow["id"],
      uri,
      hidden: false,
      hiddenBy: "",
      legacyLikes: 0,
      ...fields,
    });

  for (const type of Collections.SECTION_TYPES) {
    for (let index = 0; index < perType; index++) {
      const rkey = `fx-${type}-${pad(index)}`;
      const drawingJson = JSON.stringify(drawing(type, index + type.length));
      const bytes = new TextEncoder().encode(drawingJson);
      const record = {
        $type: Collections.SECTION_COLLECTION,
        type,
        title: `${type} fixture ${index + 1}`,
        artist: index % 3 === 0 ? "" : `anon-${String.fromCharCode(97 + (index % 5))}`,
        createdAt: new Date(
          now - (index * perType + Collections.SECTION_TYPES.indexOf(type)) * 3_600_000,
        ).toISOString(),
      };
      const uri = Collections.uri(options.appDid, Collections.SECTION_COLLECTION, rkey);
      const hidden = index === perType - 1 && type === "mid";
      const legacyLikes = (index * 7 + Collections.SECTION_TYPES.indexOf(type) * 3) % 11;
      if (hidden) hiddenUris.add(uri);
      if (hidden || legacyLikes > 0)
        state(uri, { legacyLikes, hidden, hiddenBy: hidden ? "fixture" : "" });
      rows.push({
        id: rkey as Model.SectionRow["id"],
        did,
        rkey,
        uri,
        cid: await cidForRecord({
          ...record,
          drawing: {
            $type: "blob",
            ref: { $link: await cidForBlob(bytes) },
            mimeType: "application/json",
            size: bytes.byteLength,
          },
        }),
        type,
        title: record.title,
        artist: record.artist,
        drawingJson,
        createdAt: record.createdAt,
      });
    }
  }

  const visible = (type: Collections.SectionType) =>
    rows.filter((row) => row.type === type && !hiddenUris.has(row.uri));

  const corpses: Model.CorpseRow[] = [];
  for (let index = 0; index < perType; index++) {
    const top = visible("top")[index % visible("top").length]!;
    const mid = visible("mid")[index % visible("mid").length]!;
    const bot = visible("bot")[index % visible("bot").length]!;
    const rkey = `fx-corpse-${pad(index)}`;
    const createdAt = new Date(now - (index + 1) * 5_400_000).toISOString();
    const record = {
      $type: Collections.CORPSE_COLLECTION,
      top: { uri: top.uri, cid: top.cid },
      mid: { uri: mid.uri, cid: mid.cid },
      bot: { uri: bot.uri, cid: bot.cid },
      createdAt,
    };
    const uri = Collections.uri(options.appDid, Collections.CORPSE_COLLECTION, rkey);
    if (index % 5 > 0) state(uri, { legacyLikes: index % 5 });
    corpses.push({
      id: rkey as Model.CorpseRow["id"],
      did,
      rkey,
      uri,
      cid: await cidForRecord(record),
      title: `fixture corpse ${index + 1}`,
      createdAt,
      topUri: top.uri,
      topCid: top.cid,
      midUri: mid.uri,
      midCid: mid.cid,
      botUri: bot.uri,
      botCid: bot.cid,
    });
  }

  // One corpse whose middle section was taken back: a tombstone fixture (D4).
  const top = visible("top")[0]!;
  const bot = visible("bot")[0]!;
  const brokenKey = "fx-corpse-broken";
  corpses.push({
    id: brokenKey as Model.CorpseRow["id"],
    did,
    rkey: brokenKey,
    uri: Collections.uri(options.appDid, Collections.CORPSE_COLLECTION, brokenKey),
    cid: await cidForRecord({ broken: true }),
    title: "fixture corpse with a missing middle",
    createdAt: new Date(now - 99 * 5_400_000).toISOString(),
    topUri: top.uri,
    topCid: top.cid,
    midUri: Collections.uri(options.appDid, Collections.SECTION_COLLECTION, "fx-mid-gone"),
    midCid: await cidForRecord({ gone: true }),
    botUri: bot.uri,
    botCid: bot.cid,
  });

  await store.transaction(async (tx) => {
    for (const row of rows) await tx.put("sections", row as never);
    for (const row of corpses) await tx.put("corpses", row as never);
    for (const row of states) await tx.put("itemState", row as never);
  });

  return { sections: rows.length, corpses: corpses.length };
}
