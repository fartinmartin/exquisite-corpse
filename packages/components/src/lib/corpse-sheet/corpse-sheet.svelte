<script lang="ts">
  import type { Snippet } from "svelte";
  let {
    turned = $bindable(false),
    tilt,
    front,
    back,
  }: { turned?: boolean; tilt: number; front: Snippet; back: Snippet } = $props();
</script>

<div class="turnable">
  <button
    class="sheet"
    onclick={() => (turned = !turned)}
    aria-label={turned ? "turn it face up" : "turn it over"}
  >
    {@render front()}
  </button>

  <div class="back" data-shown={turned || undefined} style:rotate="{tilt}deg" aria-hidden={!turned}>
    {@render back()}
  </div>
</div>

<style>
  .turnable {
    position: relative;
    width: min(100%, 560px, calc(100svh - 300px));
    min-width: min(100%, 280px);
    container-type: inline-size;
  }

  .sheet {
    display: block;
    width: 100%;
  }

  .sheet:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 8px;
  }

  .back {
    position: absolute;
    inset: 8% 6%;
    pointer-events: none;
    opacity: 0;
    transition: opacity 250ms ease;
  }

  .back[data-shown] {
    opacity: 1;
    transition-delay: 650ms; /* once the sheet has turned */
  }

  /* links on the back work; tapping anywhere else turns it back */
  .back[data-shown] :global(a) {
    pointer-events: auto;
  }
</style>
