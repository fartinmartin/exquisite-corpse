import { createContext } from "svelte";
import { getViewer } from "./viewer.remote.ts";

export interface Viewer {
  did: string;
  handle: string;
}

/** The UI-hint cookie (`setViewerHint` in lib/auth/cookies.server.ts): the handle, nothing else. */
const HINT_COOKIE = "ecc_viewer";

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

/**
 * Who is signed in, read once in the browser after hydration (never during
 * server rendering, so cached public pages stay the same for everyone).
 *
 * `hint` is the handle from the `ecc_viewer` cookie, read synchronously on
 * mount so the header can show the account on first paint instead of flashing
 * "sign in". It is UI only and forgeable: `user` (from `getViewer()`, backed by
 * the session cookie) is what the app trusts, and it corrects a stale hint.
 */
export class ViewerState {
  user = $state.raw<Viewer | null>(null);
  hint = $state<string | null>(null);
  #request = 0;

  #clearHint() {
    this.hint = null;
    document.cookie = `${HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  }

  load() {
    const request = ++this.#request;
    this.hint = readHint(document.cookie);
    getViewer().then(
      (user) => {
        if (request !== this.#request) return;
        this.user = user;
        // Loom reports some OAuth restore failures as no actor, indistinguishable from no session.
        if (!user && this.hint) this.#clearHint();
      },
      () => {
        // A rejected lookup is not a session result. Keep sign-out available.
      },
    );
  }

  signOutOptimistically() {
    const request = ++this.#request;
    const { user, hint } = this;
    this.user = null;
    this.hint = null; // The logout response clears the cookie after success.
    return () => {
      if (request !== this.#request) return;
      this.user = user;
      this.hint = hint;
      if (!user) this.load();
    };
  }
}

export const [getViewerState, setViewerState] = createContext<ViewerState>();
export function boot() {
  return setViewerState(new ViewerState());
}
