import { onNavigate } from "$app/navigation";
import { page } from "$app/state";

/** The side a corpse comes in from; the one it replaces leaves by the other. */
export type Side = "left" | "right";

/**
 * Which side the next dealt corpse should come in from. Set just before
 * navigating, read by the layout's `onNavigate` (which can't see the
 * destination's page state).
 */
export const toss: { next?: Side } = {};

/*
 * Corpse to corpse (home, /corpse/[rkey], "random", back/forward):
 * the sheet is tossed aside and the next one lands, still folded, then
 * unfolds. A dealt corpse says which side it comes in from; back sends it
 * out that way again. Only between corpse views: other navigations just
 * swap. Browsers without view transitions swap too.
 */
const CORPSE_ROUTES = new Set(["/(site)", "/(site)/corpse/[rkey]"]);

const opposite = (side: Side): Side => (side === "left" ? "right" : "left");

export function installToss() {
  onNavigate((navigation) => {
    const dealt = toss.next;
    toss.next = undefined;
    if (!document.startViewTransition) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = navigation.from?.route.id ?? "";
    const to = navigation.to?.route.id ?? "";
    // reveal: the drawn section zooms into the corpse page (no toss)
    const settle = from === "/(site)/draw" && to === "/(site)/corpse/[rkey]";
    if (!settle && (!CORPSE_ROUTES.has(from) || !CORPSE_ROUTES.has(to))) return;
    if (navigation.from?.url.href === navigation.to?.url.href) return;

    const back = navigation.type === "popstate" && navigation.delta < 0;
    // where the next one comes in from (page.state is still the one leaving)
    const side = back ? opposite(page.state.another ?? "right") : (dealt ?? "right");
    document.documentElement.dataset.toss = settle ? "settle" : `from-${side}`;
    return new Promise((resolve) => {
      const transition = document.startViewTransition(async () => {
        resolve();
        await navigation.complete;
      });
      // the browser may skip it (e.g. the viewport resized as a phone's address
      // bar moved); the navigation still happens, just without the toss
      transition.ready.catch(() => {});
      const clear = () => delete document.documentElement.dataset.toss;
      transition.finished.then(clear, clear);
    });
  });
}
