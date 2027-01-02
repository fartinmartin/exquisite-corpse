<script lang="ts">
  import ItemCard from "./item-card.svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import type { Collection, SectionType } from "#lib/types.ts";
  import { SvelteSet } from "svelte/reactivity";
  import Sheet from "./ui/sheet.svelte";
  import Chip from "./ui/chip.svelte";
  import { filterItems, type Item, type Sort, type Visibility } from "./items.ts";
  import { summaries } from "../admin.remote.ts";
  import { setHidden } from "./browse.remote.ts";
  import ItemPanel from "./item-panel.svelte";

  /** Cards rendered at once; "show more" adds another page. */
  const PAGE = 60;
  /** `setHidden` accepts at most this many ids per call. */
  const BATCH = 100;

  const COLLECTIONS = [
    { value: "sections", label: "sections" },
    { value: "corpses", label: "corpses" },
  ] as const satisfies readonly { value: Collection; label: string }[];
  const VISIBILITIES: Visibility[] = ["all", "visible", "hidden"];
  const TYPES: (SectionType | "all")[] = ["all", "top", "mid", "bot"];
  const SORTS: Sort[] = ["newest", "likes"];
  let barHeight = $state(0);
  let showKeys = $state(false);

  const SHORTCUTS = "j/k move ▪ enter open ▪ x select ▪ h hide/unhide ▪ / search ▪ esc close";

  const params = $derived(page.url.searchParams);

  function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
    return value !== null && (allowed as readonly string[]).includes(value)
      ? (value as T)
      : fallback;
  }

  // The URL is the filter state: views are linkable, reloadable and can be
  // pointed at from the dashboard's counts.
  const collection: Collection = $derived(params.get("c") === "corpses" ? "corpses" : "sections");
  const visibility: Visibility = $derived(oneOf(params.get("v"), VISIBILITIES, "all"));
  const type = $derived(oneOf(params.get("t"), TYPES, "all"));
  const sort: Sort = $derived(params.get("s") === "likes" ? "likes" : "newest");
  const search = $derived(params.get("q") ?? "");

  /** The input keeps its own copy while typing; the URL lags a navigation behind. */
  let searchText = $state(page.url.searchParams.get("q") ?? "");
  $effect(() => {
    const next = search;
    untrack(() => {
      if (next !== searchText) searchText = next;
    });
  });

  const open = $derived.by((): { collection: Collection; id: string } | null => {
    const value = params.get("open");
    if (!value) return null;
    const [target, id] = value.split(":");
    if ((target === "sections" || target === "corpses") && id) return { collection: target, id };
    return null;
  });

  let limit = $state(PAGE);
  let focus = $state(0);
  let sheet = $state(false);
  let message = $state<string | null>(null);
  let busy = $state(false);
  const selected = new SvelteSet<string>();

  const data = $derived(await summaries());
  const source = $derived<Item[]>(collection === "sections" ? data.sections : data.corpses);
  const items = $derived(
    filterItems(source, { collection, visibility, type, sort, search: searchText }),
  );
  const shown = $derived(items.slice(0, limit));

  const hiddenIn = (list: Item[]) => list.filter((item) => item.hidden).length;
  const counts = $derived({
    sections: data.sections.length,
    corpses: data.corpses.length,
    hidden: hiddenIn(data.sections) + hiddenIn(data.corpses),
    visible: source.length - hiddenIn(source),
    all: source.length,
    currentHidden: hiddenIn(source),
    top: data.sections.filter((item) => item.type === "top").length,
    mid: data.sections.filter((item) => item.type === "mid").length,
    bot: data.sections.filter((item) => item.type === "bot").length,
  });

  const activeFilters = $derived(
    [params.has("c"), params.has("v"), params.has("t"), params.has("s"), params.has("q")].filter(
      Boolean,
    ).length,
  );

  /** The open item, looked up fresh so it updates after hide/unhide. */
  const openItem = $derived.by(() => {
    if (!open) return null;
    const list: Item[] = open.collection === "sections" ? data.sections : data.corpses;
    return list.find((item) => item.id === open.id) ?? null;
  });

  function setParams(patch: Record<string, string | null>) {
    const params = new URLSearchParams(page.url.search);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "" || (key === "t" && value === "all")) params.delete(key);
      else params.set(key, value);
    }
    const query = params.toString();
    goto(`${page.url.pathname}${query ? `?${query}` : ""}`, {
      replace: true,
      reset: false,
    });
  }

  /** Changing a filter starts over: first page, first card, nothing selected, panel closed. */
  function filter(change: () => void) {
    change();
    limit = PAGE;
    focus = 0;
    selected.clear();
  }

  function showCollection(value: Collection) {
    filter(() => setParams({ c: value === "sections" ? null : value, open: null }));
  }

  function showVisibility(value: Visibility) {
    filter(() => setParams({ v: value === "all" ? null : value, open: null }));
  }

  function showType(value: SectionType | "all") {
    filter(() => setParams({ t: value === "all" ? null : value, open: null }));
  }

  function showSort(value: Sort) {
    filter(() => setParams({ s: value === "newest" ? null : value, open: null }));
  }

  function searchFor(value: string) {
    searchText = value;
    filter(() => setParams({ q: value || null, open: null }));
  }

  function clearFilters() {
    filter(() => setParams({ c: null, v: null, t: null, s: null, q: null, open: null }));
  }

  function showArtist(artist: string) {
    filter(() => setParams({ c: null, v: null, t: null, q: artist, open: null }));
  }

  function openAt(index: number) {
    const item = shown[index];
    if (item) setParams({ open: `${collection}:${item.id}` });
  }

  function openItemAt(target: Collection, id: string) {
    setParams({ open: `${target}:${id}` });
  }

  function toggleSelect(id: string) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
  }

  async function hideMany({ ids, hidden }: { ids: string[]; hidden: boolean }) {
    if (ids.length === 0) return;
    busy = true;
    message = null;
    try {
      let cascaded = 0;
      for (let start = 0; start < ids.length; start += BATCH) {
        const result = await setHidden({
          collection,
          ids: ids.slice(start, start + BATCH),
          hidden,
        });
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
      return hideMany({ ids: chosen.map((item) => item.id), hidden: hide });
    }
    const item = shown[focus];
    if (item) return hideMany({ ids: [item.id], hidden: !item.hidden });
  }

  function onkeydown(event: KeyboardEvent) {
    const target = event.target;
    const typing = target instanceof HTMLElement && target.matches("input, textarea, select");

    if (event.key === "Escape") {
      if (typing) target.blur();
      else if (open) setParams({ open: null });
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

  // A filter change from outside (dashboard links, a pasted URL) starts over.
  // Opening/closing the panel does not count: it only changes `open`.
  const filterKey = $derived(
    [params.get("c"), params.get("v"), params.get("t"), params.get("s"), params.get("q")].join("|"),
  );
  let lastFilterKey: string | undefined;
  $effect(() => {
    const key = filterKey;
    if (lastFilterKey === undefined) {
      lastFilterKey = key;
      return;
    }
    if (key !== lastFilterKey) {
      lastFilterKey = key;
      limit = PAGE;
      focus = 0;
      selected.clear();
    }
  });
</script>

<svelte:window {onkeydown} />

<section class="workbar" bind:clientHeight={barHeight}>
  <div class="bar">
    <div class="groups">
      <div class="group">
        {#each COLLECTIONS as option (option.value)}
          <Chip
            label={option.value}
            count={option.value === "sections" ? counts.sections : counts.corpses}
            active={collection === option.value}
            onclick={() => showCollection(option.value)}
          />
        {/each}
      </div>

      <div class="group sorts" role="group" aria-label="sort">
        <span class="mono label">sort</span>
        {#each SORTS as option (option)}
          <Chip label={option} active={sort === option} onclick={() => showSort(option)} />
        {/each}
      </div>
    </div>

    <button class="stamp filters" onclick={() => (sheet = true)}>
      filters{activeFilters ? ` (${activeFilters})` : ""}
    </button>

    <p class="mono view-summary">
      {collection} ▪ {visibility} ▪ {sort}{type !== "all" ? ` ▪ ${type}` : ""}
    </p>
  </div>

  <div class="searchrow">
    <div class="search">
      <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="6.5" cy="6.5" r="4.5" />
        <path d="M10 10l4 4" />
      </svg>
      <input
        id="admin-search"
        class="field"
        type="search"
        placeholder="search title, artist or id"
        title="you can also paste a link to a section or corpse"
        value={searchText}
        oninput={(event) => searchFor(event.currentTarget.value)}
      />
      {#if searchText}
        <button class="clear" aria-label="clear search" onclick={() => searchFor("")}>×</button>
      {/if}
    </div>
    <span class="mono shown">{items.length} shown</span>
  </div>

  <div class="refine">
    <div class="group" role="group" aria-label="visibility">
      {#each VISIBILITIES as option (option)}
        <Chip
          label={option}
          count={option === "all"
            ? counts.all
            : option === "visible"
              ? counts.visible
              : counts.currentHidden}
          active={visibility === option}
          onclick={() => showVisibility(option)}
        />
      {/each}
    </div>

    {#if collection === "sections"}
      <span class="divider"></span>
      <div class="group" role="group" aria-label="type">
        {#each TYPES as option (option)}
          <Chip
            label={option}
            count={counts[option]}
            active={type === option}
            onclick={() => showType(option)}
          />
        {/each}
      </div>
    {/if}

    <button class="keys-toggle mono" aria-expanded={showKeys} onclick={() => (showKeys = !showKeys)}
      >shortcuts</button
    >
  </div>

  {#if showKeys}
    <p class="hint mono">{SHORTCUTS}</p>
  {/if}
</section>

<Sheet open={sheet} title="filters" onclose={() => (sheet = false)}>
  <div class="sheet-group">
    <p class="mono label">show</p>
    <div class="sheet-chips">
      {#each COLLECTIONS as option (option.value)}
        <Chip
          label={option.value}
          count={option.value === "sections" ? counts.sections : counts.corpses}
          active={collection === option.value}
          onclick={() => showCollection(option.value)}
        />
      {/each}
    </div>
  </div>

  <div class="sheet-group">
    <p class="mono label">view</p>
    <div class="sheet-chips">
      {#each VISIBILITIES as option (option)}
        <Chip
          label={option}
          count={option === "all"
            ? counts.all
            : option === "visible"
              ? counts.visible
              : counts.currentHidden}
          active={visibility === option}
          onclick={() => showVisibility(option)}
        />
      {/each}
    </div>
  </div>

  {#if collection === "sections"}
    <div class="sheet-group">
      <p class="mono label">type</p>
      <div class="sheet-chips">
        {#each TYPES as option (option)}
          <Chip
            label={option}
            count={counts[option]}
            active={type === option}
            onclick={() => showType(option)}
          />
        {/each}
      </div>
    </div>
  {/if}

  <div class="sheet-group">
    <p class="mono label">sort</p>
    <div class="sheet-chips">
      {#each SORTS as option (option)}
        <Chip label={option} active={sort === option} onclick={() => showSort(option)} />
      {/each}
    </div>
  </div>

  <button class="stamp done" onclick={() => (sheet = false)}>done</button>
</Sheet>

{#if message}
  <p class="message" role="status">{message}</p>
{/if}

<div class="workspace" style:--bar-h="{barHeight}px" data-with-panel={openItem ? "" : undefined}>
  <div class="grid">
    {#each shown as item, index (item.id)}
      <ItemCard
        {item}
        {index}
        {collection}
        focused={index === focus}
        selected={selected.has(item.id)}
        open={() => {
          focus = index;
          openAt(index);
        }}
        toggle={() => toggleSelect(item.id)}
      />
    {:else}
      <div class="empty">
        <p class="mono">nothing matches</p>
        <button class="stamp" onclick={clearFilters}>clear filters</button>
      </div>
    {/each}
  </div>

  {#if openItem && open}
    <aside>
      <ItemPanel
        collection={open.collection}
        item={openItem}
        onopen={openItemAt}
        onartist={showArtist}
        onclose={() => setParams({ open: null })}
      />
    </aside>
  {/if}
</div>

{#if shown.length < items.length}
  <div class="more">
    <button class="stamp" onclick={() => (limit += PAGE)}
      >show more ({items.length - shown.length} left)</button
    >
  </div>
{/if}

{#if selected.size > 0}
  <!-- a tray that floats over the grid, so selecting never shifts what is under it -->
  <section class="bulk" aria-label="selection">
    <strong>{selected.size} selected</strong>
    <button
      class="stamp"
      disabled={busy}
      onclick={() => hideMany({ ids: [...selected], hidden: true })}>hide</button
    >
    <button
      class="stamp good"
      disabled={busy}
      onclick={() => hideMany({ ids: [...selected], hidden: false })}>unhide</button
    >
    <button class="stamp" onclick={() => selected.clear()}>clear</button>
  </section>
{/if}

<style>
  /* stays in reach while a long grid scrolls under it */
  .workbar {
    position: sticky;
    top: 0;
    z-index: 3;
    padding: var(--space-md) 0;
    margin-block: calc(var(--space-md) * -1) 0;
    background: var(--paper);
    /* a soft edge, not a rule: it only shows once the grid slides under it */
    box-shadow: 0 10px 8px -10px rgba(35, 31, 32, 0.18);
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-md);
  }

  .groups {
    display: none;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
  }

  .sorts .label {
    margin-right: var(--space-xs);
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  .group {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-xs);
  }

  .divider {
    width: 1px;
    height: 16px;
    background: var(--sky-line);
    align-self: center;
  }

  .filters {
    padding: var(--space-xs) var(--space-md);
    font-size: 0.75rem;
    cursor: pointer;
  }

  .view-summary {
    margin: 0;
    color: var(--ink-soft);
  }

  @media (min-width: 880px) {
    .groups {
      display: flex;
    }

    .filters,
    .view-summary {
      display: none;
    }
  }

  .refine {
    display: none;
    align-items: center;
    gap: var(--space-md);
    margin-top: var(--space-xs);
  }

  @media (min-width: 880px) {
    .refine {
      display: flex;
    }
  }

  .keys-toggle {
    margin-left: auto;
    font-size: 0.6875rem;
    color: var(--ink-soft);
    cursor: pointer;
  }

  .keys-toggle:hover,
  .keys-toggle[aria-expanded="true"] {
    color: var(--blue);
  }

  .shown {
    flex: none;
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  .searchrow {
    display: flex;
    align-items: center;
    gap: var(--space-md);
    margin-top: var(--space-md);
  }

  .search {
    position: relative;
    flex: 1;
    display: flex;
    align-items: center;
  }

  .search input {
    width: 100%;
    padding-inline: 36px 36px;
  }

  .search input::-webkit-search-cancel-button {
    appearance: none;
  }

  .icon {
    position: absolute;
    left: 12px;
    width: 16px;
    height: 16px;
    fill: none;
    stroke: var(--ink-soft);
    stroke-width: 1.6;
    stroke-linecap: round;
    pointer-events: none;
  }

  .search:focus-within .icon {
    stroke: var(--blue);
  }

  .clear {
    position: absolute;
    right: 4px;
    width: 32px;
    height: 32px;
    font-size: 1.25rem;
    line-height: 1;
    color: var(--ink-soft);
    cursor: pointer;
  }

  .clear:hover {
    color: var(--blue);
  }

  .hint {
    margin: var(--space-sm) 0 0;
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  .sheet-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  .sheet-group .label {
    margin: 0;
  }

  .sheet-chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs) var(--space-sm);
  }

  .done {
    align-self: flex-start;
    padding: var(--space-xs) var(--space-lg);
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .bulk {
    position: sticky;
    bottom: 16px;
    z-index: 3;
    align-self: flex-start;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-sm) var(--space-md);
    padding: var(--space-md) var(--space-lg);
    background: var(--paper);
    border: 2px solid var(--light-blue);
    box-shadow: 2px 2px 0 0 var(--blue);
  }

  .bulk strong {
    font-weight: 500;
    font-size: 0.8125rem;
  }

  .message {
    margin: 0;
    padding: 0;
    font-family: var(--mono);
    font-size: 0.8125rem;
    color: var(--blue);
  }

  .workspace {
    display: grid;
    gap: var(--space-lg);
  }

  .workspace[data-with-panel] {
    grid-template-columns: minmax(0, 1fr) minmax(300px, 360px);
    align-items: start;
  }

  @media (max-width: 860px) {
    .workspace[data-with-panel] {
      grid-template-columns: 1fr;
    }

    /* the panel is a drawer on phones: the grid is too tall to scroll past */
    aside {
      position: fixed;
      inset: auto 0 0 0;
      z-index: 4;
      max-height: 82svh;
      overflow-y: auto;
      padding: var(--space-xl) var(--space-md) var(--space-md);
      background: linear-gradient(to top, var(--sky) 55%, rgba(222, 235, 255, 0));
    }
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: var(--space-lg);
    align-content: start;
  }

  /* two to a row on a phone */
  @media (max-width: 600px) {
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-sm);
    }
  }

  .empty {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-lg);
    padding: var(--space-lg) 0;
  }

  .empty p {
    margin: 0;
  }

  .empty .stamp {
    padding: var(--space-xs) var(--space-md);
    font-size: 0.75rem;
    cursor: pointer;
  }

  .more {
    display: flex;
  }

  .stamp.good {
    color: var(--success);
    border-color: rgba(79, 122, 0, 0.45);
  }

  .stamp.good:hover {
    background: rgba(79, 122, 0, 0.06);
  }
</style>
