import { Backend, Client, Pds } from "@ecc/core/server";
import type { Did } from "@loom-sdk/app";
import { createMemoryRepo, type MemoryRepo } from "@loom-sdk/app/adapters";
import { assertValidRecordWrite } from "@loom-sdk/app/lexicons";
import { cidForBlob, cidForRecord } from "@loom-sdk/app/repo";
import { APP } from "./archive.js";

/** The club repo on a memory PDS, which lets a test count and refuse publishes. */
export interface ClubRepo {
  readonly repo: MemoryRepo;
  /** Publishes attempted (a refused one counts). */
  readonly attempts: { publishes: number };
  /** How many more publishes succeed before the PDS answers 429; `Infinity` for never. */
  allow: number;
  /** The `Atproto` the backend writes through. */
  readonly appRepo: MemoryRepo;
}

export function clubRepo(): ClubRepo {
  const repo = createMemoryRepo(APP as Did, {
    cid: cidForRecord,
    blobCid: cidForBlob,
    validateRecord: assertValidRecordWrite,
  });
  const club: ClubRepo = {
    repo,
    attempts: { publishes: 0 },
    allow: Number.POSITIVE_INFINITY,
    appRepo: new Proxy(repo, {
      get(target, property) {
        if (property === "publish")
          return async (...args: Parameters<MemoryRepo["publish"]>) => {
            club.attempts.publishes += 1;
            if (club.allow <= 0)
              throw new Pds.RepoRequestError("com.atproto.repo.putRecord", {
                status: 429,
                error: "RateLimitExceeded",
                message: "Rate Limit Exceeded",
              });
            club.allow -= 1;
            return target.publish(...args);
          };
        return Reflect.get(target, property, target);
      },
    }),
  };
  return club;
}

export async function memoryClient(club: ClubRepo): Promise<{ client: Client.Instance }> {
  const env = await Backend.createMemory({ appDid: APP, appRepo: club.appRepo });
  return { client: Client.create(env.backend, { appDid: APP }) };
}
