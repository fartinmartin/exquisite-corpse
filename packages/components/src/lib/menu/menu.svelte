<script lang="ts">
  import { Popover } from "melt/builders";
  import type { Snippet } from "svelte";
  let {
    label,
    badge,
    children,
    open = $bindable(false),
  }: { label: string; badge: string; children: Snippet; open?: boolean } = $props();
  const popover = new Popover({
    open: () => open,
    onOpenChange: (value) => (open = value),
    floatingConfig: () => ({ computePosition: { placement: "bottom-end" } }),
  });
</script>

<div class="account" data-open={open || undefined}>
  <button {...popover.trigger} class="badge" type="button" aria-label={label}>{badge}</button>
  <div {...popover.content} class="menu">{@render children()}</div>
</div>

<style>
  .account {
    position: relative;
    align-self: center;
  }

  /* an initial on a small tilted stamp: the account, at one fixed size */
  .badge {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    font-family: var(--sans);
    font-variation-settings: var(--sans-axes);
    font-size: 0.875rem;
    font-weight: 600;
    line-height: 1;
    text-transform: lowercase;
    color: var(--blue);
    background: var(--paper);
    border: 1.5px solid rgba(0, 100, 255, 0.55);
    border-radius: 3px;
    rotate: var(--r, -2deg);
  }

  @media (prefers-reduced-motion: no-preference) {
    .badge {
      transition:
        background-color var(--duration-fast),
        scale var(--duration-press) ease;
    }
  }

  .badge:hover,
  .account[data-open] .badge {
    background: rgba(0, 100, 255, 0.06);
  }

  .badge:active {
    scale: 0.94;
  }

  .badge:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 3px;
  }

  /* a small sheet under the badge, aligned to the right edge so it never leaves the screen */
  .menu:not([data-open]) {
    display: none;
  }

  .menu {
    margin: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    min-width: 12rem;
    max-width: min(18rem, calc(100vw - 2 * var(--gutter, 24px)));
    padding: 12px 14px;
    background: var(--paper);
    border: 2px solid var(--tone-blue-border);
    box-shadow: 2px 2px 0 0 var(--tone-blue-shadow);
  }
</style>
