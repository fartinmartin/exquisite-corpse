import {
  RepoRequestError,
  createClient,
  createMemoryBackend,
  type LoomClient,
} from "@ecc/core/server";
import {
  cidForBlob,
  cidForRecord,
  createMemoryRepo,
  type Did,
  type MemoryRepo,
} from "@loom-sdk/app";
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
  const repo = createMemoryRepo(APP as Did, { cid: cidForRecord, blobCid: cidForBlob });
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
              throw new RepoRequestError("com.atproto.repo.putRecord", {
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

export async function memoryClient(club: ClubRepo): Promise<{ client: LoomClient }> {
  const env = await createMemoryBackend({ appDid: APP, appRepo: club.appRepo });
  return { client: createClient(env.backend, { appDid: APP }) };
}
