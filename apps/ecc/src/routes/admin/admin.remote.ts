import { command, getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";
import type { AuditRow } from "@ecc/loom";
import type { AuditAction } from "@ecc/lexicons";
import { requireAdmin } from "#lib/server/admin.ts";
import { getSiteState, setSiteState } from "#lib/server/site-mode.ts";
import { forgetThumbs } from "#lib/server/thumbs.ts";
import { getLoom, warmHandles } from "#lib/server/loom.ts";
import { corpseView, sectionView } from "#lib/server/loom-views.ts";
import type { Corpse, Section, SectionType } from "#lib/types.ts";

/**
 * Every admin query and command. Each one first checks that the request's
 * session is an allowlisted admin (`ECC_ADMIN_DIDS`, D10); the audit log records
 * that DID.
 */

const TYPES: SectionType[] = ["top", "mid", "bot"];
const rkeyOf = (uri: string): string => uri.split("/").at(-1) ?? "";
const didOf = (uri: string): string => uri.split("/")[2] ?? "";
const corpseTarget = (uri: string) => ({
  collection: "corpses" as const,
  id: rkeyOf(uri),
  did: didOf(uri),
});

async function context() {
  const event = getRequestEvent();
  const did = await requireAdmin(event.cookies);
  return { event, did };
}

function fail(cause: unknown): never {
  error(500, cause instanceof Error ? cause.message : "request failed");
}

async function allSections(includeHidden = true): Promise<Section[]> {
  const { client } = await getLoom();
  const page = await client.Sections.list({ limit: 1000, includeHidden });
  await warmHandles(page.items.map((item) => item.did));
  return page.items.map(sectionView);
}

async function allCorpses(includeHidden = true): Promise<Corpse[]> {
  const { client } = await getLoom();
  const page = await client.Corpses.list({ limit: 1000, includeHidden });
  return page.items.map(corpseView);
}

async function findSection(id: string): Promise<Section | undefined> {
  return (await allSections(true)).find((item) => item.id === id);
}

async function findCorpse(id: string): Promise<Corpse | undefined> {
  return (await allCorpses(true)).find((item) => item.id === id);
}

async function uriFor(collection: "sections" | "corpses", id: string): Promise<string> {
  const item = collection === "sections" ? await findSection(id) : await findCorpse(id);
  if (item === undefined) error(404, `${collection}/${id} not found`);
  return item.uri;
}

function auditView(row: AuditRow) {
  const ids: string[] = JSON.parse(row.idsJson) as string[];
  const cascaded: string[] = JSON.parse(row.cascadedJson) as string[];
  const undoable =
    (row.action === "hide" || row.action === "unhide") && row.undoneBy === "" && row.undoes === "";
  return {
    id: row.id,
    at: row.at,
    /** The admin's DID: who did it. */
    by: row.did,
    action: row.action as AuditAction,
    collection: row.collection === "" ? undefined : (row.collection as "sections" | "corpses"),
    ids: ids.map(rkeyOf),
    cascaded: cascaded.map(rkeyOf),
    detail: row.detail === "" ? undefined : row.detail,
    undoneBy: row.undoneBy === "" ? undefined : row.undoneBy,
    undoes: row.undoes === "" ? undefined : row.undoes,
    undoable,
  };
}

/* ---------------------------------------------------------------- browse */

/** Every section and corpse (hidden included) for browse/search; filtered client-side. */
export const summaries = query(async () => {
  await context();
  const [sections, corpses] = await Promise.all([allSections(), allCorpses()]);
  for (const section of sections) {
    section.featuredIn = corpses
      .filter((corpse) => Object.values(corpse.sections).includes(section.id))
      .map((corpse) => corpse.id);
  }
  return { sections, corpses };
});

const HideInput = v.object({
  collection: v.picklist(["sections", "corpses"]),
  ids: v.pipe(v.array(v.string()), v.minLength(1), v.maxLength(100)),
  hidden: v.boolean(),
});

async function applyHidden(
  admin: string,
  { collection, ids, hidden }: v.InferOutput<typeof HideInput>,
  undoes = "",
): Promise<string[]> {
  const { client } = await getLoom();
  const cascaded: string[] = [];
  const targets: Parameters<typeof forgetThumbs>[0] = [];
  for (const id of ids) {
    const uri = await uriFor(collection, id);
    targets.push({ collection, id, did: didOf(uri) });
    const changed = hidden
      ? await client.Admin.hide(admin, collection, uri, undoes)
      : await client.Admin.unhide(admin, collection, uri, undoes);
    cascaded.push(...changed);
  }

  if (hidden) {
    await forgetThumbs([...targets, ...cascaded.map(corpseTarget)]);
  }

  await summaries().refresh();
  return cascaded.map(rkeyOf);
}

/**
 * Hides or unhides one or more items (hiding a section also hides its corpses).
 * Hiding clears their thumbs from Blobs and the CDN; pages drop them within
 * about a minute as their cache refreshes.
 */
export const setHidden = command(HideInput, async (input) => {
  const { did } = await context();
  const cascaded = await applyHidden(did, input);
  await recentActions().refresh();
  return { cascaded };
});

/* --------------------------------------------------------------- delete */

/** The corpses a deleted section leaves a gap in. They stay; only the section goes. */
export const sectionDeletePreview = query(v.string(), async (id) => {
  await context();
  const section = await findSection(id);
  if (section === undefined) error(404, "section not found");
  const { client } = await getLoom();
  const featured = await client.Corpses.forSection(section.uri, true);
  return { section, corpses: featured.map(corpseView) };
});

export const corpseDeletePreview = query(v.string(), async (id) => {
  await context();
  const corpse = await findCorpse(id);
  if (corpse === undefined) error(404, "corpse not found");
  return corpse;
});

export const deleteSection = command(v.string(), async (id) => {
  const { did } = await context();
  const { client } = await getLoom();
  const section = await findSection(id);
  if (section === undefined) error(404, "section not found");
  // Their renders show this drawing too, hidden ones included.
  const featured = await client.Corpses.forSection(section.uri, true);
  await client.Admin.remove(did, "sections", section.uri);
  await forgetThumbs([
    { collection: "sections", id, did: section.did },
    ...featured.map((corpse) => corpseTarget(corpse.uri)),
  ]);
  await summaries().refresh();
  await recentActions().refresh();
  return { ok: true };
});

export const deleteCorpse = command(v.string(), async (id) => {
  const { did } = await context();
  const { client } = await getLoom();
  const corpse = await findCorpse(id);
  if (corpse === undefined) error(404, "corpse not found");
  await client.Admin.remove(did, "corpses", corpse.uri);
  await forgetThumbs([{ collection: "corpses", id, did: corpse.did }]);
  await summaries().refresh();
  await recentActions().refresh();
  return { ok: true };
});

/* ---------------------------------------------------------- item tools */

export const makeCorpse = command(v.string(), async (sectionId) => {
  await context();
  const { client } = await getLoom();
  const section = await findSection(sectionId);
  if (section === undefined) error(404, "section not found");
  const corpse = await client.Corpses.make(section.uri);
  if (corpse === null) error(409, "that section is hidden: unhide it first");
  await summaries().refresh();
  await recentActions().refresh();
  return { corpseId: corpse.rkey };
});

/** CIDs key the thumb URL, so a re-render needs no admin action; kept for the UI. */
export const updateThumb = command(v.string(), async () => {
  await context();
  return { ok: true };
});

export const downloadPaths = command(v.string(), async (id) => {
  await context();
  const { client } = await getLoom();
  const section = await findSection(id);
  if (section === undefined) error(404, "section not found");
  const detail = await client.Sections.detail(section.uri, true);
  if (detail === null) error(404, "section not found");
  return { drawing: detail.drawing };
});

/* ------------------------------------------------------------ site-wide */

export const siteMode = query(async () => {
  const { event } = await context();
  return getSiteState(event.platform);
});

/** Manual changes are never undone by the budget hook (it only reopens its own closures). */
export const setSiteMode = command(v.picklist(["open", "read-only", "closed"]), async (mode) => {
  const { event, did } = await context();
  const state = { mode, reason: "manual" as const, at: new Date().toISOString() };
  await setSiteState(event.platform, state);
  await siteMode().set(state);
  await record(did, "site-mode", "", [], mode);
  return state;
});

export const resetLikes = command(async () => {
  const { did } = await context();
  const { client } = await getLoom();
  const updated = await client.Admin.resetLegacyLikes(did);
  await summaries().refresh();
  await recentActions().refresh();
  return { updated };
});

/* ----------------------------------------------------- activity + health */

export const recentActions = query(async () => {
  await context();
  const { client } = await getLoom();
  return (await client.Admin.audit(50)).map(auditView);
});

/** Reverses a hide or unhide, and links the two log entries. */
export const undoAction = command(v.string(), async (id) => {
  const { did } = await context();
  const { client } = await getLoom();
  const entry = await client.Admin.auditEntry(id);
  if (
    entry === null ||
    entry.collection === "" ||
    !(entry.action === "hide" || entry.action === "unhide")
  ) {
    error(409, "that action can't be undone");
  }

  const collection = entry.collection as "sections" | "corpses";
  const ids = (JSON.parse(entry.idsJson) as string[]).map(rkeyOf);
  const hidden = entry.action === "unhide";
  await applyHidden(did, { collection, ids, hidden }, entry.id);

  const latest = (await client.Admin.audit(1))[0];
  if (latest !== undefined) await client.Admin.markUndone(entry.id, latest.id);
  await recentActions().refresh();
  return { ok: true };
});

export const integrityReport = query(async () => {
  await context();
  const { client } = await getLoom();
  const check = await client.Admin.dataCheck();
  return {
    sections: check.sections,
    corpses: check.corpses,
    checkedAt: new Date().toISOString(),
    brokenPanels: check.brokenPanels.map((item) => ({
      corpseId: rkeyOf(item.corpse),
      type: item.type,
      sectionId: rkeyOf(item.section),
      problem: item.problem,
    })),
    unused: check.unused.map(rkeyOf),
  };
});

/* ---------------------------------------------------------------- shared */

async function record(
  admin: string,
  action: string,
  collection: string,
  ids: string[],
  detail: string,
): Promise<void> {
  const { backend } = await getLoom();
  await backend.as({ did: admin as never }).call("recordAudit", {
    action,
    collection,
    idsJson: JSON.stringify(ids),
    cascadedJson: "[]",
    detail,
    undoes: "",
  });
  await recentActions().refresh();
}
