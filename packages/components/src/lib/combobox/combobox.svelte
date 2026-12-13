<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";
  import { onDestroy } from "svelte";
  import type { Suggestion } from "./types.ts";

  type Props = {
    /** The remote form's field attributes (`login.fields.handle.as("text")`). */
    input: HTMLInputAttributes;
    normalizeQuery: (raw: string) => string | null;
    cached: (query: string) => Suggestion[] | undefined;
    search: (query: string, signal: AbortSignal) => Promise<Suggestion[]>;
    field?: HTMLInputElement;
  };

  let { input, normalizeQuery, cached: lookup, search, field = $bindable() }: Props = $props();

  const listId = $props.id();
  let open = $state(false);
  let suggestions = $state<Suggestion[]>([]);
  let active = $state(-1);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: AbortController | undefined;

  const expanded = $derived(open && suggestions.length > 0);

  /** Typing asks the service after a short pause; a newer keystroke cancels the older request. */
  function typed(event: Event) {
    clearTimeout(timer);
    inflight?.abort();
    active = -1;
    const query = normalizeQuery((event.currentTarget as HTMLInputElement).value);
    if (!query) {
      suggestions = [];
      return;
    }
    const cached = lookup(query);
    if (cached) {
      show(cached);
      return;
    }
    timer = setTimeout(async () => {
      const controller = new AbortController();
      inflight = controller;
      const found = await search(query, controller.signal);
      if (!controller.signal.aborted) show(found);
    }, 120);
  }

  function show(found: Suggestion[]) {
    suggestions = found;
    open = found.length > 0;
    active = -1;
  }

  function close() {
    clearTimeout(timer);
    inflight?.abort();
    open = false;
    active = -1;
  }

  /** Fill the field with the handle (no @) and keep focus; the form hears it as typing. */
  function select(suggestion: Suggestion) {
    if (field) {
      field.value = suggestion.handle;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.focus();
    }
    clearTimeout(timer);
    inflight?.abort();
    suggestions = [];
    close();
  }

  function keydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      if (expanded) {
        // only close the list: don't also dismiss the sign-in box around it
        event.preventDefault();
        event.stopPropagation();
        close();
      }
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (suggestions.length === 0) return;
      event.preventDefault();
      if (!open) {
        open = true;
        return;
      }
      const step = event.key === "ArrowDown" ? 1 : -1;
      // -1 is "nothing highlighted" (the input itself); the ends wrap through it
      const last = suggestions.length - 1;
      active = step > 0 ? (active >= last ? -1 : active + 1) : active <= -1 ? last : active - 1;
      return;
    }
    if (event.key === "Enter" && expanded && active >= 0) {
      // choosing a row; submitting is for when nothing is highlighted
      event.preventDefault();
      select(suggestions[active]!);
    }
  }

  onDestroy(() => {
    clearTimeout(timer);
    inflight?.abort();
  });
</script>

<div class="combo">
  <input
    {...input}
    bind:this={field}
    role="combobox"
    aria-expanded={expanded}
    aria-controls={listId}
    aria-autocomplete="list"
    aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
    oninput={typed}
    onkeydown={keydown}
    onblur={close}
  />
  {#if expanded}
    <!-- mousedown, not click: it fires before the input's blur closes the list -->
    <ul class="list" id={listId} role="listbox" aria-label="matching handles">
      {#each suggestions as suggestion, index (suggestion.did)}
        <li
          id={`${listId}-${index}`}
          role="option"
          aria-selected={index === active}
          data-active={index === active || undefined}
          onmousedown={(event) => {
            event.preventDefault();
            select(suggestion);
          }}
          onmousemove={() => (active = index)}
        >
          {#if suggestion.avatar}
            <img class="avatar" src={suggestion.avatar} alt="" loading="lazy" />
          {:else}
            <span class="avatar" aria-hidden="true"></span>
          {/if}
          <span class="handle">{suggestion.handle}</span>
          {#if suggestion.displayName}<span class="name">{suggestion.displayName}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .combo {
    position: relative;
  }

  /* like the account menu: paper, light-blue edge, hard blue shadow; kept inside a narrow screen */
  .list {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 3;
    box-sizing: border-box;
    width: max-content;
    min-width: 100%;
    max-width: min(22rem, calc(100vw - 2 * var(--gutter, 24px)));
    margin: 0;
    padding: 4px;
    list-style: none;
    background: var(--paper);
    border: 2px solid var(--tone-blue-border);
    box-shadow: 2px 2px 0 0 var(--tone-blue-shadow);
  }

  li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 5px 8px;
    font-size: 0.875rem;
    cursor: pointer;
  }

  li[data-active] {
    background: rgba(0, 100, 255, 0.06);
    box-shadow: inset 2px 0 0 var(--blue);
  }

  .avatar {
    flex: none;
    width: 22px;
    height: 22px;
    object-fit: cover;
    background: var(--sky);
    border-radius: 3px;
  }

  .handle {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.8125rem;
    color: var(--ink-soft);
  }
</style>
