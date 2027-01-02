import { asId, ValidationError, v } from "@loom-sdk/app";
import type { CorpseIndex, CorpseWithPanels } from "@ecc/lexicons";
import { Collections } from "../collections.js";
import { Model } from "../model.js";
import { loadState, loadStates, NO_STATE, saveState, stateOf } from "./item-state.js";
import { corpsesUsing, panelRows, toCorpse, withPanels } from "./views.js";

export function moderation(appDid: string, now: () => string) {
  /** `changed` is what the cascade touched, not the item itself. */
  const setHidden = Model.app.mutation({
    input: { collection: v.string(), uri: v.string(), hidden: v.boolean(), by: v.string() },
    handler: async (ctx, input): Promise<{ changed: string[] }> => {
      const collection = checkCollection(input.collection);
      const changed: string[] = [];
      const hide = (hidden: boolean, by: string) => ({ hidden, hiddenBy: hidden ? by : "" });
      if (collection === "corpses") {
        const row = await ctx.db.corpses.where({ uri: input.uri }).first();
        if (row === undefined) return { changed };
        await saveState(ctx, row.uri, hide(input.hidden, input.by));
        return { changed };
      }

      const row = await ctx.db.sections.where({ uri: input.uri }).first();
      if (row === undefined) return { changed };
      await saveState(ctx, row.uri, hide(input.hidden, input.by));

      const cause = `section:${input.uri}`;
      for (const corpse of await corpsesUsing(ctx, input.uri)) {
        const state = await loadState(ctx, corpse.uri);
        if (input.hidden) {
          if (state.hidden) continue;
          await saveState(ctx, corpse.uri, { hidden: true, hiddenBy: cause });
          changed.push(corpse.uri);
        } else if (state.hiddenBy === cause) {
          await saveState(ctx, corpse.uri, hide(false, ""));
          changed.push(corpse.uri);
        }
      }
      return { changed };
    },
  });

  /** D4: delete the index row, and the repo record only when it is the app's. */
  const removeItem = Model.app.mutation({
    input: { collection: v.string(), uri: v.string() },
    handler: async (ctx, input): Promise<{ deleted: boolean; recordDeleted: boolean }> => {
      const collection = checkCollection(input.collection);

      const nsid =
        collection === "sections" ? Collections.SECTION_COLLECTION : Collections.CORPSE_COLLECTION;
      const table =
        collection === "sections"
          ? {
              find: (uri: string) => ctx.db.sections.where({ uri }).first(),
              remove: (id: string) => ctx.db.sections.delete(asId<"sections">(id)),
            }
          : {
              find: (uri: string) => ctx.db.corpses.where({ uri }).first(),
              remove: (id: string) => ctx.db.corpses.delete(asId<"corpses">(id)),
            };

      const removeRecord = async (did: string, rkey: string): Promise<boolean> => {
        if (did !== appDid) return false;
        const actor = await ctx.auth.requireActor();
        await ctx.atproto.publish({
          kind: "repo",
          repo: actor.did,
          collection: nsid,
          rkey,
          operation: "delete",
          record: { $type: nsid },
        });
        return true;
      };

      /** The record is still in its owner's repo: remember, so a rebuild doesn't bring the row back. */
      const remember = async (
        row: { uri: string; did: `did:${string}` },
        { recordDeleted }: { recordDeleted: boolean },
      ) => {
        if (recordDeleted) return;
        const actor = await ctx.auth.requireActor();
        await ctx.db.deletions.insert({
          uri: row.uri,
          collection,
          did: row.did,
          at: now(),
          by: actor.did,
        });
      };

      const row = await table.find(input.uri);
      if (row === undefined) return { deleted: false, recordDeleted: false };
      const recordDeleted = await removeRecord(row.did, row.rkey);
      await remember(row, { recordDeleted });
      await table.remove(row.id);
      await saveState(ctx, row.uri, NO_STATE);
      return { deleted: true, recordDeleted };
    },
  });

  const recordAudit = Model.app.mutation({
    input: {
      action: v.string(),
      collection: v.string(),
      idsJson: v.string(),
      cascadedJson: v.string(),
      detail: v.string(),
      undoes: v.string(),
    },
    handler: async (ctx, input): Promise<Model.AuditRow> => {
      const actor = await ctx.auth.requireActor();
      return ctx.db.auditActions.insert({
        did: actor.did,
        at: now(),
        action: input.action,
        collection: input.collection,
        idsJson: input.idsJson,
        cascadedJson: input.cascadedJson,
        detail: input.detail,
        undoneBy: "",
        undoes: input.undoes,
      });
    },
  });

  const getAudit = Model.app.query({
    input: { id: v.string() },
    handler: async (ctx, input): Promise<Model.AuditRow | null> =>
      (await ctx.db.auditActions.get(asId<"auditActions">(input.id))) ?? null,
  });

  const markAuditUndone = Model.app.mutation({
    input: { id: v.string(), undoneBy: v.string() },
    handler: async (ctx, input): Promise<boolean> => {
      const row = await ctx.db.auditActions.get(asId<"auditActions">(input.id));
      if (row === undefined) return false;
      await ctx.db.auditActions.update(row.id, { undoneBy: input.undoneBy });
      return true;
    },
  });

  const recentAudit = Model.app.query({
    input: { limit: v.number() },
    handler: async (ctx, input): Promise<readonly Model.AuditRow[]> =>
      ctx.db.auditActions
        .query({ orderBy: { by: "at", direction: "desc" }, limit: input.limit })
        .collect(),
  });

  const summaries = Model.app.query({
    input: {},
    handler: async (ctx) => {
      const [states, sectionRows, corpseRows, likes] = await Promise.all([
        loadStates(ctx),
        ctx.db.sections.where({}).collect(),
        ctx.db.corpses.where({}).collect(),
        ctx.db.likes.where({}).count(),
      ]);
      // State rows of a record no longer in the index (pruned) do not count.
      const rows = [...sectionRows, ...corpseRows].map((row) => stateOf(states, row.uri));
      const hidden = rows.filter((state) => state.hidden).length;
      const legacy = rows.reduce((total, state) => total + state.legacyLikes, 0);
      return {
        sections: sectionRows.length,
        corpses: corpseRows.length,
        hidden,
        likes: legacy + likes,
      };
    },
  });

  /**
   * D8: "reset likes" only clears the frozen Firestore-era counts. Real likes
   * are records in other repos and are never deleted by an admin action.
   */
  const resetLegacyLikes = Model.app.mutation({
    input: {},
    handler: async (ctx): Promise<{ updated: number }> => {
      let updated = 0;
      const states = await loadStates(ctx);
      for (const row of states.values()) {
        if (row.legacyLikes === 0) continue;
        await saveState(ctx, row.uri, { legacyLikes: 0 }, { states });
        updated += 1;
      }
      return { updated };
    },
  });

  const integrity = Model.app.query({
    input: {},
    handler: async (ctx) => {
      const [corpses, sections, states] = await Promise.all([
        ctx.db.corpses.query({ where: {} }).collect(),
        ctx.db.sections.query({ where: {} }).collect(),
        loadStates(ctx),
      ]);
      const found = new Map(
        sections.map((row) => [row.uri, { row, state: stateOf(states, row.uri) }]),
      );
      const broken: { corpse: CorpseIndex; panels: CorpseWithPanels["panels"] }[] = [];
      for (const row of corpses) {
        const checked = withPanels(row, stateOf(states, row.uri), {
          find: (uri) => found.get(uri),
          includeHidden: true,
        });
        if (Collections.SECTION_TYPES.some((type) => checked.panels[type].state !== "present")) {
          broken.push({ corpse: toCorpse(row, stateOf(states, row.uri)), panels: checked.panels });
        }
      }
      return broken;
    },
  });

  return {
    setHidden,
    removeItem,
    recordAudit,
    getAudit,
    markAuditUndone,
    recentAudit,
    summaries,
    resetLegacyLikes,
    integrity,
  };
}

function checkCollection(value: string): Collections.Collection {
  if (!Collections.isCollection(value))
    throw new ValidationError({ message: `unknown collection: ${value}` });
  return value;
}
