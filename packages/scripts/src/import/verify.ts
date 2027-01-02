export * as Verify from "./verify.js";

import { LegacyBlob } from "@ecc/lexicons";
import { type Client, Collections, Thrown } from "@ecc/core/server";
import type { Archive } from "../archive.js";
import { Plan } from "./plan.js";
import { Run } from "./run.js";

/**
 * After an import: compare the archive with the index and with the repo, then
 * round-trip a random sample (the drawing blob decodes to the drawing, the
 * corpse's strongRefs resolve, the index row says what the record says).
 * Read-only: it needs no credential.
 */

export interface Deps {
  readonly client: Pick<Client.Instance, "Import" | "Sections" | "Corpses">;
  readonly appDid: string;
  /** The club's PDS: public reads only (`listRecords`, `getRecord`, `getBlob`). */
  readonly service: string;
  readonly fetch?: typeof fetch;
}

export interface Options {
  readonly archive: Archive.Data;
  readonly only?: readonly string[];
  readonly missingSections?: Plan.MissingSections;
  /** How many items to round-trip. */
  readonly sample: number;
  /** A number in [0, 1); inject a seeded one to repeat a sample. */
  readonly random?: () => number;
}

export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface Report {
  readonly checks: readonly Check[];
  readonly ok: boolean;
  /** Rows in the index or records in the repo that the archive does not account for (made on the new site, say). */
  readonly extras: { readonly sections: number; readonly corpses: number; readonly likes: number };
  /** Corpse ids the import leaves out by design (see `Plan.resolve`). */
  readonly notWritten: readonly string[];
}

interface Listed {
  readonly uri: string;
  readonly cid: string;
  readonly value: Record<string, unknown>;
}

async function listAll(deps: Deps, collection: string): Promise<Listed[]> {
  const request = deps.fetch ?? fetch;
  const found: Listed[] = [];
  let cursor: string | undefined;
  do {
    const url = new URL("/xrpc/com.atproto.repo.listRecords", deps.service);
    url.searchParams.set("repo", deps.appDid);
    url.searchParams.set("collection", collection);
    url.searchParams.set("limit", "100");
    if (cursor !== undefined) url.searchParams.set("cursor", cursor);
    const response = await request(url);
    if (!response.ok) throw new Error(`listRecords ${collection}: ${response.status}`);
    const page = (await response.json()) as {
      records: { uri: string; cid: string; value: Record<string, unknown> }[];
      cursor?: string;
    };
    found.push(...page.records);
    cursor = page.cursor;
  } while (cursor !== undefined);
  return found;
}

async function getRecord(deps: Deps, uri: string): Promise<Listed | undefined> {
  const [, , did, collection, rkey] = uri.split("/");
  const url = new URL("/xrpc/com.atproto.repo.getRecord", deps.service);
  url.searchParams.set("repo", did!);
  url.searchParams.set("collection", collection!);
  url.searchParams.set("rkey", rkey!);
  const response = await (deps.fetch ?? fetch)(url);
  if (!response.ok) return undefined;
  return (await response.json()) as Listed;
}

async function getBlobJson(deps: Deps, cid: string): Promise<unknown> {
  const url = new URL("/xrpc/com.atproto.sync.getBlob", deps.service);
  url.searchParams.set("did", deps.appDid);
  url.searchParams.set("cid", cid);
  const response = await (deps.fetch ?? fetch)(url);
  if (!response.ok) throw new Error(`getBlob ${cid}: ${response.status}`);
  return JSON.parse(await response.text());
}

const blobLink = (blob: unknown): string | undefined => {
  // `getRecord` over HTTP gives the blob as JSON: `{ ref: { $link } }`
  return (blob as { ref?: { $link?: string } } | undefined)?.ref?.$link;
};

const preview = (items: readonly string[], { limit = 5 }: { limit?: number } = {}): string =>
  items.length === 0
    ? ""
    : ` (${items.slice(0, limit).join(", ")}${items.length > limit ? `, … ${items.length - limit} more` : ""})`;

const rkeyOf = (uri: string) => uri.split("/").at(-1) ?? uri;

