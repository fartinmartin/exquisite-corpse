import type { DrawingData } from "@ecc/lexicons";

/** App-facing shapes. The loom index is the source; these keep the UI stable. */

export type SectionType = "top" | "mid" | "bot";
export type Collection = "sections" | "corpses";

export interface Section {
  id: string;
  type: SectionType;
  title: string;
  artist: string;
  /** A signed-in artist's atproto handle (or DID, if it doesn't resolve); absent for guests in the app repo. */
  handle?: string;
  date: string;
  likes: number;
  /** The record CID: thumbs and OG images are keyed on it. */
  cid: string;
  did: string;
  uri: string;
  href: string;
  featuredIn: string[];
  hidden: boolean;
}

export interface SectionWithDrawing extends Section {
  drawing: DrawingData;
}

export interface Corpse {
  id: string;
  title: string;
  date: string;
  likes: number;
  cid: string;
  did: string;
  uri: string;
  href: string;
  sections: Record<SectionType, string>;
  /** Changes when any section stops (or starts) showing; keys image URLs. */
  panelKey: string;
  hidden: boolean;
  hiddenBy?: string;
}

export interface CorpseWithSections extends Corpse {
  panels: Partial<Record<SectionType, SectionWithDrawing>>;
  /** Sections whose section is gone or changed since the record was pinned (D4). */
  takenBack: SectionType[];
}

export interface SectionDetail {
  section: SectionWithDrawing;
  featuredIn: Corpse[];
  moreBy: Section[];
}

export interface LikeState {
  likes: number;
  liked: boolean;
}

export interface GalleryPage<T> {
  items: T[];
  page: number;
  hasMore: boolean;
}
