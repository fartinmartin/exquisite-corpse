<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { DoodleField } from "@ecc/components/doodle-field";
  import { doodles as doodleState } from "#lib/site/doodle-settings.svelte.ts";
  import { doodles } from "./doodles.remote.ts";
  import { learned } from "#lib/site/learned.svelte.ts";
  import { installToss } from "#lib/site/toss.ts";
  import "#lib/styles/transitions.css";
  import Header from "./header.svelte";
  let { children } = $props();

  const field = $derived(await doodles());

  installToss();
  onMount(() => {
    learned.load();
  });
  let headerHeight = $state(72);
  const drawing = $derived(page.url.pathname.startsWith("/draw"));
  const looking = $derived(page.url.pathname.startsWith("/gallery"));

  // Doodles wind up while you hold a press and spring away when you let go.
  function pressed(event: PointerEvent) {
    if (event.isPrimary) doodleState.press(event.clientX, event.clientY);
  }

  function released(event: PointerEvent) {
    if (event.isPrimary) doodleState.release();
  }
</script>

<svelte:window
  onpointerdown={pressed}
  onpointerup={released}
  onpointercancel={released}
  onblur={() => doodleState.release()}
/>

<div class="site" style:--header="{headerHeight}px" data-drawing={drawing || undefined}>
  <DoodleField {doodleState} doodles={field} density={looking ? "sparse" : "full"} />

  <Header {drawing} {looking} bind:height={headerHeight} />

  <div class="content">
    {@render children()}
  </div>
</div>

<style>
  /* zero-specificity base, so page styles always win */
  :global(:where(.site) :where(h1, h2, h3)) {
    font-size: inherit;
    line-height: 1.2;
  }

  :global(:where(.site) :where(p)) {
    line-height: 1.5;
  }

  /* an app shell: no rubber-band past the ends (Safari would show the plain
     color behind the dotted pattern) */
  :global(html:has(.site)) {
    overscroll-behavior: none;
  }

  /* a full-height column, so a page can sit in the middle of what's under the header */
  .site {
    /* room either side: sheets are tilted, throw a shadow, and grow as they fold or turn */
    --gutter: max(clamp(24px, 8vw, 32px), min(4vw, 48px));
    /* …and whatever still pokes out (a turning sheet in perspective) never scrolls sideways */
    overflow-x: clip;
    position: relative;
    min-height: 100svh;
    display: flex;
    flex-direction: column;
  }

  .content {
    position: relative;
    z-index: 1;
  }

  .content {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 0 var(--gutter) 64px;
  }

  /* drawing: the canvas gets the width instead (the header stays put) */
  .site[data-drawing] .content {
    padding-inline: clamp(20px, 4vw, 48px);
  }
</style>
