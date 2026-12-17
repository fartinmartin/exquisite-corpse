export * as Collections from "./collections.js";

import { SectionTypeSchema, type SectionType } from "@ecc/lexicons";

export type { SectionType };

export const SECTION_COLLECTION = "club.exquisitecorpse.section";
export const CORPSE_COLLECTION = "club.exquisitecorpse.corpse";
export const LIKE_COLLECTION = "club.exquisitecorpse.like";

export const SECTION_TYPES: readonly SectionType[] = SectionTypeSchema.options;

export const COLLECTIONS = ["sections", "corpses"] as const;
export type Collection = (typeof COLLECTIONS)[number];

export function isSectionType(value: string): value is SectionType {
  return SectionTypeSchema.options.some((type) => type === value);
}

export function isCollection(value: string): value is Collection {
  return (COLLECTIONS as readonly string[]).includes(value);
}

/** `at://did/collection/rkey`. */
export function uri(did: string, collection: string, rkey: string): string {
  return `at://${did}/${collection}/${rkey}`;
}

/** The record key, the last segment of an AT-URI. */
export function rkeyOf(recordUri: string): string {
  return recordUri.split("/").at(-1) ?? "";
}

/** The repo DID, the authority of an AT-URI. */
export function didOf(recordUri: string): string {
  return recordUri.split("/")[2] ?? "";
}
