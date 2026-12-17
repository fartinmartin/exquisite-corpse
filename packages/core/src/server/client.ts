export * as Client from "./client.js";

import { createTaggedError } from "errore";
import type { Backend, Did } from "@loom-sdk/app";
import type {
  AuditAction,
  CorpseIndex,
  CorpseWithPanels,
  GalleryPageOf,
  LikeState,
  SectionIndex,
} from "@ecc/lexicons";
import { Collections } from "./collections.js";
import { Functions } from "./functions/index.js";
import type { Model } from "./model.js";

export type AuditRow = Model.AuditRow;
export { DrawingTooLargeError } from "./functions/index.js";

export interface Options {
  readonly appDid: string;
  readonly random?: () => number;
}

/** The section URIs the artist was shown while drawing. */
export type Siblings = Partial<Record<Collections.SectionType, string>>;

export interface DrawInput {
  type: Collections.SectionType;
  title: string;
  artist: string;
  drawingJson: string;
  siblings?: Siblings;
}

export interface Drawn {
  section: SectionIndex;
  corpse: CorpseIndex;
}

/** What `hide` and `unhide` act on; `undoes` names the audit entry being reversed. */
export interface HideTarget {
  readonly collection: Collections.Collection;
  readonly uri: string;
  readonly undoes?: string;
}

/** Whether a lookup may return a hidden item, as an admin's does. */
export interface DetailOptions {
  readonly includeHidden?: boolean;
}

/** What a gallery page asks for unless the caller says otherwise. */
const PAGE = { offset: 0, limit: 12, sort: "date", includeHidden: false } as const;

