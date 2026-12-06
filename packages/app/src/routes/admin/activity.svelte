<script lang="ts">
  import type { Collection } from "@ecc/firestore";
  import { recentActions, undoAction } from "./admin.remote";
  import CopyId from "./copy-id.svelte";

  type Props = {
    /** Opens an item in the browser. */
    onreveal: (collection: Collection, id: string) => void;
  };

  let { onreveal }: Props = $props();

  const LABELS: Record<string, string> = {
    hide: "hid",
    unhide: "unhid",
    delete: "deleted",
    "make-corpse": "made corpse",
    "rerender-thumb": "re-rendered thumb",
    "site-mode": "site mode →",
    "reset-likes": "reset all likes",
    "repair-refs": "repaired references",
  };

  /** How a "make-corpse" entry's detail names its source section. */
  const FROM_SECTION = "from section ";

  const entries = $derived(await recentActions());
  let busy = $state<string | null>(null);
  let message = $state<string | null>(null);

  async function undo(id: string) {
    busy = id;
    message = null;
    try {
      await undoAction(id);
    } catch (cause) {
      message = cause instanceof Error ? cause.message : "undo failed";
    } finally {
      busy = null;
    }
  }
</script>

<section class="paper activity">
  <div class="activity">
    <p class="mono eyebrow">recent activity ▪ {entries.length}</p>
    {#if message}<p class="mono status" role="status">{message}</p>{/if}
    <ol>
      {#each entries as entry (entry.id)}
        <li class:undone={entry.undoneBy}>
          <time datetime={entry.at}>{new Date(entry.at).toLocaleString()}</time>
          <span>
            {entry.undoes ? "undo: " : ""}{LABELS[entry.action] ?? entry.action}
            {#if entry.detail?.startsWith(FROM_SECTION)}
              {FROM_SECTION}<CopyId id={entry.detail.slice(FROM_SECTION.length)} />
            {:else if entry.detail}
              {entry.detail}
            {/if}
            {#each entry.ids as id (id)}
              <CopyId
                {id}
                onopen={entry.collection && entry.action !== "delete"
                  ? () => onreveal(entry.collection!, id)
                  : undefined}
              />
            {/each}
            {#if entry.cascaded?.length}
              <small>(+{entry.cascaded.length} corpse{entry.cascaded.length === 1 ? "" : "s"})</small>
            {/if}
            {#if entry.undoneBy}<small>undone</small>{/if}
          </span>
          {#if entry.undoable}
            <button class="stamp undo" disabled={busy !== null} onclick={() => undo(entry.id)}>
              {busy === entry.id ? "…" : "undo"}
            </button>
          {/if}
        </li>
      {:else}
        <li class="mono">nothing yet</li>
      {/each}
    </ol>
  </div>
</section>

<style>
  .activity {
    padding: 14px 16px 16px;
  }

  .eyebrow {
    margin: 0 0 8px;
  }

  .status {
    margin: 0 0 8px;
    color: var(--red);
  }

  ol {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 0.8125rem;
    max-height: 320px;
    overflow-y: auto;
  }

  li {
    display: grid;
    grid-template-columns: 10.5rem 1fr auto;
    gap: 12px;
    align-items: baseline;
    padding-bottom: 6px;
    border-bottom: 1px dashed var(--sky-line);
  }

  li:last-child {
    border-bottom: none;
  }

  li.undone span {
    color: var(--ink-soft);
  }

  time {
    font-family: var(--mono);
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  span {
    display: flex;
    flex-wrap: wrap;
    gap: 0 6px;
    overflow-wrap: anywhere;
  }

  small {
    font-family: var(--mono);
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  .undo {
    --r: 0deg;
    flex: none;
    padding: 0 8px;
    font-size: 0.6875rem;
    cursor: pointer;
  }

  @media (max-width: 640px) {
    li {
      grid-template-columns: 1fr auto;
    }

    time {
      grid-column: 1 / -1;
    }
  }
</style>
