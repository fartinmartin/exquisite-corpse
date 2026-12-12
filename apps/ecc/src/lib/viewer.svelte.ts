import { getViewer } from "#lib/viewer.remote.ts";

export interface Viewer {
  did: string;
  handle: string;
}

/** The UI-hint cookie (`setViewerHint` in lib/server/cookies.ts): the handle, nothing else. */
const HINT_COOKIE = "ecc_viewer";

/**
 * Who is signed in, read once in the browser after hydration (never during
 * server rendering, so cached public pages stay the same for everyone).
 *
 * `hint` is the handle from the `ecc_viewer` cookie, read synchronously on
 * mount so the header can show the account on first paint instead of flashing
 * "sign in". It is UI only and forgeable: `user` (from `getViewer()`, backed by
 * the session cookie) is what the app trusts, and it corrects a stale hint.
 */
export const viewer = $state<{ loaded: boolean; user: Viewer | null; hint: string | null }>({
  loaded: false,
  user: null,
  hint: null,
});

export function readHint(cookie: string): string | null {
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== HINT_COOKIE) continue;
    try {
      return decodeURIComponent(rest.join("=")) || null;
    } catch {
      return null;
    }
  }
  return null;
}

function clearHint(): void {
  viewer.hint = null;
  document.cookie = `${HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export function loadViewer(): void {
  // Runs in an effect right after hydration, so the server markup (always the
  // anonymous default) matched, and this lands before the first paint.
  viewer.hint = readHint(document.cookie);
  getViewer().then(
    (user) => {
      viewer.user = user;
      viewer.loaded = true;
      if (!user && viewer.hint) clearHint();
    },
    () => {
      viewer.loaded = true; // best-effort: act as a guest
    },
  );
}

/**
 * Sign out optimistically: the header drops the account the moment "sign out"
 * is pressed, while the server revokes the session. Returns a function that
 * puts the previous state back if the request fails.
 */
export function signOutOptimistically(): () => void {
  const previous = { user: viewer.user, hint: viewer.hint };
  viewer.user = null;
  clearHint();
  return () => {
    viewer.user = previous.user;
    viewer.hint = previous.hint;
  };
}
