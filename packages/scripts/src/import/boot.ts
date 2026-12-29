export * as Boot from "./boot.js";

import pg from "pg";
import { appPasswordSession } from "@loom-sdk/app";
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

  let token = async (): Promise<string> => {
    throw new Error("this run is read-only: it has no write credential");
  };
  if (options.write) {
    const session = appPasswordSession({
      service,
      identifier: settings.identifier ?? "",
      password: settings.password ?? "",
    });
    Config.assertSession(await session.did(), settings.appDid);
    token = () => session.token();
  }

  const env = await Backend.createPostgres({
    appDid: settings.appDid,
    db: Backend.createPoolDatabase(pool),
    appRepo: Pds.appRepo({ service, token }),
  });
  return {
    client: Client.create(env.backend, { appDid: settings.appDid }),
    close: () => pool.end(),
  };
}
