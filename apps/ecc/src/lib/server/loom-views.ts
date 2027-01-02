import type { CorpseIndex, CorpseWithPanels, SectionIndex } from "@ecc/lexicons";
import type {
  Corpse,
  CorpseWithSections,
  Section,
  SectionWithDrawing,
  SectionType,
} from "#lib/types.ts";
import { Collections } from "@ecc/core/server";
import { TYPES } from "#lib/corpse/types.ts";
import { APP_DID, resolveHandles, type Handles } from "#lib/server/loom.ts";

function sectionHref(handle: string, rkey: string): string {
  return `/@${handle}/${rkey}`;
}

const rkeyOf = Collections.rkeyOf;

export function sectionView(section: SectionIndex, handles: Handles): Section {
  // The DID works wherever a handle does (D9).
  const handle = handles.get(section.did) ?? section.did;
  return {
    id: section.rkey,
    type: section.type,
    title: section.title,
    artist: section.artist ?? "",
    ...(section.did === APP_DID ? {} : { handle }),
    date: section.createdAt,
    likes: section.likes ?? section.legacyLikes ?? 0,
    cid: section.cid,
    did: section.did,
    uri: section.uri,
    href: sectionHref(handle, section.rkey),
    featuredIn: [],
    hidden: section.hidden,
  };
}

export function sectionWithDrawing(section: SectionIndex, handles: Handles): SectionWithDrawing {
  return { ...sectionView(section, handles), drawing: section.drawing };
}

/** A corpse for listings. Panel keys come only from the detail shape. */
export function corpseView(corpse: CorpseIndex): Corpse {
  return {
    id: corpse.rkey,
    title: corpse.title,
    date: corpse.createdAt,
    likes: corpse.likes ?? corpse.legacyLikes ?? 0,
    cid: corpse.cid,
    did: corpse.did,
    uri: corpse.uri,
    href: `/corpse/${corpse.rkey}`,
    sections: {
      top: rkeyOf(corpse.refs?.top ?? ""),
      mid: rkeyOf(corpse.refs?.mid ?? ""),
      bot: rkeyOf(corpse.refs?.bot ?? ""),
    },
    panelKey: corpse.panelKey ?? "",
    hidden: corpse.hidden,
    ...(corpse.hiddenBy === undefined ? {} : { hiddenBy: corpse.hiddenBy }),
  };
}

export function corpseWithSections(corpse: CorpseWithPanels, handles: Handles): CorpseWithSections {
  const panels: CorpseWithSections["panels"] = {};
  const takenBack: SectionType[] = [];
  for (const type of TYPES) {
    const panel = corpse.panels[type];
    // A strongRef pins one version: a changed record is shown as taken back,
    // not as its new drawing (D4, pending the owner's default decision).
    if (panel.state === "present" && panel.section !== undefined) {
      panels[type] = sectionWithDrawing(panel.section, handles);
    } else {
      takenBack.push(type);
    }
  }
  return {
    id: corpse.rkey,
    title: corpse.title,
    date: corpse.createdAt,
    likes: corpse.legacyLikes ?? 0,
    cid: corpse.cid,
    did: corpse.did,
    uri: corpse.uri,
    href: `/corpse/${corpse.rkey}`,
    panelKey: corpse.panelKey ?? "",
    sections: {
      top: panelRkey(corpse.panels.top),
      mid: panelRkey(corpse.panels.mid),
      bot: panelRkey(corpse.panels.bot),
    },
    hidden: corpse.hidden,
    ...(corpse.hiddenBy === undefined ? {} : { hiddenBy: corpse.hiddenBy }),
    panels,
    takenBack,
  };
}

function panelRkey(panel: CorpseWithPanels["panels"][SectionType]): string {
  return panel.state === "missing" ? "" : (panel.section?.rkey ?? rkeyOf(panel.ref.uri));
}

/** The handles of a corpse's artists, whose sections link to `/@handle`. */
export function panelHandles(corpse: CorpseWithPanels): Promise<Handles> {
  return resolveHandles(
    Object.values(corpse.panels).flatMap((panel) => (panel.section ? [panel.section.did] : [])),
  );
}
