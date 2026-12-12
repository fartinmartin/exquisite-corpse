import type { Archive } from "../../src/archive.js";

/** The club account of the tests. */
export const APP = "did:plc:appexquisitecorpse000000";

/** 20 letters and digits, like a Firestore auto id. */
export const fid = (prefix: string, n: number): string =>
  `${prefix}${String(n).padStart(3, "0")}`.padEnd(20, "Q");

type Type = "top" | "mid" | "bot";
const TYPES: Type[] = ["top", "mid", "bot"];

/** A 2020 Vue app drawing: a map of path index to point commands, in the 544px panel's coordinates. */
export function legacyDrawing(seed: number): Record<string, unknown[]> {
  const commands = Array.from({ length: 6 }, (_, index) => ({
    mode: "draw",
    color: ["#231f20", "#f44e3b", "#0064ff"][seed % 3],
    size: 4 + (seed % 3),
    x1: 20 + index * 30 + seed,
    y1: 30 + ((index * 17 + seed) % 100),
    x2: 50 + index * 30 + seed,
    y2: 40 + ((index * 29 + seed) % 100),
  }));
  return { "0": commands.slice(0, 3), "1": commands.slice(3) };
}

export const sectionId = (type: Type, n: number) => fid(`S${type[0]}`, n);
export const corpseId = (n: number) => fid("C", n);
export const GHOST = fid("GHOST", 0);

const day = (n: number) =>
  `2020-0${1 + (n % 9)}-${String(1 + (n % 27)).padStart(2, "0")}T12:00:00.000Z`;

/**
 * A made-up archive in the export's format: no real data. Per type `perType`
 * sections with legacy drawings and old-style names, corpses that mix them,
 * and the awkward cases the import has to meet (see each comment).
 */
