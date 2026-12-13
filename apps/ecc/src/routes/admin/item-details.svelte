<script lang="ts">
  import type { Collection } from "#lib/types.ts";
  import { isSection, type Item } from "./admin-items.ts";
  import CopyId from "./copy-id.svelte";
  let {
    item,
    onopen,
    onartist,
  }: {
    item: Item;
    onopen: (collection: Collection, id: string) => void;
    onartist: (artist: string) => void;
  } = $props();
  const date = $derived(new Date(item.date).toLocaleString());
</script>

<dl>
  {#if isSection(item)}
    <dt>artist</dt>
    <dd><button class="link" onclick={() => onartist(item.artist)}>{item.artist}</button></dd>
    <dt>type</dt>
    <dd>{item.type}</dd>
  {/if}
  <dt>id</dt>
  <dd><CopyId id={item.id} /></dd>
  <dt>date</dt>
  <dd>{date}</dd>
  <dt>likes</dt>
  <dd>{item.likes}</dd>
  <dt>status</dt>
  <dd>
    {#if !item.hidden}
      visible
    {:else if !isSection(item) && item.hiddenBy?.startsWith("section:")}
      {@const sectionId = item.hiddenBy.slice(8)}
      hidden with section
      <CopyId id={sectionId} onopen={() => onopen("sections", sectionId)} />
    {:else}
      hidden
    {/if}
  </dd>
  {#if isSection(item)}
    <dt>in corpses</dt>
    <dd class="links">
      {#each item.featuredIn as id (id)}
        <CopyId {id} onopen={() => onopen("corpses", id)} />
      {:else}
        none
      {/each}
    </dd>
  {:else}
    <dt>sections</dt>
    <dd class="links">
      {#each Object.entries(item.sections) as [type, id] (type)}
        <button class="link" onclick={() => onopen("sections", id)}>{type}</button>
      {/each}
    </dd>
  {/if}
</dl>

<style>
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 5px 12px;
    font-size: 0.8125rem;
  }

  dt {
    padding-top: 2px;
    font-family: var(--mono);
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  dd {
    overflow-wrap: anywhere;
  }

  .link {
    font-family: var(--mono);
    font-size: 0.75rem;
    color: var(--ink);
    text-decoration: underline dotted;
    cursor: pointer;
  }

  .link:hover {
    color: var(--blue);
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    font-family: var(--mono);
    font-size: 0.75rem;
  }
</style>
