/** How an audit action reads in the activity list and the dashboard's "last" line. */
export const ACTION_LABELS: Record<string, string> = {
  hide: "hid",
  unhide: "unhid",
  delete: "deleted",
  "make-corpse": "made corpse",
  "rerender-thumb": "re-rendered thumb",
  "site-mode": "site mode →",
  "reset-likes": "reset all likes",
  "repair-refs": "repaired references",
};

/** A DID short enough for a list row; the full one belongs in a title. */
export function shortDid(did: string): string {
  return did.length > 24 ? `${did.slice(0, 12)}…${did.slice(-4)}` : did;
}
