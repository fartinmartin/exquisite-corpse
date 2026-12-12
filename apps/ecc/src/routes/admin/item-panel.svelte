<script lang="ts">
  import type { Collection, Corpse, Section } from "#lib/types.ts";
  import { adminThumb, isSection, publicHref, type Item } from "./admin-items.ts";
  import {
    corpseDeletePreview,
    deleteCorpse,
    deleteSection,
    downloadPaths,
    makeCorpse,
    sectionDeletePreview,
    setHidden,
    updateThumb,
  } from "./admin.remote";
  import CopyId from "./copy-id.svelte";

  /** A status line; `id` is shown click-to-copy between `text` and `after`. */
  type Message = { text: string; id?: string; after?: string };

  type Props = {
    collection: Collection;
    item: Item;
    /** Opens another item (a related section or corpse) in this panel. */
    onopen: (collection: Collection, id: string) => void;
    /** Show only this artist's sections in the browser. */
    onartist: (artist: string) => void;
    onclose: () => void;
  };

  let { collection, item, onopen, onartist, onclose }: Props = $props();

  /**
   * A pending delete, shown before confirming. With a `section`, the corpses
   * are the ones left with a gap; without, the one being deleted.
   */
  let pendingDelete = $state.raw<{ section?: Section; corpses: Corpse[] } | null>(null);
  let busy = $state(false);
  let message = $state.raw<Message | null>(null);

  const date = $derived(new Date(item.date).toLocaleString());

  async function run(action: () => Promise<string | Message>) {
    busy = true;
    message = null;
    try {
      const result = await action();
      message = typeof result === "string" ? { text: result } : result;
    } catch (cause) {
      message = { text: cause instanceof Error ? cause.message : "request failed" };
    } finally {
      busy = false;
    }
  }

  function toggleHidden() {
    const hidden = !item.hidden;
    return run(async () => {
      const { cascaded } = await setHidden({ collection, ids: [item.id], hidden });
      const also = cascaded.length ? ` (and ${cascaded.length} corpse${cascaded.length === 1 ? "" : "s"})` : "";
      return `${hidden ? "hidden" : "visible again"}${also}`;
    });
  }

  function previewDelete() {
    return run(async () => {
      pendingDelete =
        collection === "sections"
          ? await sectionDeletePreview(item.id)
          : { corpses: [await corpseDeletePreview(item.id)] };
      return "check what will be deleted";
    });
  }

  function confirmDelete() {
    pendingDelete = null;
    return run(async () => {
      if (collection === "sections") await deleteSection(item.id);
      else await deleteCorpse(item.id);
      onclose();
      return "deleted";
    });
  }

  function rerender() {
    return run(async () => {
      await updateThumb(item.id);
      return "thumb will re-render on next view";
    });
  }

  function corpseFrom() {
    return run(async () => {
      const { corpseId } = await makeCorpse(item.id);
      onopen("corpses", corpseId);
      return { text: "made corpse", id: corpseId };
    });
  }

  function exportPaths() {
    return run(async () => {
      const { drawing } = await downloadPaths(item.id);
      const blob = new Blob([JSON.stringify(drawing)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${item.id}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
      return { text: "downloaded", id: item.id, after: ".json" };
    });
  }
</script>

<aside class="paper item" data-hidden={item.hidden || undefined}>
  <header>
    <h1>{item.title}</h1>
    <button class="close" onclick={onclose} aria-label="close">✕</button>
  </header>

    <img
      class:corpse={collection === "corpses"}
      src={adminThumb(collection, item)}
      alt={item.title}
      width={540}
      height={collection === "corpses" ? 540 : 180}
    />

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

    <p><a class="squiggle" href={publicHref(item)} target="_blank" rel="noopener">open public page ↗</a></p>

    <div class="actions">
      <button class="stamp" class:good={item.hidden} disabled={busy} onclick={toggleHidden}>
        {item.hidden ? "unhide" : "hide"}
      </button>
      {#if isSection(item)}
        <button class="stamp" disabled={busy} onclick={corpseFrom}>make corpse</button>
        <button class="stamp" disabled={busy} onclick={exportPaths}>download paths</button>
      {:else}
        <button class="stamp" disabled={busy} onclick={rerender}>re-render thumb</button>
      {/if}
      <button class="stamp danger" disabled={busy} onclick={previewDelete}>delete…</button>
    </div>

    {#if pendingDelete}
      {@const count = pendingDelete.corpses.length}
      <div class="delete-preview">
        <h2>
          {#if !pendingDelete.section}
            deletes this corpse. its sections stay.
          {:else if count}
            deletes this section. the {count === 1 ? "corpse" : `${count} corpses`} it's in
            {count === 1 ? "stays" : "stay"}, with that section left empty.
          {:else}
            deletes this section. it isn't in any corpse.
          {/if}
          this can't be undone; hiding can.
        </h2>
        <div class="preview-grid">
          {#if pendingDelete.section}
            <img src={adminThumb("sections", pendingDelete.section)} alt={pendingDelete.section.title} />
          {/if}
          {#each pendingDelete.corpses as corpse (corpse.id)}
            <figure>
              <img src={adminThumb("corpses", corpse)} alt={corpse.title} />
              {#if corpse.hidden}<figcaption>already hidden</figcaption>{/if}
            </figure>
          {/each}
        </div>
        <div class="actions">
          <button class="stamp danger" disabled={busy} onclick={confirmDelete}>delete</button>
          <button class="stamp" onclick={() => (pendingDelete = null)}>cancel</button>
        </div>
      </div>
    {/if}

    {#if message}
      <p class="message mono" role="status">
        {message.text}
        {#if message.id}<CopyId id={message.id} />{message.after}{/if}
      </p>
    {/if}
</aside>

<style>
  .item {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px;
  }

  /* hidden reads as a red stamp on the whole sheet */
  .item[data-hidden] {
    border-color: var(--red);
    box-shadow: 2px 2px 0 0 var(--red);
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: start;
    gap: 12px;
  }

  h1 {
    font-size: 1.125rem;
    font-weight: 600;
    line-height: 1.2;
    overflow-wrap: anywhere;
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

  img {
    width: 100%;
    height: auto;
    background: var(--paper);
    border: 2px solid var(--light-blue);
  }

  img.corpse {
    max-width: 360px;
  }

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

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .actions .stamp {
    flex: 1 1 auto;
    padding: 4px 10px;
    font-size: 0.75rem;
    text-align: center;
  }

  .delete-preview {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 14px;
    border-top: 2px dashed rgba(244, 78, 59, 0.5);
  }

  .delete-preview h2 {
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1.4;
  }

  .preview-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
    gap: 8px;
  }

  .preview-grid img {
    border-width: 1.5px;
  }

  figure {
    margin: 0;
  }

  figcaption {
    font-family: var(--mono);
    font-size: 0.6875rem;
    color: var(--red);
  }

  .message {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--blue);
  }

  .stamp.danger {
    color: var(--red);
    border-color: rgba(244, 78, 59, 0.55);
  }

  .stamp.danger:hover {
    background: rgba(244, 78, 59, 0.06);
  }

  .stamp.good {
    color: #4f7a00;
    border-color: rgba(79, 122, 0, 0.45);
  }
</style>