export async function verify(deps: Deps, options: Options): Promise<Report> {
  const { appDid } = deps;
  const checks: Check[] = [];
  const check = (item: Check) => checks.push(item);

  const plan = await Plan.build(options.archive, {
    appDid,
    ...(options.only === undefined ? {} : { only: options.only }),
    missingSections: options.missingSections ?? "tombstone",
  });
  const raw = await deps.client.Import.snapshot();
  const snapshot = Run.snapshotOf(raw);

  // What the index should hold: every section that converts, every corpse the plan writes.
  const cids = new Map(snapshot.sections);
  const corpses: {
    candidate: (typeof plan.corpses)[number];
    tombstones: readonly Plan.Tombstone[];
  }[] = [];
  const notWritten: string[] = [];
  for (const candidate of plan.corpses) {
    const resolved = Plan.resolve(candidate, { plan, cids, failed: new Set() });
    if ("skip" in resolved) notWritten.push(candidate.id);
    else corpses.push({ candidate, tombstones: resolved.tombstones });
  }
  const sectionUris = plan.sections.map((section) => section.uri);
  const corpseUris = corpses.map(({ candidate }) => candidate.uri);

  const [repoSections, repoCorpses] = await Promise.all([
    listAll(deps, Collections.SECTION_COLLECTION),
    listAll(deps, Collections.CORPSE_COLLECTION),
  ]);
  const repoCid = new Map([...repoSections, ...repoCorpses].map((entry) => [entry.uri, entry.cid]));

  // ------------------------------------------------------------------ counts
  const missing = (expected: readonly string[], have: ReadonlyMap<string, unknown>) =>
    expected.filter((uri) => !have.has(uri)).map(rkeyOf);
  check({
    name: "sections in the index",
    ok: missing(sectionUris, snapshot.sections).length === 0,
    detail: `${sectionUris.length - missing(sectionUris, snapshot.sections).length} of ${sectionUris.length} expected${preview(missing(sectionUris, snapshot.sections))}`,
  });
  check({
    name: "sections in the repo",
    ok: missing(sectionUris, repoCid).length === 0,
    detail: `${sectionUris.length - missing(sectionUris, repoCid).length} of ${sectionUris.length} expected${preview(missing(sectionUris, repoCid))}`,
  });
  check({
    name: "corpses in the index",
    ok: missing(corpseUris, snapshot.corpses).length === 0,
    detail: `${corpseUris.length - missing(corpseUris, snapshot.corpses).length} of ${corpseUris.length} expected${preview(missing(corpseUris, snapshot.corpses))}`,
  });
  check({
    name: "corpses in the repo",
    ok: missing(corpseUris, repoCid).length === 0,
    detail: `${corpseUris.length - missing(corpseUris, repoCid).length} of ${corpseUris.length} expected${preview(missing(corpseUris, repoCid))}`,
  });
  const drift = [...sectionUris, ...corpseUris].filter((uri) => {
    const indexed = snapshot.sections.get(uri) ?? snapshot.corpses.get(uri);
    return indexed !== undefined && repoCid.has(uri) && repoCid.get(uri) !== indexed;
  });
  check({
    name: "the index and the repo agree on every CID",
    ok: drift.length === 0,
    detail: `${drift.length} differ${preview(drift.map(rkeyOf))}`,
  });

  // --------------------------------------------------- likes, hidden, audit
  const expectedState = new Map<string, { hidden: boolean; legacyLikes: number }>();
  for (const item of [...plan.sections, ...corpses.map(({ candidate }) => candidate)])
    expectedState.set(item.uri, item.state);
  const likeMismatch = [...expectedState]
    .filter(([uri, state]) => (snapshot.states.get(uri)?.legacyLikes ?? 0) !== state.legacyLikes)
    .map(([uri]) => rkeyOf(uri));
  const expectedLikes = [...expectedState.values()].reduce(
    (sum, state) => sum + state.legacyLikes,
    0,
  );
  const indexedLikes = [...expectedState.keys()].reduce(
    (sum, uri) => sum + (snapshot.states.get(uri)?.legacyLikes ?? 0),
    0,
  );
  check({
    name: "legacy likes",
    ok: likeMismatch.length === 0,
    detail: `${indexedLikes} in the index, ${expectedLikes} in the archive${preview(likeMismatch)}`,
  });
  const hiddenMismatch = [...expectedState]
    .filter(([uri, state]) => (snapshot.states.get(uri)?.hidden ?? false) !== state.hidden)
    .map(([uri]) => rkeyOf(uri));
  check({
    name: "hidden flags",
    ok: hiddenMismatch.length === 0,
    detail: `${[...expectedState.values()].filter((state) => state.hidden).length} hidden in the archive${preview(hiddenMismatch)}`,
  });
  if (!plan.partial) {
    const auditMissing = plan.audit.filter((entry) => !snapshot.audit.has(entry.input.id));
    check({
      name: "audit log",
      ok: auditMissing.length === 0,
      detail: `${plan.audit.length - auditMissing.length} of ${plan.audit.length} entries${preview(auditMissing.map((entry) => entry.id))}`,
    });
  }

  // ------------------------------------------------------------- the sample
  const random = options.random ?? Math.random;
  const pool = [
    ...plan.sections.map((item) => ({ kind: "section" as const, uri: item.uri })),
    ...corpses.map(({ candidate }) => ({ kind: "corpse" as const, uri: candidate.uri })),
  ];
  // Fisher-Yates, so every item is equally likely
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [pool[index], pool[other]] = [pool[other]!, pool[index]!];
  }
  const chosen = pool.slice(0, Math.max(0, options.sample));
  const sections = new Map(plan.sections.map((section) => [section.uri, section]));
  const expectedCorpses = new Map(corpses.map((entry) => [entry.candidate.uri, entry]));

  for (const pick of chosen) {
    const problems: string[] = [];
    try {
      const record = await getRecord(deps, pick.uri);
      if (record === undefined) problems.push("the record is not in the repo");
      else if (pick.kind === "section") {
        const expected = sections.get(pick.uri)!;
        const row = await deps.client.Sections.detail(pick.uri, { includeHidden: true });
        const value = record.value as {
          title?: string;
          artist?: string;
          type?: string;
          createdAt?: string;
          drawing?: unknown;
        };
        if (row === null) problems.push("no index row");
        if (value.title !== expected.title)
          problems.push("the record's title differs from the archive");
        if ((value.artist ?? "") !== expected.artist)
          problems.push("the record's artist differs from the archive");
        if (value.createdAt !== expected.createdAt)
          problems.push("the record's date differs from the archive");
        const link = blobLink(value.drawing);
        if (link === undefined) problems.push("the record has no drawing blob");
        else {
          const drawing = await getBlobJson(deps, link);
          if (JSON.stringify(drawing) !== expected.drawingJson)
            problems.push("the drawing blob is not the converted archive drawing");
          const decoded = LegacyBlob.decode(drawing) ?? drawing;
          if (row !== null && JSON.stringify(row.drawing) !== JSON.stringify(decoded))
            problems.push("the index row's drawing is not the blob's");
        }
        if (row !== null && row.cid !== record.cid)
          problems.push("the index CID is not the record's");
      } else {
        const expected = expectedCorpses.get(pick.uri)!;
        const row = await deps.client.Corpses.detail(pick.uri, { includeHidden: true });
        if (row === null) problems.push("no index row");
        const value = record.value as Record<string, { uri: string; cid: string } | string>;
        const tombstoned = new Set(expected.tombstones.map((tombstone) => tombstone.type));
        for (const type of Collections.SECTION_TYPES) {
          const ref = value[type] as { uri: string; cid: string };
          const target = await getRecord(deps, ref.uri);
          if (tombstoned.has(type)) {
            if (target !== undefined) problems.push(`${type} should be a tombstone but resolves`);
          } else if (target === undefined) problems.push(`${type} strongRef does not resolve`);
          else if (target.cid !== ref.cid)
            problems.push(`${type} strongRef pins a CID the section no longer has`);
          const panel = row?.panels[type];
          const want = tombstoned.has(type) ? "missing" : "present";
          if (panel !== undefined && panel.state !== want)
            problems.push(`the index shows the ${type} panel as ${panel.state}, not ${want}`);
          if (panel !== undefined && panel.ref.uri !== ref.uri)
            problems.push(`the index's ${type} ref is not the record's`);
        }
        if (row !== null && row.cid !== record.cid)
          problems.push("the index CID is not the record's");
      }
    } catch (error) {
      problems.push(Thrown.message(error));
    }
    check({
      name: `round trip ${pick.kind} ${rkeyOf(pick.uri)}`,
      ok: problems.length === 0,
      detail:
        problems.length === 0 ? "record, blob, refs and index row agree" : problems.join("; "),
    });
  }

  const wanted = new Set([...sectionUris, ...corpseUris]);
  return {
    checks,
    ok: checks.every((entry) => entry.ok),
    extras: {
      sections: [...snapshot.sections.keys()].filter((uri) => !wanted.has(uri)).length,
      corpses: [...snapshot.corpses.keys()].filter((uri) => !wanted.has(uri)).length,
      likes: raw.likes,
    },
    notWritten,
  };
}

export function format(report: Report): string[] {
  const lines = report.checks.map(
    (entry) => `${entry.ok ? "ok  " : "FAIL"} ${entry.name}: ${entry.detail}`,
  );
  const { extras } = report;
  lines.push(
    `not part of the archive (made on the new site, or an earlier partial run): ${extras.sections} sections, ${extras.corpses} corpses, ${extras.likes} like records`,
  );
  if (report.notWritten.length > 0)
    lines.push(
      `corpses the import leaves out by design (${report.notWritten.length}): ${report.notWritten.join(", ")}`,
    );
  lines.push(report.ok ? "VERIFIED" : "NOT VERIFIED: see the FAIL lines");
  return lines;
}
