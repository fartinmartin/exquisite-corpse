<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import type { Collection, SectionType } from "@ecc/firestore";
  import { SvelteSet } from "svelte/reactivity";
  import Sheet from "./ui/sheet.svelte";
  import Chip from "./ui/chip.svelte";
  import { adminThumb, filterItems, isSection, type Item, type Sort, type Visibility } from "./admin-items.ts";
  import { setHidden, summaries } from "./admin.remote";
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
  const SHORTCUTS = "j/k move ▪ enter open ▪ x select ▪ h hide/unhide ▪ / search ▪ esc close";

  const params = $derived(page.url.searchParams);

  function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
    return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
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
  const items = $derived(filterItems(source, { collection, visibility, type, sort, search: searchText }));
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
    [params.has("c"), params.has("v"), params.has("t"), params.has("s"), params.has("q")].filter(Boolean).length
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

  /**
   * Opens an item from outside the browser (dashboard counts, activity log,
   * data check): shows its collection with every filter cleared and opens it.
   */
  export function reveal(target: Collection, id: string) {
    filter(() =>
      setParams({
        c: target === "sections" ? null : target,
        v: null,
        t: null,
        q: null,
        open: `${target}:${id}`,
      })
    );
    document.querySelector(".workspace")?.scrollIntoView({ behavior: "smooth", block: "start" });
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
    [params.get("c"), params.get("v"), params.get("t"), params.get("s"), params.get("q")].join("|")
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

<section class="paper workbar">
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

      <span class="divider"></span>

      <div class="group">
        {#each VISIBILITIES as option (option)}
          <Chip
            label={option}
            count={option === "all" ? counts.all : option === "visible" ? counts.visible : counts.currentHidden}
            active={visibility === option}
            onclick={() => showVisibility(option)}
          />
        {/each}
      </div>

      <span class="divider"></span>

      <div class="group">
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
    <input
      id="admin-search"
      type="search"
      placeholder="search title, artist or id (or paste a link)"
      value={searchText}
      oninput={(event) => searchFor(event.currentTarget.value)}
    />
    {#if searchText}
      <button class="clear mono" onclick={() => searchFor("")}>clear</button>
    {/if}
  </div>

  {#if collection === "sections"}
    <div class="types">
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

  <p class="hint mono">
    {items.length} shown <span class="keys">▪ {SHORTCUTS}</span>
  </p>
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
          count={option === "all" ? counts.all : option === "visible" ? counts.visible : counts.currentHidden}
          active={visibility === option}
          onclick={() => showVisibility(option)}
        />
      {/each}
    </div>
  </div>

  {#if collection === "sections"}
    <div class="sheet-group">
      <p class="mono label">third</p>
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
      <div class="paper empty">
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
    <button class="stamp" onclick={() => (limit += PAGE)}>show more ({items.length - shown.length} left)</button>
  </div>
{/if}

<style>
  .workbar {
    padding: 14px 16px 16px;
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .groups {
    display: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .group {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px;
  }

  .divider {
    width: 1px;
    height: 16px;
    background: var(--sky-line);
    align-self: center;
  }

  .filters {
    padding: 3px 12px;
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

  .searchrow {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin-top: 8px;
  }

  input[type="search"] {
    width: 100%;
    padding: 6px 0;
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

  .clear {
    flex: none;
    color: var(--ink-soft);
    text-decoration: underline dotted;
    cursor: pointer;
  }

  .clear:hover {
    color: var(--blue);
  }

  .types {
    display: none;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px;
    margin-top: 4px;
  }

  @media (min-width: 880px) {
    .types {
      display: flex;
    }
  }

  .hint {
    margin: 6px 0 0;
    opacity: 0.7;
  }

  .keys {
    display: none;
  }

  @media (min-width: 900px) {
    .keys {
      display: inline;
    }
  }

  .sheet-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sheet-group .label {
    margin: 0;
  }

  .sheet-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 8px;
  }

  .done {
    align-self: flex-start;
    padding: 4px 14px;
    font-size: 0.8125rem;
    cursor: pointer;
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

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: 14px;
    align-content: start;
  }

  .empty {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px;
    padding: 16px 18px;
  }

  .empty p {
    margin: 0;
  }

  .empty .stamp {
    padding: 3px 12px;
    font-size: 0.75rem;
    cursor: pointer;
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
