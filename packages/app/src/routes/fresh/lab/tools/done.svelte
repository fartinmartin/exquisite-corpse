<script lang="ts">
  import Arrow from "#lib/fresh/arrow.svelte";
  import Circled from "#lib/fresh/circled.svelte";

  /* Workshop: throwaway, kept on the design branch. */
  type Props = {
    kind: "circled" | "stamp" | "tick" | "fold";
    /** Which step it finishes. */
    step?: "done" | "reveal";
    disabled?: boolean;
    onclick?: () => void;
  };

  let { kind, step = "done", disabled = false, onclick }: Props = $props();

  const label = $derived(kind === "fold" && step === "done" ? "fold it" : step);
</script>

{#if kind === "circled"}
  <button class="circled big" {disabled} {onclick}>{label} <Arrow /><Circled /></button>
{:else}
  <!-- (not "stamp" as a class: the site's own stamp style would win) -->
  <button class="finish {kind === 'stamp' ? 'inked' : kind}" {disabled} {onclick}>
    {label}
    {#if kind === "tick"}
      <!-- drawn in once there's something to finish -->
      <svg class="check" viewBox="0 0 30 24" aria-hidden="true">
        <path d="M3 13.5 C 6.5 15, 9 18, 10.8 21 C 14.5 13, 20 7, 27.5 2.5" pathLength="1" />
      </svg>
    {:else if kind === "fold"}
      <svg class="flap" viewBox="0 0 28 24" aria-hidden="true">
        <path d="M3 8 C 10 1, 21 3, 21.5 17" />
        <path d="M16 13 C 18.5 15, 20 16.5, 21.6 19 C 23 16.5, 24.5 14.8, 26.5 13.2" />
      </svg>
    {:else}
      <Arrow />
    {/if}
  </button>
{/if}

<style>
  .big {
    margin-inline: 14px;
    font-size: 1.25rem;
  }

  .finish {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    font-size: 1.25rem;
    font-weight: 600;
    color: var(--ink);
    white-space: nowrap;
    transition: scale 120ms ease;
  }

  .finish:disabled {
    color: var(--off);
  }

  .finish:not(:disabled):active {
    scale: 0.94;
  }

  .finish:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 4px;
  }

  svg {
    overflow: visible;
  }

  svg path {
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* stamp: inked solid, slightly crooked — one edge, always present */
  .inked {
    min-height: 0;
    padding: 3px 12px;
    font-family: var(--mono);
    font-variation-settings: var(--mono-axes);
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1.2;
    letter-spacing: 0.06em;
    color: #fff;
    background: var(--blue);
    border: 1.5px solid var(--blue);
    border-radius: 4px;
    rotate: -2.5deg;
  }

  .inked:disabled {
    color: var(--off);
    background: none;
    border-color: var(--off);
  }

  .inked:not(:disabled):active {
    rotate: 1.5deg;
  }

  /* tick */
  .check {
    width: 30px;
    height: 24px;
    margin-top: -6px;
  }

  .check path {
    stroke: var(--blue);
    stroke-width: 3.5;
    stroke-dasharray: 1 2;
    stroke-dashoffset: 0;
  }

  .tick:not(:disabled) .check path {
    animation: draw 420ms cubic-bezier(0.3, 0, 0.2, 1) backwards;
  }

  .tick:not(:disabled):hover .check path {
    animation-name: draw-again;
  }

  /* not yet: only dotted in, where it will go */
  .tick:disabled .check path {
    stroke: var(--off);
    stroke-width: 2;
    stroke-dasharray: 0.01 0.09;
  }

  @keyframes draw {
    from {
      stroke-dashoffset: 1;
    }
  }

  @keyframes draw-again {
    from {
      stroke-dashoffset: 1;
    }
  }

  /* fold */
  .flap {
    width: 28px;
    height: 24px;
    transition: translate 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .flap path {
    stroke-width: 2;
  }

  .fold:not(:disabled):hover .flap {
    translate: 0 3px;
  }

  @media (prefers-reduced-motion: reduce) {
    .check path {
      animation: none !important;
    }
  }
</style>
