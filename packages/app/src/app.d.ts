// See https://svelte.dev/docs/kit/types#app
declare global {
  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    // interface Platform {}
    interface PageState {
      /** Home: this creature was dealt by "random", and came in from this side. */
      another?: "left" | "right";
      /** Home, left via "random": the creature it was showing, so back returns to it. */
      pinned?: string;
      /** /gallery/corpse/[id], arriving from the draw page: the third this visitor just drew. */
      drawn?: "top" | "mid" | "bot";
    }
  }
}

export {};
