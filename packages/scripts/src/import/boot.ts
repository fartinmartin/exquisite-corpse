export * as Boot from "./boot.js";

import pg from "pg";
import type { Auth, RepoResolver } from "@loom-sdk/app";
import { appPasswordSession } from "@loom-sdk/app";
import {
  appPdsRepo,
  createClient,
  createPoolDatabase,
  createPostgresBackend,
  type LoomClient,
} from "@ecc/core/server";
import { Config } from "./config.js";

export interface Opened {
  readonly client: LoomClient;
  readonly close: () => Promise<void>;
}

const refuse = (): never => {
  throw new Error("the import writes only the club account's repo");
};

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

  let token: () => Promise<string>;
  if (options.write) {
    token = appPasswordSession({
      service,
      identifier: settings.identifier ?? "",
      password: settings.password ?? "",
    });
    Config.assertSession(await token(), settings.appDid);
  } else {
    token = async () => {
      throw new Error("this run is read-only: it has no write credential");
    };
  }

  const auth: Auth = { authenticate: async () => ({ did: settings.appDid as never }) };
  const personal: RepoResolver = { forActor: refuse, forRead: refuse };
  const env = await createPostgresBackend({
    appDid: settings.appDid,
    db: createPoolDatabase(pool),
    auth,
    personal,
    appRepo: appPdsRepo({ service, token }),
  });
  return {
    client: createClient(env.backend, { appDid: settings.appDid }),
    close: () => pool.end(),
  };
}
