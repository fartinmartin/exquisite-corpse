import { getViewer } from "#lib/viewer.remote.ts";

export interface Viewer {
  did: string;
  handle: string;
}

/**
 * Who is signed in, read once in the browser after hydration (never during
 * server rendering, so cached public pages stay the same for everyone).
 */
export const viewer = $state<{ loaded: boolean; user: Viewer | null }>({
  loaded: false,
  user: null,
});

export function loadViewer(): void {
  getViewer().then(
    (user) => {
      viewer.user = user;
      viewer.loaded = true;
    },
    () => {
      viewer.loaded = true; // best-effort: act as a guest
    },
  );
}
