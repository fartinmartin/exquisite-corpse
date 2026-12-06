<script lang="ts">
  import type { Collection, SectionType } from "@ecc/firestore";
  import { SvelteSet } from "svelte/reactivity";
  import { adminThumb, filterItems, isSection, type Item, type Sort, type Visibility } from "./admin-items.ts";
  import { setHidden, summaries } from "./admin.remote";
  import ItemPanel from "./item-panel.svelte";

  /** Cards rendered at once; "show more" adds another page. */
  const PAGE = 60;
  /** `setHidden` accepts at most this many ids per call. */
  const BATCH = 100;

  const COLLECTIONS: { value: Collection; label: string }[] = [
    { value: "sections", label: "sections" },
    { value: "corpses", label: "corpses" },
  ];
  const VISIBILITIES: Visibility[] = ["all", "visible", "hidden"];
  const TYPES: (SectionType | "all")[] = ["all", "top", "mid", "bot"];
  const SORTS: Sort[] = ["newest", "likes"];
  const SHORTCUTS = "j/k move ▪ enter open ▪ x select ▪ h hide/unhide ▪ / search ▪ esc close";

  let collection = $state<Collection>("sections");
  let visibility = $state<Visibility>("all");
  let type = $state<SectionType | "all">("all");
  let sort = $state<Sort>("newest");
  let search = $state("");
  let limit = $state(PAGE);
  let focus = $state(0);
  let open = $state<{ collection: Collection; id: string } | null>(null);
  let message = $state<string | null>(null);
  let busy = $state(false);
  const selected = new SvelteSet<string>();

  const data = $derived(await summaries());
  const source = $derived<Item[]>(collection === "sections" ? data.sections : data.corpses);
  const items = $derived(filterItems(source, { collection, visibility, type, sort, search }));
  const shown = $derived(items.slice(0, limit));
  const counts = $derived({
    sections: data.sections.length,
    corpses: data.corpses.length,
    hidden: data.sections.filter((item) => item.hidden).length + data.corpses.filter((item) => item.hidden).length,
  });

  /** The open item, looked up fresh so it updates after hide/unhide. */
  const openItem = $derived.by(() => {
    if (!open) return null;
    const list: Item[] = open.collection === "sections" ? data.sections : data.corpses;
    return list.find((item) => item.id === open!.id) ?? null;
  });

  /** Changing a filter starts over: first page, first card, nothing selected. */
  function filter(change: () => void) {
    change();
    limit = PAGE;
    focus = 0;
    selected.clear();
  }

  function showArtist(artist: string) {
    filter(() => {
      collection = "sections";
      search = artist;
    });
  }

  /**
   * Opens an item from outside the browser (activity log, data check): shows
   * its collection with every filter cleared and opens it in the panel.
   */
  export function reveal(target: Collection, id: string) {
    filter(() => {
      collection = target;
      visibility = "all";
      type = "all";
      search = "";
    });
    open = { collection: target, id };
    document.querySelector(".workspace")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openAt(index: number) {
    const item = shown[index];
    if (item) open = { collection, id: item.id };
  }

  function toggleSelect(id: string) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
  }

  async function hideMany(ids: string[], hidden: boolean) {
    if (ids.length === 0) return;
    busy = true;
    message = null;
    try {
      let cascaded = 0;
      for (let start = 0; start < ids.length; start += BATCH) {
        const result = await setHidden({ collection, ids: ids.slice(start, start + BATCH), hidden });
        cascaded += result.cascaded.length;
      }
      const noun = ids.length === 1 ? collection.slice(0, -1) : collection;
      const also = cascaded ? ` (+${cascaded} corpse${cascaded === 1 ? "" : "s"})` : "";
      message = `${hidden ? "hid" : "unhid"} ${ids.length} ${noun}${also}`;
      selected.clear();
    } catch (cause) {
      message = cause instanceof Error ? cause.message : "request failed";
    } finally {
      busy = false;
    }
  }

  /** Hide/unhide the selection, or the focused card when nothing is selected. */
  function toggleHideFocused() {
    if (selected.size > 0) {
      const chosen = source.filter((item) => selected.has(item.id));
      const hide = chosen.some((item) => !item.hidden);
      return hideMany(chosen.map((item) => item.id), hide);
    }
    const item = shown[focus];
    if (item) return hideMany([item.id], !item.hidden);
  }

  function onkeydown(event: KeyboardEvent) {
    const target = event.target;
    const typing = target instanceof HTMLElement && target.matches("input, textarea, select");

    if (event.key === "Escape") {
      if (typing) target.blur();
      else if (open) open = null;
      else selected.clear();
      return;
    }
    if (typing || event.metaKey || event.ctrlKey || event.altKey || busy) return;

    const keys: Record<string, () => void> = {
      "/": () => document.getElementById("admin-search")?.focus(),
      j: () => (focus = Math.min(focus + 1, shown.length - 1)),
      ArrowRight: () => (focus = Math.min(focus + 1, shown.length - 1)),
      k: () => (focus = Math.max(focus - 1, 0)),
      ArrowLeft: () => (focus = Math.max(focus - 1, 0)),
      Enter: () => openAt(focus),
      o: () => openAt(focus),
      x: () => shown[focus] && toggleSelect(shown[focus].id),
      h: () => void toggleHideFocused(),
    };
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  // Keep the focused card on screen while moving with the keyboard (not on load).
  let jumped = false;
  $effect(() => {
    const index = focus;
    if (!jumped) {
      jumped = true;
      return;
    }
    document.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  });
</script>

<svelte:window {onkeydown} />

<section class="paper browser-controls">
  <div class="controls">
    <p class="counts mono">
      {counts.sections} sections ▪ {counts.corpses} corpses ▪ {counts.hidden} hidden
    </p>

    <div class="row">
      {#each COLLECTIONS as option (option.value)}
        <button
          class="chip"
          class:active={collection === option.value}
          aria-pressed={collection === option.value}
          onclick={() => filter(() => (collection = option.value))}>{option.label}</button
        >
      {/each}
      <span class="sep"></span>
      {#each VISIBILITIES as option (option)}
        <button
          class="chip"
          class:active={visibility === option}
          aria-pressed={visibility === option}
          onclick={() => filter(() => (visibility = option))}>{option}</button
        >
      {/each}
      <span class="sep"></span>
      {#each SORTS as option (option)}
        <button
          class="chip"
          class:active={sort === option}
          aria-pressed={sort === option}
          onclick={() => filter(() => (sort = option))}>{option}</button
        >
      {/each}
    </div>

    {#if collection === "sections"}
      <div class="row">
        {#each TYPES as option (option)}
          <button
            class="chip"
            class:active={type === option}
            aria-pressed={type === option}
            onclick={() => filter(() => (type = option))}>{option}</button
          >
        {/each}
      </div>
    {/if}

    <input
      id="admin-search"
      type="search"
      placeholder="search title, artist or id (or paste a link)"
      value={search}
      oninput={(event) => filter(() => (search = event.currentTarget.value))}
    />

    <p class="hint mono">
      {items.length} shown <span class="keys">▪ {SHORTCUTS}</span>
    </p>
  </div>
</section>

{#if selected.size > 0}
  <section class="paper bulk">
    <div class="row">
      <strong>{selected.size} selected</strong>
      <button class="stamp" disabled={busy} onclick={() => hideMany([...selected], true)}>hide</button>
      <button class="stamp good" disabled={busy} onclick={() => hideMany([...selected], false)}>unhide</button>
      <button class="stamp" onclick={() => selected.clear()}>clear</button>
    </div>
  </section>
{/if}

{#if message}
  <p class="paper message" role="status">{message}</p>
{/if}

<div class="workspace" class:with-panel={openItem}>
  <div class="grid">
    {#each shown as item, index (item.id)}
      <div class="card" class:focused={index === focus} class:hidden={item.hidden} data-index={index}>
        <button
          class="thumb"
          onclick={() => {
            focus = index;
            openAt(index);
          }}
        >
          <img
            src={adminThumb(collection, item)}
            alt={item.title}
            loading="lazy"
            width={540}
            height={collection === "corpses" ? 540 : 180}
          />
          {#if item.hidden}<span class="badge">hidden</span>{/if}
        </button>
        <label class="caption">
          <input type="checkbox" checked={selected.has(item.id)} onchange={() => toggleSelect(item.id)} />
          <span>
            {item.title}
            {#if isSection(item)}<small>by {item.artist} ▪ {item.type}</small>{/if}
            <small>{new Date(item.date).toLocaleDateString()} ▪ ♥ {item.likes}</small>
          </span>
        </label>
      </div>
    {:else}
      <p>nothing matches</p>
    {/each}
  </div>

  {#if openItem && open}
    <aside>
      <ItemPanel
        collection={open.collection}
        item={openItem}
        onopen={(next, id) => (open = { collection: next, id })}
        onartist={showArtist}
        onclose={() => (open = null)}
      />
    </aside>
  {/if}
</div>

{#if shown.length < items.length}
  <div class="more">
    <button class="stamp" onclick={() => (limit += PAGE)}>show more ({items.length - shown.length} left)</button>
  </div>
{/if}

<style>
  .browser-controls {
    padding: 14px 16px 16px;
  }

  .controls {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 100%;
  }

  .counts {
    margin: 0;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .sep {
    width: 8px;
  }

  /* a filter is an underline, not a button: it changes what you're looking at */
  .chip {
    padding: 2px 7px;
    font-family: var(--mono);
    font-size: 0.75rem;
    color: var(--ink-soft);
    border-bottom: 2px solid transparent;
    cursor: pointer;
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

  input[type="search"] {
    width: 100%;
    padding: 7px 0;
    font: inherit;
    font-size: 0.9375rem;
    border-bottom: 1.5px dashed var(--sky-line);
    transition: border-color 150ms;
  }

  input[type="search"]:focus {
    outline: none;
    border-color: var(--blue);
  }

  input[type="search"]::placeholder {
    color: var(--ink-soft);
  }

  .hint {
    opacity: 0.7;
  }

  .keys {
    display: none;
  }

  @media (min-width: 820px) {
    .keys {
      display: inline;
    }
  }

  .bulk {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 10px 16px;
  }

  .bulk .row {
    gap: 12px;
  }

  .bulk strong {
    font-weight: 500;
  }

  .message {
    margin: 0;
    padding: 10px 16px;
    font-family: var(--mono);
    font-size: 0.8125rem;
    color: var(--blue);
  }

  .workspace {
    display: grid;
    gap: 16px;
  }

  .workspace.with-panel {
    grid-template-columns: minmax(0, 1fr) minmax(300px, 360px);
    align-items: start;
  }

  @media (max-width: 860px) {
    .workspace.with-panel {
      grid-template-columns: 1fr;
    }

    /* the panel is a drawer on phones: the grid is too tall to scroll past */
    aside {
      position: fixed;
      inset: auto 0 0 0;
      z-index: 4;
      max-height: 82svh;
      overflow-y: auto;
      padding: 24px 12px 12px;
      background: linear-gradient(to top, var(--sky) 55%, rgba(222, 235, 255, 0));
    }
  }

  aside {
    position: sticky;
    top: 16px;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: 14px;
    align-content: start;
  }

  .grid > p {
    font-family: var(--mono);
    color: var(--ink-soft);
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    border: 1.5px dashed transparent;
    border-radius: 2px;
  }

  .card.focused {
    border-color: var(--blue);
  }

  .card.hidden img {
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
    gap: 6px;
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

  .more {
    display: flex;
  }

  .stamp.good {
    color: #4f7a00;
    border-color: rgba(79, 122, 0, 0.45);
  }

  .stamp.good:hover {
    background: rgba(79, 122, 0, 0.06);
  }
</style>
