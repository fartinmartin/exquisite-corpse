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
  const appActor = backend.as({ did: options.appDid as Did });
  const as = (did: string) => backend.as({ did: did as Did });

  async function sectionDetail(uri: string, includeHidden: boolean): Promise<SectionIndex | null> {
    return (await appActor.call("getSection", { uri, includeHidden })) as SectionIndex | null;
  }

  async function pickSibling(
    type: Collections.SectionType,
    excludeUri: string,
  ): Promise<SectionIndex | null> {
    return (await appActor.call("randomSibling", {
      type,
      excludeUri,
      includeHidden: false,
    })) as SectionIndex | null;
  }

  /** The shown siblings that still exist and are visible; the rest are picked at random. */
  async function shownSiblings(
    own: Collections.SectionType,
    siblings: Siblings,
  ): Promise<Partial<Record<Collections.SectionType, SectionIndex>> | SiblingSectionError> {
    const found: Partial<Record<Collections.SectionType, SectionIndex>> = {};
    for (const type of Collections.SECTION_TYPES) {
      const uri = siblings[type];
      if (type === own || uri === undefined) continue;
      const section = await sectionDetail(uri, false);
      if (section === null) continue;
      if (section.type !== type) return new SiblingSectionError({ uri });
      found[type] = section;
    }
    return found;
  }

  async function assemble(
    section: SectionIndex,
    shown: Partial<Record<Collections.SectionType, SectionIndex>> = {},
  ): Promise<CorpseIndex> {
    const refs: Partial<Record<Collections.SectionType, SectionIndex>> = {
      [section.type]: section,
    };
    for (const type of Collections.SECTION_TYPES) {
      if (type === section.type) continue;
      // With nothing drawn for a section yet, this drawing fills it too, as the
      // Firestore site did: the first draws still make a corpse.
      refs[type] = shown[type] ?? (await pickSibling(type, section.uri)) ?? section;
    }

    const top = refs.top!;
    const mid = refs.mid!;
    const bot = refs.bot!;

    return (await appActor.call("assembleCorpse", {
      title: mashupTitle([top.title, mid.title, bot.title], random),
      topUri: top.uri,
      topCid: top.cid,
      midUri: mid.uri,
      midCid: mid.cid,
      botUri: bot.uri,
      botCid: bot.cid,
    })) as CorpseIndex;
  }

  async function recordAction(
    adminDid: string,
    { action, collection, ids = [], cascaded = [], detail = "", undoes = "" }: AuditInput,
  ): Promise<void> {
    await as(adminDid).call("recordAudit", {
      action,
      collection: collection ?? "",
      idsJson: JSON.stringify(ids),
      cascadedJson: JSON.stringify(cascaded),
      detail,
      undoes,
    });
  }

  /** The section lands in the actor's repo, the corpse in the app's. */
  async function tryDraw(actorDid: string, input: DrawInput): Promise<Drawn | DrawError> {
    const { siblings = {}, ...drawing } = input;
    // Checked before saving, so a bad request leaves no orphan section.
    const shown = await shownSiblings(input.type, siblings);
    if (shown instanceof SiblingSectionError) return shown;
    const section = await as(actorDid)
      .call("saveSection", drawing)
      .then((value) => value as SectionIndex)
      .catch((cause: unknown) => {
        if (cause instanceof Functions.DrawingTooLargeError) return cause;
        throw cause;
      });
    if (section instanceof Functions.DrawingTooLargeError) return section;
    const corpse = await assemble(section, shown);
    return { section, corpse };
  }

  const Sections = {
    tryDraw,

    /** Throwing form for existing callers; the app uses `tryDraw` to handle input errors. */
    async draw(actorDid: string, input: DrawInput): Promise<Drawn> {
      const result = await tryDraw(actorDid, input);
      if (result instanceof Error) throw result;
      return result;
    },

    detail: (uri: string, includeHidden = false) => sectionDetail(uri, includeHidden),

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
      return (await appActor.call("listSections", {
        offset: input.offset ?? 0,
        limit: input.limit ?? 12,
        sort: input.sort ?? "date",
        type: input.type ?? "",
        did: input.did ?? "",
        artist: input.artist ?? "",
        includeHidden: input.includeHidden ?? false,
      })) as GalleryPageOf<SectionIndex>;
    },

    /**
     * Other visible sections by the same artist, most liked first. The appActor
     * repo holds every guest, so there the typed name tells them apart; an
     * unnamed one has no "others", as on the Firestore site.
     */
    async moreBy(section: SectionIndex, limit = 6): Promise<SectionIndex[]> {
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

    /** A random visible section of one type; L8 replaces the index scan. */
    async random(type: Collections.SectionType, excludeUri = ""): Promise<SectionIndex | null> {
      return (await appActor.call("randomSibling", {
        type,
        excludeUri,
        includeHidden: false,
      })) as SectionIndex | null;
    },
  };

  const Corpses = {
    async detail(uri: string, includeHidden = false): Promise<CorpseWithPanels | null> {
      return (await appActor.call("getCorpse", { uri, includeHidden })) as CorpseWithPanels | null;
    },

    async list(
      input: {
        offset?: number;
        limit?: number;
        sort?: Functions.Sort;
        includeHidden?: boolean;
      } = {},
    ): Promise<GalleryPageOf<CorpseIndex>> {
      return (await appActor.call("listCorpses", {
        offset: input.offset ?? 0,
        limit: input.limit ?? 12,
        sort: input.sort ?? "date",
        includeHidden: input.includeHidden ?? false,
      })) as GalleryPageOf<CorpseIndex>;
    },

    /** Any visible corpse but `excludeUri`. */
    async random(excludeUri = ""): Promise<CorpseIndex | null> {
      return (await appActor.call("randomCorpse", { excludeUri })) as CorpseIndex | null;
    },

    /**
     * Admin "make corpse": assemble around an existing section, always in the
     * app repo. A hidden section would show through a new corpse, so no.
     */
    async make(uri: string): Promise<CorpseIndex | null> {
      const section = await sectionDetail(uri, true);
      if (section === null || section.hidden) return null;
      return assemble(section);
    },

    /** Corpses that use this section, newest first. */
    async forSection(uri: string, includeHidden = false): Promise<CorpseIndex[]> {
      return (await appActor.call("corpsesForSection", { uri, includeHidden })) as CorpseIndex[];
    },
  };

  const Likes = {
    async state(subjectUri: string, liker: string): Promise<LikeState> {
      return (await appActor.call("likeState", { subjectUri, liker })) as LikeState;
    },

    /** D8: liking requires a signed-in DID; toggling is per artist. */
    async toggle(actorDid: string, subjectUri: string, subjectCid: string): Promise<LikeState> {
      const state = await this.state(subjectUri, actorDid);
      return (await as(actorDid).call(state.liked ? "unlike" : "like", {
        subjectUri,
        subjectCid,
      })) as LikeState;
    },
  };

  const Admin = {
    async summaries(): Promise<{
      sections: number;
      corpses: number;
      hidden: number;
      likes: number;
    }> {
      return (await appActor.call("summaries", {})) as {
        sections: number;
        corpses: number;
        hidden: number;
        likes: number;
      };
    },

    async hide(
      adminDid: string,
      collection: Collections.Collection,
      uri: string,
      undoes = "",
    ): Promise<string[]> {
      const result = (await as(adminDid).call("setHidden", {
        collection,
        uri,
        hidden: true,
        by: adminDid,
      })) as { changed: string[] };
      await recordAction(adminDid, {
        action: "hide",
        collection,
        ids: uri === "" ? [] : [uri],
        cascaded: result.changed,
        undoes,
      });
      return result.changed;
    },

    async unhide(
      adminDid: string,
      collection: Collections.Collection,
      uri: string,
      undoes = "",
    ): Promise<string[]> {
      const result = (await as(adminDid).call("setHidden", {
        collection,
        uri,
        hidden: false,
        by: adminDid,
      })) as { changed: string[] };
      await recordAction(adminDid, {
        action: "unhide",
        collection,
        ids: uri === "" ? [] : [uri],
        cascaded: result.changed,
        undoes,
      });
      return result.changed;
    },

    /** D4: the index row always goes; the app's record goes with it. */
    async remove(
      adminDid: string,
      collection: Collections.Collection,
      uri: string,
    ): Promise<boolean> {
      const result = (await appActor.call("removeItem", { collection, uri })) as {
        deleted: boolean;
        recordDeleted: boolean;
      };
      if (result.deleted)
        await recordAction(adminDid, { action: "delete", collection, ids: [uri] });
      return result.deleted;
    },

    /** D8: only the frozen legacy counts are cleared; like records are untouched. */
    async resetLegacyLikes(adminDid: string): Promise<number> {
      const result = (await as(adminDid).call("resetLegacyLikes", {})) as { updated: number };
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
      const sections = (await appActor.call("listSections", {
        offset: 0,
        limit: 100_000,
        sort: "date",
        type: "",
        did: "",
        artist: "",
        includeHidden: true,
      })) as GalleryPageOf<SectionIndex>;
      const corpses = (await appActor.call("listCorpses", {
        offset: 0,
        limit: 100_000,
        sort: "date",
        includeHidden: true,
      })) as GalleryPageOf<CorpseIndex>;
      const broken = (await appActor.call("integrity", {})) as {
        corpse: CorpseIndex;
        panels: Record<Collections.SectionType, { ref: { uri: string }; state: string }>;
      }[];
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
      return (await appActor.call("deletedUris", {})) as string[];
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
      return ((await appActor.call("ingestSection", input)) as { ingested: boolean }).ingested;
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
      return ((await appActor.call("ingestCorpse", input)) as { ingested: boolean }).ingested;
    },

    async ingestLike(input: {
      did: string;
      rkey: string;
      cid: string;
      subjectUri: string;
      subjectCid: string;
      createdAt: string;
    }): Promise<void> {
      await appActor.call("ingestLike", input);
    },

    /** Drop the DID's index rows in a record collection that a complete walk did not see. */
    async pruneUnseen(did: string, collection: string, seen: readonly string[]): Promise<string[]> {
      return (
        (await appActor.call("pruneUnseen", {
          did,
          collection,
          seenJson: JSON.stringify(seen),
        })) as { removed: string[] }
      ).removed;
    },

    /** DIDs that have written to their own repo through this site. */
    async artists(): Promise<string[]> {
      return (await appActor.call("knownArtists", {})) as string[];
    },

    recordAction,

    async audit(limit = 50): Promise<readonly AuditRow[]> {
      return (await appActor.call("recentAudit", { limit })) as readonly AuditRow[];
    },

    async auditEntry(id: string): Promise<AuditRow | null> {
      return (await appActor.call("getAudit", { id })) as AuditRow | null;
    },

    async markUndone(id: string, undoneBy: string): Promise<boolean> {
      return (await appActor.call("markAuditUndone", { id, undoneBy })) as boolean;
    },
  };

  /** Phase 8: the one-time import writes through these, always as the app. */
  const Import = {
    snapshot: async (): Promise<ImportSnapshot> =>
      (await appActor.call("importSnapshot", {})) as ImportSnapshot,

    section: async (input: ImportSectionInput): Promise<ImportWritten> =>
      (await appActor.call("importSection", input)) as ImportWritten,

    corpse: async (input: ImportCorpseInput): Promise<ImportWritten> =>
      (await appActor.call("importCorpse", input)) as ImportWritten,

    state: async (input: ImportItemState & { uri: string }): Promise<void> => {
      await appActor.call("importItemState", input);
    },

    audit: async (input: ImportAuditInput): Promise<boolean> =>
      (await appActor.call("importAudit", input)) as boolean,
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
