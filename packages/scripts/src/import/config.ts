export * as Config from "./config.js";

import { Backend } from "@ecc/core/server";
import * as errore from "errore";

/** What the import and its verification need from the environment, and a clear refusal when it is missing. */

export class ConfigError extends errore.createTaggedError({
  name: "ConfigError",
  message: "$reason",
}) {}

export interface Settings {
  readonly databaseUrl: string;
  /** The club account the records are written to. */
  readonly appDid: string;
  readonly service: string | undefined;
  /** Sign-in name for the club account: `ECC_SERVICE_IDENTIFIER`, else `ECC_SERVICE_HANDLE`. */
  readonly identifier: string | undefined;
  /** An app password: never logged, never part of an error. */
  readonly password: string | undefined;
}

/** `write` writes records and needs the credential; `read` only reads the index (and the PDS publicly). */
export type Needs = "write" | "read" | "index";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Settings for a run, or a `ConfigError` naming every variable that is missing
 * (by name, never by value). `ECC_OAUTH_SECRET` is not needed: the import runs
 * as the club account itself and never signs anyone in.
 */
export function read(env: Env, needs: Needs): Settings {
  const url = Backend.databaseUrl(env);
  const settings = {
    databaseUrl: url ?? "",
    appDid: env.ECC_SERVICE_DID ?? "",
    service: env.ECC_SERVICE_PDS || undefined,
    identifier: env.ECC_SERVICE_IDENTIFIER || env.ECC_SERVICE_HANDLE || undefined,
    password: env.ECC_SERVICE_PASSWORD || undefined,
  };

  const missing: string[] = [];
  if (!url) missing.push("ECC_DATABASE_URL (or NETLIFY_DB_URL)");
  if (!settings.appDid) missing.push("ECC_SERVICE_DID");
  if (needs !== "index" && !settings.service) missing.push("ECC_SERVICE_PDS");
  if (needs === "write") {
    if (!settings.identifier) missing.push("ECC_SERVICE_HANDLE (or ECC_SERVICE_IDENTIFIER)");
    if (!settings.password) missing.push("ECC_SERVICE_PASSWORD");
  }
  if (missing.length > 0)
    throw new ConfigError({ reason: `missing in the environment: ${missing.join(", ")}` });

  if (env.ECC_FIXTURES === "1")
    throw new ConfigError({
      reason: "ECC_FIXTURES=1 is set: sample data must never reach a real database",
    });
  if (!settings.appDid.startsWith("did:"))
    throw new ConfigError({ reason: `ECC_SERVICE_DID is not a DID (it must start with "did:")` });
  return settings;
}

export class ConfirmError extends errore.createTaggedError({
  name: "ConfirmError",
  message: "$reason",
}) {}

/**
 * `--write` only runs against the account the owner names. The flag has to be
 * typed, so it cannot be an environment left over from another session.
 */
export function assertConfirmed(options: {
  write: boolean;
  confirmAccount: string | undefined;
  appDid: string;
}): void {
  if (!options.write) return;
  if (options.confirmAccount === undefined)
    throw new ConfirmError({
      reason: `--write needs --confirm-account ${options.appDid} (the configured ECC_SERVICE_DID)`,
    });
  if (options.confirmAccount !== options.appDid)
    throw new ConfirmError({
      reason: `--confirm-account ${options.confirmAccount} is not the configured ECC_SERVICE_DID (${options.appDid}); nothing was written`,
    });
}

/** The DID a PDS access token is for (`sub` of the JWT), or undefined if it is not a JWT. */
export function tokenDid(token: string): string | undefined {
  const payload = token.split(".")[1];
  if (payload === undefined) return undefined;
  try {
    const sub = (
      JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown }
    ).sub;
    return typeof sub === "string" ? sub : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Before the first write: the credential must be the configured account's. A
 * handle or password for another account fails here and nothing is written.
 */
export function assertSession(token: string, appDid: string): void {
  const did = tokenDid(token);
  if (did !== appDid)
    throw new ConfirmError({
      reason: `the PDS signed in as ${did ?? "an account it did not name"}, not the configured ECC_SERVICE_DID (${appDid}); nothing was written`,
    });
}