export function syntheticArchive(options: { perType?: number } = {}): Archive.Data {
  const perType = options.perType ?? 4;
  const sections: Archive.Section[] = [];
  for (const type of TYPES) {
    for (let n = 0; n < perType; n++) {
      sections.push({
        id: sectionId(type, n),
        type,
        title: `${type} thing ${n}`,
        artist: n % 2 === 0 ? `Artist ${n}` : "",
        date: day(n * 3 + TYPES.indexOf(type)),
        likes: n,
        hidden: false,
        hiddenBy: "",
        drawing: legacyDrawing(n + TYPES.indexOf(type)),
      });
    }
  }
  // hidden by hand: its corpses were hidden along with it
  sections.find((section) => section.id === sectionId("mid", 0))!.hidden = true;
  sections.find((section) => section.id === sectionId("mid", 0))!.hiddenBy = "manual";
  // a drawing that cannot be converted
  sections.push({
    id: fid("Sbroken", 0),
    type: "bot",
    title: "broken",
    artist: "Gus",
    date: day(1),
    likes: 0,
    hidden: false,
    hiddenBy: "",
    drawing: "not a drawing",
  });

  const corpses: Archive.Corpse[] = [];
  for (let n = 0; n < perType; n++) {
    const cascaded = n === 0;
    corpses.push({
      id: corpseId(n),
      title: `top thing ${n} mid thing ${n} bot thing ${n}`,
      date: day(n * 5),
      likes: n * 2,
      hidden: cascaded,
      hiddenBy: cascaded ? `section:${sectionId("mid", 0)}` : "",
      sections: { top: sectionId("top", n), mid: sectionId("mid", n), bot: sectionId("bot", n) },
    });
  }
  // hidden by hand, on its own
  corpses.push({
    id: corpseId(50),
    title: "hidden by hand",
    date: day(2),
    likes: 1,
    hidden: true,
    hiddenBy: "manual",
    sections: { top: sectionId("top", 1), mid: sectionId("mid", 1), bot: sectionId("bot", 1) },
  });
  // a section that is no longer in Firestore
  corpses.push({
    id: corpseId(51),
    title: "has a gap",
    date: day(4),
    likes: 0,
    hidden: false,
    hiddenBy: "",
    sections: { top: sectionId("top", 2), mid: GHOST, bot: sectionId("bot", 2) },
  });
  // a section whose drawing cannot be converted
  corpses.push({
    id: corpseId(52),
    title: "broken one",
    date: day(6),
    likes: 0,
    hidden: false,
    hiddenBy: "",
    sections: { top: sectionId("top", 3), mid: sectionId("mid", 3), bot: fid("Sbroken", 0) },
  });
  // nothing left of it
  corpses.push({
    id: corpseId(53),
    title: "all gone",
    date: day(8),
    likes: 0,
    hidden: false,
    hiddenBy: "",
    sections: { top: fid("GONE", 1), mid: fid("GONE", 2), bot: fid("GONE", 3) },
  });

  const adminActions: Archive.AdminAction[] = [
    {
      id: fid("A", 1),
      at: "2020-07-01T09:00:00.000Z",
      action: "hide",
      collection: "sections",
      ids: [sectionId("mid", 0)],
      cascaded: [corpseId(0)],
      detail: "",
      undoneBy: "",
      undoes: "",
    },
    {
      id: fid("A", 2),
      at: "2020-07-02T09:00:00.000Z",
      action: "hide",
      collection: "corpses",
      ids: [corpseId(50)],
      cascaded: [],
      detail: "",
      undoneBy: fid("A", 3),
      undoes: "",
    },
    {
      id: fid("A", 3),
      at: "2020-07-03T09:00:00.000Z",
      action: "unhide",
      collection: "corpses",
      ids: [corpseId(50)],
      cascaded: [],
      detail: "",
      undoneBy: "",
      undoes: fid("A", 2),
    },
    {
      id: fid("A", 4),
      at: "2020-07-04T09:00:00.000Z",
      action: "site-mode",
      collection: "",
      ids: [],
      cascaded: [],
      detail: "read-only",
      undoneBy: "",
      undoes: "",
    },
    {
      id: fid("A", 5),
      at: "2020-07-05T09:00:00.000Z",
      action: "delete",
      collection: "sections",
      ids: [GHOST],
      cascaded: [corpseId(51)],
      detail: "",
      undoneBy: "",
      undoes: "",
    },
  ];

  return {
    manifest: {
      kind: "ecc-firestore-export",
      schemaVersion: 1,
      exportedAt: "2026-12-12T09:00:00.000Z",
      projectId: "ecc-synthetic",
      databaseId: "(default)",
      counts: {
        sections: sections.length,
        corpses: corpses.length,
        adminActions: adminActions.length,
      },
    },
    sections,
    corpses,
    adminActions,
  };
}

/** The archive with more in it, as at cutover: the same items plus new ones, and a changed flag. */
export function withDelta(archive: Archive.Data): Archive.Data {
  const sections: Archive.Section[] = [
    ...archive.sections.map((section) =>
      // a like on the live site since the first export, and a section hidden since
      section.id === sectionId("top", 0)
        ? { ...section, likes: section.likes + 5 }
        : section.id === sectionId("bot", 1)
          ? { ...section, hidden: true, hiddenBy: "manual" }
          : section,
    ),
    {
      id: fid("Snew", 1),
      type: "top",
      title: "drawn after the rehearsal",
      artist: "Late",
      date: "2026-12-01T12:00:00.000Z",
      likes: 0,
      hidden: false,
      hiddenBy: "",
      drawing: legacyDrawing(9),
    },
  ];
  const corpses: Archive.Corpse[] = [
    ...archive.corpses,
    {
      id: fid("Cnew", 1),
      title: "new corpse",
      date: "2026-12-01T12:00:00.000Z",
      likes: 0,
      hidden: false,
      hiddenBy: "",
      sections: { top: fid("Snew", 1), mid: sectionId("mid", 1), bot: sectionId("bot", 1) },
    },
  ];
  return {
    manifest: {
      ...archive.manifest,
      exportedAt: "2026-12-20T09:00:00.000Z",
      counts: { ...archive.manifest.counts, sections: sections.length, corpses: corpses.length },
    },
    sections,
    corpses,
    adminActions: archive.adminActions,
  };
}
