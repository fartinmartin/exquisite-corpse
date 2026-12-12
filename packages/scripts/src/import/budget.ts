export * as Budget from "./budget.js";

/**
 * A local count of PDS write points in the last hour. bsky's PDS allows about
 * 5000 points an hour (a record create costs 3, an update 2, a delete 1) and
 * counts a blob upload on top; this keeps the import under a ceiling the owner
 * chooses so it does not meet the real limit. It is a guess about the server:
 * a real 429 still stops the run cleanly (see `run.ts`).
 */

/** Points a write costs, rounded up: a create plus, for a section, its blob upload. */
export const COST = { section: 4, corpse: 3 } as const;

/** Leaves a fifth of the hour's 5000 for the site itself and for estimates being wrong. */
export const DEFAULT_PER_HOUR = 4000;

const HOUR = 3_600_000;

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface Budget {
  /** Milliseconds until `points` fit in the window; 0 when they fit now. */
  msUntilAvailable(points: number): number;
  spend(points: number): void;
  readonly perHour: number;
}

/** A rolling one-hour window. `perHour` of 0 means no ceiling. */
export function create(options: { perHour: number; clock: Clock }): Budget {
  const events: { at: number; points: number }[] = [];
  const { perHour, clock } = options;
  const prune = () => {
    const cutoff = clock.now() - HOUR;
    while (events.length > 0 && events[0]!.at <= cutoff) events.shift();
  };
  return {
    perHour,
    msUntilAvailable(points) {
      if (perHour <= 0) return 0;
      prune();
      let used = events.reduce((sum, event) => sum + event.points, 0);
      let index = 0;
      // the window frees points as the oldest events age out of the hour
      while (used + points > perHour && index < events.length) {
        used -= events[index]!.points;
        index += 1;
      }
      if (used + points > perHour) return HOUR;
      return index === 0 ? 0 : Math.max(0, events[index - 1]!.at + HOUR - clock.now());
    },
    spend(points) {
      events.push({ at: clock.now(), points });
    },
  };
}
