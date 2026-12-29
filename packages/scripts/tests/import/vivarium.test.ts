import { attachVivarium, vivariumUrl } from "@loom-sdk/atproto/testing";
import { appPasswordSession } from "@loom-sdk/app";
import { Backend, Client, Pds } from "@ecc/core/server";
import { describe, expect, it } from "vite-plus/test";
import { Config } from "../../src/import/config.js";
import { Migrate } from "../../src/import/migrate.js";
import { Verify } from "../../src/import/verify.js";
import { corpseId, syntheticArchive } from "../support/archive.js";

const URL_ = vivariumUrl()?.replace(/\/+$/, "");
const archive = syntheticArchive();

/**
 * Against a real PDS (Vivarium): `VIVARIUM_URL=http://localhost:2583 pnpm --filter @ecc/scripts test`.
 * The questions only a PDS answers: are the CIDs it computes the ones the
 * import computed locally (so a re-run reports "unchanged"), is the session's
 * DID the account's, and do `listRecords`, `getRecord` and `getBlob` give back
 * what verify-import checks.
 */
describe.skipIf(URL_ === undefined)("the import against a real PDS (Vivarium)", () => {
  it("writes, re-runs unchanged, and verifies over XRPC", async () => {
    const box = await attachVivarium(URL_!);
    const account = await box.createAccount(`imp${Date.now().toString(36).slice(-6)}`);
    const session = appPasswordSession({
      service: URL_!,
      identifier: account.handle,
      password: "vivarium",
    });
    Config.assertSession(await session.did(), account.did);
    const token = () => session.token();

    const env = await Backend.createMemory({
      appDid: account.did,
      appRepo: Pds.appRepo({ service: URL_!, token }),
    });
    const client = Client.create(env.backend, { appDid: account.did });
    const run = (options: Partial<Migrate.Options> = {}) =>
      Migrate.execute({
        archive,
        appDid: account.did,
        client,
        write: true,
        confirmAccount: account.did,
        pauseMs: 0,
        ...options,
      });

    const first = await run();
    expect(first.counts.section.failed + first.counts.corpse.failed).toBe(0);
    expect(first.counts.section.created).toBe(12);
    expect(first.counts.corpse.created).toBe(7);
    // the PDS computes the CIDs the import expected
    expect(first.cidDrift).toBe(false);

    const again = await run();
    expect(again.writes).toBe(0);
    expect(again.counts.section.unchanged).toBe(12);
    expect(again.counts.corpse.unchanged).toBe(7);

    const report = await Verify.verify(
      { client, appDid: account.did, service: URL_!, fetch: box.network.fetch },
      { archive, sample: 100 },
    );
    expect(report.checks.filter((entry) => !entry.ok)).toEqual([]);

    // a rehearsal item put again after an admin delete is back
    const uri = `at://${account.did}/club.exquisitecorpse.corpse/${corpseId(1)}`;
    await client.Admin.remove(account.did, "corpses", uri);
    expect((await run()).counts.corpse.created).toBe(1);
  }, 60_000);
});
