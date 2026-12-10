export const SECTION_COLLECTION = "club.exquisitecorpse.section";
export const CORPSE_COLLECTION = "club.exquisitecorpse.corpse";
export const LIKE_COLLECTION = "club.exquisitecorpse.like";

export const SECTION_TYPES = ["top", "mid", "bot"] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export const COLLECTIONS = ["sections", "corpses"] as const;
export type Collection = (typeof COLLECTIONS)[number];

export function isSectionType(value: string): value is SectionType {
  return (SECTION_TYPES as readonly string[]).includes(value);
}

export function isCollection(value: string): value is Collection {
  return (COLLECTIONS as readonly string[]).includes(value);
}
