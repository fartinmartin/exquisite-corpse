<script lang="ts">
  import { adminThumb, browseHref } from "./admin-items.ts";
  import { ACTION_LABELS } from "./labels.ts";
  import { recentActions, type summaries } from "./admin.remote";
  let { data }: { data: Awaited<ReturnType<typeof summaries>> } = $props();
  const recent = $derived(await recentActions());
  const newest = $derived(data.corpses.slice(0, 3));
</script>

<div class="cards">
  <section class="card">
    <p class="mono eyebrow">browse</p>
    <p class="card-note">{data.sections.length} sections ▪ {data.corpses.length} corpses</p>
    <div class="thumbs">
      {#each newest as item (item.id)}
        <a href={browseHref("corpses", { id: item.id })}
          ><img
            src={adminThumb("corpses", item)}
            alt={item.title}
            loading="lazy"
            width={540}
            height={540}
          /></a
        >
      {/each}
    </div>
    <a class="squiggle more" href="/admin/browse">open the browser</a>
  </section>

  <section class="card">
    <p class="mono eyebrow">recent activity</p>
    <ol class="mini">
      {#each recent.slice(0, 4) as entry (entry.id)}
        <li>
          <time class="mono" datetime={entry.at}
            >{new Date(entry.at).toLocaleTimeString([], { timeStyle: "short" })}</time
          >
          <span title={entry.detail ?? undefined}>
            {entry.undoes ? "undo: " : ""}{ACTION_LABELS[entry.action] ?? entry.action}
            {#if entry.detail}{entry.detail}{/if}
            {#if entry.ids.length}<code
                >{entry.ids[0]!.slice(0, 8)}{entry.ids.length > 1
                  ? ` +${entry.ids.length - 1}`
                  : ""}</code
              >{/if}
          </span>
        </li>
      {:else}
        <li class="mono soft">nothing yet</li>
      {/each}
    </ol>
    <a class="squiggle more" href="/admin/activity">all activity</a>
  </section>

  <section class="card">
    <p class="mono eyebrow">data check</p>
    <p class="card-note">checks that every corpse has all three sections. read-only.</p>
    <a class="squiggle more" href="/admin/health">open the check</a>
  </section>
</div>

<style>
  .cards {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0;
    align-items: stretch;
    padding-bottom: 24px;
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 24px;
    min-width: 0;
  }

  .card:first-child {
    padding-left: 0;
  }

  .card:last-child {
    padding-right: 0;
  }

  .card + .card {
    border-left: 1px dashed var(--sky-line);
  }

  .card-note {
    margin: 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--ink-soft);
  }

  .thumbs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }

  .thumbs img {
    display: block;
    width: 100%;
    height: auto;
    border: 2px solid var(--light-blue);
    background: var(--paper);
  }

  .more {
    align-self: flex-start;
    margin-top: auto;
    font-size: 0.75rem;
  }

  .mini {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 5px;
    margin: 0;
    font-size: 0.8125rem;
  }

  .mini li {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
  }

  .mini time {
    flex: none;
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  .mini span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mini code {
    font-family: var(--mono);
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  .soft {
    color: var(--ink-soft);
  }

  .eyebrow {
    margin: 0;
  }

  /* one sheet, two jobs: where the site is, and what is in it */
  @media (max-width: 1050px) {
    .cards {
      grid-template-columns: 1fr;
      gap: 24px;
    }

    .card,
    .card:first-child,
    .card:last-child {
      padding: 0;
    }

    .card + .card {
      padding-top: 24px;
      border-left: 0;
      border-top: 1px dashed var(--sky-line);
    }
  }
</style>
