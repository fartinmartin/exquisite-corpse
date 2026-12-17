<script lang="ts">
  import type { Collection } from "#lib/types.ts";
  import { adminThumb } from "../admin-items.ts";
  import { isSection, type Item } from "./items.ts";
  import { Shapes } from "@ecc/core";
  let {
    item,
    collection,
    index,
    focused,
    selected,
    open,
    toggle,
  }: {
    item: Item;
    collection: Collection;
    index: number;
    focused: boolean;
    selected: boolean;
    open: () => void;
    toggle: () => void;
  } = $props();
</script>

<div
  class="card"
  data-focused={focused || undefined}
  data-hidden={item.hidden || undefined}
  data-index={index}
>
  <button class="thumb" onclick={open}>
    <img
      src={adminThumb(collection, item)}
      alt={item.title}
      loading="lazy"
      width={Shapes.CARD_WIDTH}
      height={collection === "corpses"
        ? Shapes.CARD_WIDTH
        : Shapes.CARD_WIDTH / Shapes.SECTION_ASPECT}
    />
    {#if item.hidden}<span class="badge">hidden</span>{/if}
  </button>
  <label class="caption">
    <input type="checkbox" checked={selected} onchange={toggle} />
    <span>
      {item.title}
      {#if isSection(item)}<small>{item.artist ? `by ${item.artist} ▪ ` : ""}{item.type}</small
        >{/if}
      <small>{new Date(item.date).toLocaleDateString()} ▪ ♥ {item.likes}</small>
    </span>
  </label>
</div>

<style>
  .card {
    /* the sticky toolbar must not cover a card that keyboard focus scrolls to */
    scroll-margin-top: calc(var(--bar-h, 0px) + 12px);
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding: var(--space-sm);
    border: 1.5px solid transparent;
    border-radius: 2px;
  }

  .card[data-focused] {
    border-color: var(--blue);
  }

  .card[data-hidden] img {
    opacity: 0.35;
  }

  .thumb {
    position: relative;
    display: block;
    cursor: pointer;
  }

  .thumb img {
    display: block;
    width: 100%;
    height: auto;
    background: var(--paper);
    border: 2px solid var(--light-blue);
    box-shadow: 2px 2px 0 0 var(--blue);
  }

  .badge {
    position: absolute;
    top: 5px;
    left: 5px;
    padding: 1px 6px;
    font-family: var(--mono);
    font-size: 0.6875rem;
    color: #fff;
    background: var(--red);
    rotate: -3deg;
  }

  .caption {
    display: flex;
    gap: var(--space-sm);
    align-items: start;
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .caption input {
    margin-top: 3px;
    accent-color: var(--blue);
  }

  .caption small {
    display: block;
    font-family: var(--mono);
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }
</style>
