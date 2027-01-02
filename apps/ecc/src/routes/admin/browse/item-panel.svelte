<script lang="ts">
  import ItemDetails from "./item-details.svelte";
  import type { Collection, Corpse, Section } from "#lib/types.ts";
  import { adminThumb } from "../admin-items.ts";
  import { isSection, publicHref, type Item } from "./items.ts";
  import {
    corpseDeletePreview,
    deleteCorpse,
    deleteSection,
    downloadPaths,
    makeCorpse,
    sectionDeletePreview,
    setHidden,
    updateThumb,
  } from "./browse.remote.ts";
  import CopyId from "../copy-id.svelte";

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
      const also = cascaded.length
        ? ` (and ${cascaded.length} corpse${cascaded.length === 1 ? "" : "s"})`
        : "";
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
    data-corpse={collection === "corpses" ? "" : undefined}
    src={adminThumb(collection, item)}
    alt={item.title}
    width={540}
    height={collection === "corpses" ? 540 : 180}
  />

  <ItemDetails {item} {onopen} {onartist} />
  <p>
    <a class="squiggle" href={publicHref(item)} target="_blank" rel="noopener">open public page ↗</a
    >
  </p>

  <div class="actions">
    <button
      class="stamp"
      data-good={item.hidden ? "" : undefined}
      disabled={busy}
      onclick={toggleHidden}
    >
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
          <img
            src={adminThumb("sections", pendingDelete.section)}
            alt={pendingDelete.section.title}
          />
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
    padding: var(--space-lg);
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
    gap: var(--space-md);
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

  img[data-corpse] {
    max-width: 360px;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-sm);
  }

  .actions .stamp {
    flex: 1 1 auto;
    padding: var(--space-xs) 10px;
    font-size: 0.75rem;
    text-align: center;
  }

  .delete-preview {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    padding-top: 14px;
    border-top: 1px solid rgba(244, 78, 59, 0.4);
  }

  .delete-preview h2 {
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1.4;
  }

  .preview-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
    gap: var(--space-sm);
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

  .stamp[data-good] {
    color: var(--success);
    border-color: rgba(79, 122, 0, 0.45);
  }
</style>
