<script lang="ts">
  import type { Snippet } from "svelte";

  type Props = {
    open: boolean;
    title: string;
    onclose: () => void;
    children: Snippet;
  };

  let { open, title, onclose, children }: Props = $props();

  let panel = $state<HTMLElement>();

  // A sheet, not a page: keep the page still and put focus inside it.
  $effect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  });

  function keydown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) onclose();
  }
</script>

<svelte:window onkeydown={keydown} />

{#if open}
  <div
    class="scrim"
    role="presentation"
    onclick={(event) => event.target === event.currentTarget && onclose()}
  >
    <div
      class="sheet paper"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabindex="-1"
      bind:this={panel}
    >
      <header>
        <h2 class="mono">{title}</h2>
        <button class="close" type="button" aria-label="close" onclick={onclose}>✕</button>
      </header>
      <div class="body">
        {@render children()}
      </div>
    </div>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 20;
    display: flex;
    align-items: end;
    justify-content: center;
    padding: 12px;
    background: rgba(35, 31, 32, 0.18);
  }

  .sheet {
    width: min(100%, 440px);
    max-height: 85svh;
    overflow-y: auto;
    padding: 14px 16px 18px;
    animation: rise 220ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    margin-bottom: 12px;
  }

  h2 {
    margin: 0;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--ink-soft);
  }

  .close {
    padding: 2px 6px;
    font-family: var(--mono);
    font-size: 0.8125rem;
    color: var(--ink-soft);
    cursor: pointer;
  }

  .close:hover {
    color: var(--red);
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .sheet:focus {
    outline: none;
  }

  @keyframes rise {
    from {
      opacity: 0;
      translate: 0 10px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .sheet {
      animation: none;
    }
  }
</style>
