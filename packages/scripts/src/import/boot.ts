export * as Boot from "./boot.js";

import pg from "pg";
import { atprotoNetwork } from "@loom-sdk/app";
import { Backend, Client, Pds } from "@ecc/core/server";
import { Config } from "./config.js";

export interface Opened {
  readonly client: Client.Instance;
  readonly close: () => Promise<void>;
}

/**
 * The backend the app runs on (Postgres index, the club repo on its PDS), as
 * the club account itself: no OAuth, no one else's repo. `write` signs in with
 * the app password and checks that the session is the configured account's
 * before returning; a read run never has a credential, so it cannot write.
 */
export async function open(
  settings: Config.Settings,
  options: { write: boolean },
): Promise<Opened> {
  const pool = new pg.Pool({ connectionString: settings.databaseUrl, max: 2 });
  const service = settings.service ?? "https://pds.invalid";

  // The operator named this PDS, so it is reached with the platform fetch.
  const network = atprotoNetwork({ fetch: globalThis.fetch });

  let appRepo = Pds.readOnlyRepo({ service, network });
  if (options.write) {
    const account = Pds.appRepo({
      service,
      identifier: settings.identifier ?? "",
      password: settings.password ?? "",
      network,
    });
    Config.assertSession(await account.did(), settings.appDid);
    appRepo = account;
  }

  const env = await Backend.createPostgres({
    appDid: settings.appDid,
    db: Backend.createPoolDatabase(pool),
    appRepo,
  });
  return {
    client: Client.create(env.backend, { appDid: settings.appDid }),
    close: () => pool.end(),
  };
}
