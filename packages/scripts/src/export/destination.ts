export * as Destination from "./destination.js";

import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** `~/ecc-firestore-export-2026-12-12.json` */
export function defaultPath(now: Date = new Date(), home: string = homedir()): string {
  return join(home, `ecc-firestore-export-${now.toISOString().slice(0, 10)}.json`);
}

/** The git work trees the archive must stay out of: this repo, and the one the shell is in. */
export function repoRoots(): string[] {
  const here = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
  const roots = new Set([here]);
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (top !== "") roots.add(resolve(top));
  } catch {
    // not in a git work tree: only this repo's root counts
  }
  return [...roots];
}

export function isInside(directory: string, path: string): boolean {
  const from = relative(directory, path);
  return from === "" || (!from.startsWith("..") && !isAbsolute(from));
}

/**
 * The absolute path to write, or an error message. The archive holds the whole
 * site's content and must never land in a git work tree.
 */
export function resolveOut(
  requested: string | undefined,
  options: { now?: Date; home?: string; roots?: readonly string[] } = {},
): { path: string } | { error: string } {
  const home = options.home ?? homedir();
  const raw = requested ?? defaultPath(options.now, home);
  const path = resolve(raw.startsWith("~/") ? join(home, raw.slice(2)) : raw);
  for (const root of options.roots ?? repoRoots()) {
    if (isInside(root, path))
      return { error: `${path} is inside the git repo ${root}: pick a path outside it` };
  }
  return { path };
}
