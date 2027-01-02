import { hash, prng } from "./folds.ts";

/**
 * What the back of the paper looks like while a corpse is folded. All are
 * pure CSS from the original palette, kept low-contrast: texture, not
 * decoration. Styles live in fold.svelte under `[data-back]`.
 */
export const BACKS = [
  { id: "plain", label: "plain" },
  { id: "bleed", label: "ink bleed-through" },
  { id: "dots", label: "sky dots" },
  { id: "graph", label: "graph paper" },
  { id: "ruled", label: "ruled notebook" },
  { id: "envelope", label: "security envelope" },
  { id: "stamp", label: "no peeking stamp" },
  { id: "scuffs", label: "pencil scuffs" },
] as const;

export type BackId = (typeof BACKS)[number]["id"];

/** A stable back for a corpse, so a page looks the same on every load. */
export function backFor(
  id: string,
  { allowed = BACKS.map((back) => back.id) }: { allowed?: readonly BackId[] } = {},
): BackId {
  return allowed[Math.floor(prng(hash(`back:${id}`))() * allowed.length)] ?? "plain";
}

export function backLabel(id: BackId): string {
  return BACKS.find((back) => back.id === id)?.label ?? id;
}
