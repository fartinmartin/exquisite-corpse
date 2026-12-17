import { asId } from "@loom-sdk/app";
import type { Model } from "../model.js";
import type { Context } from "./types.js";

/**
 * What only this app knows about a record (the `itemState` table): hidden,
 * who hid it, and the frozen legacy like count. No row means the defaults.
 */
export interface ItemState {
  readonly hidden: boolean;
  readonly hiddenBy: string;
  readonly legacyLikes: number;
}

export const NO_STATE: ItemState = { hidden: false, hiddenBy: "", legacyLikes: 0 };

export type States = ReadonlyMap<string, Model.ItemStateRow>;

export const stateOf = (states: States, uri: string): ItemState => states.get(uri) ?? NO_STATE;

/** Every `itemState` row, by uri. Rows exist only for hidden or legacy-liked items, so this is small. */
export async function loadStates(ctx: Context): Promise<States> {
  return new Map((await ctx.db.itemState.where({}).collect()).map((row) => [row.uri, row]));
}

export async function loadState(ctx: Context, uri: string): Promise<ItemState> {
  return (await ctx.db.itemState.get(asId<"itemState">(uri))) ?? NO_STATE;
}

/** Upserts a uri's state; a state back at the defaults deletes its row. */
export async function saveState(
  ctx: Context,
  uri: string,
  patch: Partial<ItemState>,
  { states }: { states?: States } = {},
): Promise<void> {
  const id = asId<"itemState">(uri);
  // `states` is a map the caller already loaded, which saves a read per row.
  const existing = states === undefined ? await ctx.db.itemState.get(id) : states.get(uri);
  const next = { ...(existing ?? NO_STATE), ...patch };
  const isDefault = !next.hidden && next.hiddenBy === "" && next.legacyLikes === 0;
  if (isDefault) {
    if (existing !== undefined) await ctx.db.itemState.delete(id);
    return;
  }
  const fields = { hidden: next.hidden, hiddenBy: next.hiddenBy, legacyLikes: next.legacyLikes };
  if (existing === undefined) await ctx.db.itemState.insert({ id, uri, ...fields });
  else await ctx.db.itemState.update(id, fields);
}
