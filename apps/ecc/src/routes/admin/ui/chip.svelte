<script lang="ts">
  type Props = {
    label: string;
    count?: number;
    active?: boolean;
    disabled?: boolean;
    title?: string;
    onclick: () => void;
  };

  let { label, count, active = false, disabled = false, title, onclick }: Props = $props();
</script>

<button
  class="chip"
  class:active
  type="button"
  aria-pressed={active}
  {disabled}
  {title}
  {onclick}
>
  {label}
  {#if count !== undefined}<span class="count">{count}</span>{/if}
</button>

<style>
  .chip {
    display: inline-flex;
    align-items: baseline;
    gap: 5px;
    padding: 2px 7px;
    font-family: var(--mono);
    font-size: 0.75rem;
    color: var(--ink-soft);
    border-bottom: 2px solid transparent;
    cursor: pointer;
    white-space: nowrap;
    transition:
      color 150ms,
      border-color 150ms;
  }

  .chip:hover {
    color: var(--ink);
  }

  .chip.active {
    color: var(--blue);
    border-color: var(--blue);
  }

  .chip:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 2px;
  }

  .chip:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .count {
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  .chip.active .count {
    color: var(--blue);
  }
</style>
