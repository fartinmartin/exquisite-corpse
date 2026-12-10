import type { Backend, Did } from "@loom-sdk/app";
import type { CorpseIndex, CorpseWithPanels, GalleryPageOf, LikeState, SectionIndex } from "@ecc/lexicons";
import { SECTION_TYPES, type Collection, type SectionType } from "./constants.js";
import type { EccFunctions } from "./functions.js";
import type { AuditRow, tables } from "./model.js";

export interface ClientOptions {
  readonly clubDid: string;
  readonly random?: () => number;
}

const WORDS = ["lumpy", "quiet", "crooked", "shy", "bright", "tall", "soft", "odd"];
const NOUNS = ["creature", "fellow", "beast", "friend"];

/** Namespaces over the loom functions, in this repo's style. */
export function createClient(backend: Backend<typeof tables, EccFunctions>, options: ClientOptions) {
  const random = options.random ?? Math.random;
  const club = backend.as({ did: options.clubDid as Did });
  const as = (did: string) => backend.as({ did: did as Did });

  async function sectionDetail(uri: string, includeHidden: boolean): Promise<SectionIndex | null> {
    return (await club.call("getSection", { uri, includeHidden })) as SectionIndex | null;
  }

  async function pickSibling(type: SectionType, excludeUri: string): Promise<SectionIndex | null> {
    return (await club.call("randomSibling", {
      type,
      excludeUri,
      includeHidden: false,
    })) as SectionIndex | null;
  }

  async function assemble(section: SectionIndex): Promise<CorpseIndex | null> {
    const refs: Partial<Record<SectionType, SectionIndex>> = { [section.type]: section };
    for (const type of SECTION_TYPES) {
      if (type === section.type) continue;
      const sibling = await pickSibling(type, section.uri);
      if (sibling === null) return null;
      refs[type] = sibling;
    }

    const top = refs.top!;
    const mid = refs.mid!;
    const bot = refs.bot!;
    const word = WORDS[Math.floor(random() * WORDS.length)]!;
    const noun = NOUNS[Math.floor(random() * NOUNS.length)]!;

    return (await club.call("assembleCorpse", {
      title: `${word} ${noun}`,
      topUri: top.uri,
      topCid: top.cid,
      midUri: mid.uri,
      midCid: mid.cid,
      botUri: bot.uri,
      botCid: bot.cid,
    })) as CorpseIndex;
  }

  async function audit(
    adminDid: string,
    action: string,
    collection: string,
    uri: string,
    cascaded: string[],
    undoes = "",
  ): Promise<void> {
    await as(adminDid).call("recordAudit", {
      action,
      collection,
      idsJson: JSON.stringify(uri === "" ? [] : [uri]),
      cascadedJson: JSON.stringify(cascaded),
      detail: "",
      undoes,
    });
  }

  const Sections = {
    /** Draw as `actorDid`: the section lands in that repo, the corpse in the club's. */
    async draw(
      actorDid: string,
      input: { type: SectionType; title: string; artist: string; drawingJson: string },
    ): Promise<{ section: SectionIndex; corpse: CorpseIndex | null }> {
      const section = (await as(actorDid).call("saveSection", input)) as SectionIndex;
      const corpse = await assemble(section);
      return { section, corpse };
    },

    detail: (uri: string, includeHidden = false) => sectionDetail(uri, includeHidden),

    async list(
      input: { offset?: number; limit?: number; type?: string; did?: string; includeHidden?: boolean } = {},
    ): Promise<GalleryPageOf<SectionIndex>> {
      return (await club.call("listSections", {
        offset: input.offset ?? 0,
        limit: input.limit ?? 12,
        type: input.type ?? "",
        did: input.did ?? "",
        includeHidden: input.includeHidden ?? false,
      })) as GalleryPageOf<SectionIndex>;
    },

    /** A random visible section of one third; L8 replaces the index scan. */
    async random(type: SectionType, excludeUri = ""): Promise<SectionIndex | null> {
      return (await club.call("randomSibling", { type, excludeUri, includeHidden: false })) as SectionIndex | null;
    },
  };

  const Corpses = {
    async detail(uri: string, includeHidden = false): Promise<CorpseWithPanels | null> {
      return (await club.call("getCorpse", { uri, includeHidden })) as CorpseWithPanels | null;
    },

    async list(
      input: { offset?: number; limit?: number; includeHidden?: boolean } = {},
    ): Promise<GalleryPageOf<CorpseIndex>> {
      return (await club.call("listCorpses", {
        offset: input.offset ?? 0,
        limit: input.limit ?? 12,
        includeHidden: input.includeHidden ?? false,
      })) as GalleryPageOf<CorpseIndex>;
    },

    /** Admin "make corpse": assemble around an existing section, always in the club repo. */
    async make(uri: string): Promise<CorpseIndex | null> {
      const section = await sectionDetail(uri, true);
      if (section === null) return null;
      return assemble(section);
    },

    /** Visible corpses that use this section, newest first. */
    async forSection(uri: string): Promise<CorpseIndex[]> {
      return (await club.call("corpsesForSection", { uri, includeHidden: false })) as CorpseIndex[];
    },
  };

  const Likes = {
    async state(subjectUri: string, liker: string): Promise<LikeState> {
      return (await club.call("likeState", { subjectUri, liker })) as LikeState;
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
    async summaries(): Promise<{ sections: number; corpses: number; hidden: number; hearts: number }> {
      return (await club.call("summaries", {})) as {
        sections: number;
        corpses: number;
        hidden: number;
        hearts: number;
      };
    },

    async hide(adminDid: string, collection: Collection, uri: string, undoes = ""): Promise<string[]> {
      const result = (await as(adminDid).call("setHidden", {
        collection,
        uri,
        hidden: true,
        by: adminDid,
      })) as { changed: string[] };
      await audit(adminDid, "hide", collection, uri, result.changed, undoes);
      return result.changed;
    },

    async unhide(adminDid: string, collection: Collection, uri: string, undoes = ""): Promise<string[]> {
      const result = (await as(adminDid).call("setHidden", {
        collection,
        uri,
        hidden: false,
        by: adminDid,
      })) as { changed: string[] };
      await audit(adminDid, "unhide", collection, uri, result.changed, undoes);
      return result.changed;
    },

    /** D4: the index row always goes; the club's record goes with it. */
    async remove(adminDid: string, collection: Collection, uri: string): Promise<boolean> {
      const result = (await club.call("removeItem", { collection, uri })) as {
        deleted: boolean;
        recordDeleted: boolean;
      };
      if (result.deleted) await audit(adminDid, "delete", collection, uri, []);
      return result.deleted;
    },

    /** D8: only the frozen legacy counts are cleared; like records are untouched. */
    async resetLegacyLikes(adminDid: string): Promise<number> {
      const result = (await as(adminDid).call("resetLegacyLikes", {})) as { updated: number };
      await audit(adminDid, "reset-likes", "", "", []);
      return result.updated;
    },

    async integrity(): Promise<unknown> {
      return club.call("integrity", {});
    },

    async audit(limit = 50): Promise<readonly AuditRow[]> {
      return (await club.call("recentAudit", { limit })) as readonly AuditRow[];
    },

    async auditEntry(id: string): Promise<AuditRow | null> {
      return (await club.call("getAudit", { id })) as AuditRow | null;
    },

    async markUndone(id: string, undoneBy: string): Promise<boolean> {
      return (await club.call("markAuditUndone", { id, undoneBy })) as boolean;
    },
  };

  return { Sections, Corpses, Likes, Admin };
}

export type LoomClient = ReturnType<typeof createClient>;
