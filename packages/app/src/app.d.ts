// See https://svelte.dev/docs/kit/types#app
declare global {
  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    // interface Platform {}
    interface PageState {
      /** Home: this corpse was dealt by "random", and came in from this side. */
      another?: "left" | "right";
      /** Home, left via "random": the corpse it was showing, so back returns to it. */
      pinned?: string;
      /** /corpse/[rkey], arriving from the draw page: the section this visitor just drew. */
      drawn?: "top" | "mid" | "bot";
    }
  }
}

export {};