/** An input without its `undefined` fields, so a default is not overridden by a missing key. */
function defined<T extends object>(input: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

export interface AuditInput {
  action: AuditAction;
  collection?: Collections.Collection;
  ids?: readonly string[];
  cascaded?: readonly string[];
  detail?: string;
  undoes?: string;
}

export class SiblingSectionError extends createTaggedError({
  name: "SiblingSectionError",
  message: "the drawing's sibling $uri belongs to another section",
}) {}

export type DrawError = SiblingSectionError | Functions.DrawingTooLargeError;

/** One random word from each section title, the live site's corpse naming. */
function mashupTitle(titles: string[], random: () => number): string {
  const fallbacks = ["the", "strange", "corpse"];
  return titles
    .map((title, index) => {
      const words = title.trim().split(/\s+/).filter(Boolean);
      return words[Math.floor(random() * words.length)] ?? fallbacks[index]!;
    })
    .join(" ");
}

/** Namespaces over the loom functions, in this repo's style. */
export function create(
  backend: Backend<typeof Model.tables, Functions.Instance>,
  options: Options,
) {
  const random = options.random ?? Math.random;
  const as = (did: string) => backend.as({ did: did as Did }).client;
  const app = as(options.appDid);

  /** The shown siblings that still exist and are visible; the rest are picked at random. */
  async function shownSiblings(
    own: Collections.SectionType,
    siblings: Siblings,
  ): Promise<Partial<Record<Collections.SectionType, SectionIndex>> | SiblingSectionError> {
    const looked = await Promise.all(
      Collections.SECTION_TYPES.map(async (type) => {
        const uri = siblings[type];
        if (type === own || uri === undefined) return undefined;
        return { type, uri, section: await app.getSection({ uri, includeHidden: false }) };
      }),
    );
    const found: Partial<Record<Collections.SectionType, SectionIndex>> = {};
    for (const hit of looked) {
      if (hit === undefined || hit.section === null) continue;
      if (hit.section.type !== hit.type) return new SiblingSectionError({ uri: hit.uri });
      found[hit.type] = hit.section;
    }
    return found;
  }

  async function assemble(
    section: SectionIndex,
    { shown = {} }: { shown?: Partial<Record<Collections.SectionType, SectionIndex>> } = {},
  ): Promise<CorpseIndex> {
    const refs: Partial<Record<Collections.SectionType, SectionIndex>> = {
      [section.type]: section,
    };
    // With nothing drawn for a section yet, this drawing fills it too, as the
    // Firestore site did: the first draws still make a corpse.
    await Promise.all(
      Collections.SECTION_TYPES.filter((type) => type !== section.type).map(async (type) => {
        refs[type] =
          shown[type] ??
          (await app.randomSibling({ type, excludeUri: section.uri, includeHidden: false })) ??
          section;
      }),
    );

    const top = refs.top!;
    const mid = refs.mid!;
    const bot = refs.bot!;

    return app.assembleCorpse({
      title: mashupTitle([top.title, mid.title, bot.title], random),
      topUri: top.uri,
      topCid: top.cid,
      midUri: mid.uri,
      midCid: mid.cid,
      botUri: bot.uri,
      botCid: bot.cid,
    });
  }

  async function recordAction(
    adminDid: string,
    { action, collection, ids = [], cascaded = [], detail = "", undoes = "" }: AuditInput,
  ): Promise<void> {
    await as(adminDid).recordAudit({
      action,
      collection: collection ?? "",
      idsJson: JSON.stringify(ids),
      cascadedJson: JSON.stringify(cascaded),
      detail,
      undoes,
    });
  }

  async function setHidden(
    adminDid: string,
    {
      collection,
      uri,
      hidden,
      undoes,
    }: { collection: Collections.Collection; uri: string; hidden: boolean; undoes: string },
  ): Promise<string[]> {
    const result = await as(adminDid).setHidden({ collection, uri, hidden, by: adminDid });
    await recordAction(adminDid, {
      action: hidden ? "hide" : "unhide",
      collection,
      ids: uri === "" ? [] : [uri],
      cascaded: result.changed,
      undoes,
    });
    return result.changed;
  }

  /** The section lands in the actor's repo, the corpse in the app's. */
  async function tryDraw(actorDid: string, input: DrawInput): Promise<Drawn | DrawError> {
    const { siblings = {}, ...drawing } = input;
    // Checked before saving, so a bad request leaves no orphan section.
    const shown = await shownSiblings(input.type, siblings);
    if (shown instanceof SiblingSectionError) return shown;
    const section = await as(actorDid)
      .saveSection(drawing)
      .catch((cause: unknown) => {
        if (cause instanceof Functions.DrawingTooLargeError) return cause;
        throw cause;
      });
    if (section instanceof Functions.DrawingTooLargeError) return section;
    const corpse = await assemble(section, { shown });
    return { section, corpse };
  }

  const Sections = {
    tryDraw,

    detail: (uri: string, { includeHidden = false }: DetailOptions = {}) =>
      app.getSection({ uri, includeHidden }),

    async list(
      input: {
        offset?: number;
        limit?: number;
        sort?: Functions.Sort;
        type?: string;
        did?: string;
        artist?: string;
        includeHidden?: boolean;
      } = {},
    ): Promise<GalleryPageOf<SectionIndex>> {
      return app.listSections({ ...PAGE, type: "", did: "", artist: "", ...defined(input) });
    },

    /**
     * Other visible sections by the same artist, most liked first. The app
     * repo holds every guest, so there the typed name tells them apart; an
     * unnamed one has no "others", as on the Firestore site.
     */
    async moreBy(
      section: SectionIndex,
      { limit = 6 }: { limit?: number } = {},
    ): Promise<SectionIndex[]> {
      const guest = section.did === options.appDid;
      if (guest && !section.artist) return [];
      const page = await this.list({
        did: section.did,
        ...(guest ? { artist: section.artist } : {}),
        sort: "likes",
        limit: limit + 1,
      });
      return page.items.filter((item) => item.uri !== section.uri).slice(0, limit);
    },

    /** A random visible section of one type. */
    random: (
      type: Collections.SectionType,
      { excludeUri = "" }: { excludeUri?: string } = {},
    ): Promise<SectionIndex | null> =>
      app.randomSibling({ type, excludeUri, includeHidden: false }),
  };

  const Corpses = {
    detail: (
      uri: string,
      { includeHidden = false }: DetailOptions = {},
    ): Promise<CorpseWithPanels | null> => app.getCorpse({ uri, includeHidden }),

    async list(
      input: {
        offset?: number;
        limit?: number;
        sort?: Functions.Sort;
        includeHidden?: boolean;
      } = {},
    ): Promise<GalleryPageOf<CorpseIndex>> {
      return app.listCorpses({ ...PAGE, ...defined(input) });
    },

    /** Any visible corpse but `excludeUri`. */
    random: ({ excludeUri = "" }: { excludeUri?: string } = {}): Promise<CorpseIndex | null> =>
      app.randomCorpse({ excludeUri }),

    /**
     * Admin "make corpse": assemble around an existing section, always in the
     * app repo. A hidden section would show through a new corpse, so no.
     */
    async make(uri: string): Promise<CorpseIndex | null> {
      const section = await app.getSection({ uri, includeHidden: true });
      if (section === null || section.hidden) return null;
      return assemble(section);
    },

    /** Corpses that use this section, newest first. */
    forSection: (
      uri: string,
      { includeHidden = false }: DetailOptions = {},
    ): Promise<CorpseIndex[]> => app.corpsesForSection({ uri, includeHidden }),
  };

  const Likes = {
    async state(subjectUri: string, liker: string): Promise<LikeState> {
      return app.likeState({ subjectUri, liker });
    },

    /** D8: liking requires a signed-in DID; toggling is per artist. */
    async toggle(actorDid: string, subjectUri: string, subjectCid: string): Promise<LikeState> {
      const state = await this.state(subjectUri, actorDid);
      const actor = as(actorDid);
      return state.liked ? actor.unlike({ subjectUri }) : actor.like({ subjectUri, subjectCid });
    },
  };

  const Admin = {
    async summaries(): Promise<{
      sections: number;
      corpses: number;
      hidden: number;
      likes: number;
    }> {
      return app.summaries({});
    },

    hide: (adminDid: string, target: HideTarget) =>
      setHidden(adminDid, { undoes: "", ...target, hidden: true }),

    unhide: (adminDid: string, target: HideTarget) =>
      setHidden(adminDid, { undoes: "", ...target, hidden: false }),

    /** D4: the index row always goes; the app's record goes with it. */
    async remove(
      adminDid: string,
      collection: Collections.Collection,
      uri: string,
    ): Promise<boolean> {
      const result = await app.removeItem({ collection, uri });
      if (result.deleted)
        await recordAction(adminDid, { action: "delete", collection, ids: [uri] });
      return result.deleted;
    },

    /** D8: only the frozen legacy counts are cleared; like records are untouched. */
    async resetLegacyLikes(adminDid: string): Promise<number> {
      const result = await as(adminDid).resetLegacyLikes({});
      await recordAction(adminDid, { action: "reset-likes" });
      return result.updated;
    },

    /**
     * The data check: sections a corpse points at that are gone or changed, and
     * sections no corpse uses. (Section → corpse links are derived from the
     * corpses' own refs, so there is no second list that could drift.)
     */
    async dataCheck(): Promise<{
      sections: number;
      corpses: number;
      brokenPanels: {
        corpse: string;
        type: Collections.SectionType;
        section: string;
        problem: string;
      }[];
      unused: string[];
    }> {
      const sections = await app.listSections({
        offset: 0,
        limit: 100_000,
        sort: "date",
        type: "",
        did: "",
        artist: "",
        includeHidden: true,
      });
      const corpses = await app.listCorpses({
        offset: 0,
        limit: 100_000,
        sort: "date",
        includeHidden: true,
      });
      const broken = await app.integrity({});
      const used = new Set(corpses.items.flatMap((corpse) => Object.values(corpse.refs ?? {})));
      return {
        sections: sections.items.length,
        corpses: corpses.items.length,
        brokenPanels: broken.flatMap(({ corpse, panels }) =>
          Collections.SECTION_TYPES.filter((type) => panels[type].state !== "present").map(
            (type) => ({
              corpse: corpse.uri,
              type,
              section: panels[type].ref.uri,
              problem: panels[type].state,
            }),
          ),
        ),
        unused: sections.items
          .filter((section) => !used.has(section.uri))
          .map((section) => section.uri),
      };
    },

    /** Records an admin deleted from the index but not from their owner's repo. */
    async deleted(): Promise<string[]> {
      return app.deletedUris({});
    },

    /** Phase 6: put a repo record's section in the index, unless an admin deleted it. */
    async ingestSection(input: {
      did: string;
      rkey: string;
      cid: string;
      type: Collections.SectionType;
      title: string;
      artist: string;
      drawingJson: string;
      createdAt: string;
    }): Promise<boolean> {
      return (await app.ingestSection(input)).ingested;
    },

    async ingestCorpse(input: {
      did: string;
      rkey: string;
      cid: string;
      title: string;
      createdAt: string;
      topUri: string;
      topCid: string;
      midUri: string;
      midCid: string;
      botUri: string;
      botCid: string;
    }): Promise<boolean> {
      return (await app.ingestCorpse(input)).ingested;
    },

    async ingestLike(input: {
      did: string;
      rkey: string;
      cid: string;
      subjectUri: string;
      subjectCid: string;
      createdAt: string;
    }): Promise<boolean> {
      return (await app.ingestLike(input)).ingested;
    },

    /** Drop the DID's index rows in a record collection that a complete walk did not see. */
    async pruneUnseen(did: string, collection: string, seen: readonly string[]): Promise<string[]> {
      return (await app.pruneUnseen({ did, collection, seen })).removed;
    },

    /** DIDs that have written to their own repo through this site. */
    async artists(): Promise<string[]> {
      return app.knownArtists({});
    },

    recordAction,

    async audit(limit = 50): Promise<readonly AuditRow[]> {
      return app.recentAudit({ limit });
    },

    async auditEntry(id: string): Promise<AuditRow | null> {
      return app.getAudit({ id });
    },

    async markUndone(id: string, undoneBy: string): Promise<boolean> {
      return app.markAuditUndone({ id, undoneBy });
    },
  };

  /** Phase 8: the one-time import writes through these, always as the app. */
  const Import = {
    snapshot: async (): Promise<ImportSnapshot> => app.importSnapshot({}),

    section: async (input: ImportSectionInput): Promise<ImportWritten> => app.importSection(input),

    corpse: async (input: ImportCorpseInput): Promise<ImportWritten> => app.importCorpse(input),

    state: async (input: ImportItemState & { uri: string }): Promise<void> => {
      await app.importItemState(input);
    },

    audit: async (input: ImportAuditInput): Promise<boolean> => app.importAudit(input),
  };

  return { Sections, Corpses, Likes, Admin, Import };
}

/** The app-only state of an imported record. */
export interface ImportItemState {
  readonly hidden: boolean;
  readonly hiddenBy: string;
  readonly legacyLikes: number;
}

export interface ImportSectionInput extends ImportItemState {
  readonly rkey: string;
  readonly type: string;
  readonly title: string;
  readonly artist: string;
  /** Canonical JSON (`JSON.stringify` of the parsed drawing). */
  readonly drawingJson: string;
  readonly createdAt: string;
}

export interface ImportCorpseInput extends ImportItemState {
  readonly rkey: string;
  readonly title: string;
  readonly createdAt: string;
  readonly topUri: string;
  readonly topCid: string;
  readonly midUri: string;
  readonly midCid: string;
  readonly botUri: string;
  readonly botCid: string;
}

export interface ImportAuditInput {
  readonly id: string;
  readonly did: string;
  readonly at: string;
  readonly action: string;
  readonly collection: string;
  readonly idsJson: string;
  readonly cascadedJson: string;
  readonly detail: string;
  readonly undoneBy: string;
  readonly undoes: string;
}

export interface ImportWritten {
  readonly uri: string;
  readonly cid: string;
  readonly created: boolean;
}

export interface ImportSnapshot {
  readonly sections: readonly { uri: string; cid: string }[];
  readonly corpses: readonly { uri: string; cid: string }[];
  readonly states: readonly (ImportItemState & { uri: string })[];
  readonly audit: readonly AuditRow[];
  readonly likes: number;
}

export type Instance = ReturnType<typeof create>;
