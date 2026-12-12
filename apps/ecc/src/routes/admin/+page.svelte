<script lang="ts">
  import Seo from "#lib/seo.svelte";
  import type { SiteMode } from "#lib/site-mode.ts";
  import { adminThumb, browseHref } from "./admin-items.ts";
  import { ACTION_LABELS } from "./labels.ts";
  import { recentActions, resetLikes, setSiteMode, siteMode, summaries } from "./admin.remote";

  const MODES: { mode: SiteMode; hint: string }[] = [
    { mode: "open", hint: "anyone can draw" },
    { mode: "read-only", hint: "drawing paused, the gallery stays open" },
    { mode: "closed", hint: "a holding page for everyone" },
  ];

  const site = $derived(await siteMode());
  const data = $derived(await summaries());
  const recent = $derived(await recentActions());
  const newest = $derived(data.corpses.slice(0, 3));

  const counts = $derived({
    corpses: data.corpses.length,
    sections: data.sections.length,
    hidden:
      data.sections.filter((item) => item.hidden).length +
      data.corpses.filter((item) => item.hidden).length,
    likes: [...data.sections, ...data.corpses].reduce((total, item) => total + item.likes, 0),
  });

  /** Non-open modes ask once, inline, instead of a browser confirm(). */
  let pending = $state<SiteMode | null>(null);
  let message = $state<string | null>(null);

  async function run(action: () => Promise<string>) {
    message = null;
    try {
      message = await action();
    } catch (cause) {
      message = cause instanceof Error ? cause.message : "request failed";
    }
  }

  function changeMode(mode: SiteMode) {
    if (mode === "open") return applyMode(mode);
    pending = mode;
  }

  function applyMode(mode: SiteMode) {
    pending = null;
    return run(async () => {
      await setSiteMode(mode);
      return `the site is ${mode} now`;
    });
  }

  function reset() {
    if (!confirm("reset likes on every corpse and section?")) return;
    return run(async () => {
      const { updated } = await resetLikes();
      return `likes reset on ${updated} drawings`;
    });
  }
</script>

<Seo title="admin" noindex />

<div class="desk">
  <section class="paper rail">
    <div class="cell mode-cell" data-mode={site.mode}>
      <p class="mono eyebrow">site</p>
      <p class="state">{site.mode}</p>
      <p class="mono note">
        {#if Date.parse(site.at) === 0}
          default (never changed)
        {:else}
          {site.reason === "budget" ? "by the budget hook" : "by hand"} ▪ {new Date(
            site.at,
          ).toLocaleString()}
        {/if}
      </p>

      <div class="modes" role="group" aria-label="site mode">
        {#each MODES as option (option.mode)}
          <button
            class="stamp mode-stamp"
            class:current={site.mode === option.mode}
            data-mode={option.mode}
            aria-pressed={site.mode === option.mode}
            title={option.hint}
            onclick={() => changeMode(option.mode)}>{option.mode}</button
          >
        {/each}
      </div>

      {#if pending}
        <div class="confirm" role="alert">
          <p class="mono">set the site to {pending}?</p>
          <button class="stamp danger" onclick={() => applyMode(pending!)}>yes</button>
          <button class="stamp" onclick={() => (pending = null)}>no</button>
        </div>
      {/if}
    </div>

    <div class="cell">
      <p class="mono eyebrow">totals</p>
      <div class="stats">
        <a class="stat" href="/admin/browse?c=corpses"
          ><span class="n">{counts.corpses}</span><span class="k">corpses</span></a
        >
        <a class="stat" href="/admin/browse"
          ><span class="n">{counts.sections}</span><span class="k">sections</span></a
        >
        <a class="stat" class:attention={counts.hidden > 0} href="/admin/browse?v=hidden"
          ><span class="n">{counts.hidden}</span><span class="k">hidden</span></a
        >
        <a class="stat" href="/admin/browse?s=likes"
          ><span class="n">{counts.likes}</span><span class="k">likes</span></a
        >
      </div>
    </div>
  </section>

  {#if message}
    <p class="paper message" role="status">{message}</p>
  {/if}

  <div class="cards">
    <section class="paper card">
      <p class="mono eyebrow">browse</p>
      <p class="card-note">{counts.sections} sections ▪ {counts.corpses} corpses</p>
      <div class="thumbs">
        {#each newest as item (item.id)}
          <a href={browseHref("corpses", item.id)}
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

    <section class="paper card">
      <p class="mono eyebrow">recent activity</p>
      <ol class="mini">
        {#each recent.slice(0, 4) as entry (entry.id)}
          <li>
            <time class="mono" datetime={entry.at}>{new Date(entry.at).toLocaleTimeString()}</time>
            <span>{ACTION_LABELS[entry.action] ?? entry.action}</span>
          </li>
        {:else}
          <li class="mono soft">nothing yet</li>
        {/each}
      </ol>
      <a class="squiggle more" href="/admin/activity">all activity</a>
    </section>

    <section class="paper card">
      <p class="mono eyebrow">data check</p>
      <p class="card-note">checks that every corpse has all three sections. read-only.</p>
      <a class="squiggle more" href="/admin/health">open the check</a>
    </section>
  </div>

  <details class="paper tools">
    <summary class="mono">tools</summary>
    <div class="tools-row">
      <button class="stamp danger" onclick={reset}>reset all likes</button>
    </div>
  </details>
</div>

<style>
  .desk {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .eyebrow {
    margin: 0;
  }

  /* one sheet, two jobs: where the site is, and what is in it */
  .rail {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
    padding: 0;
  }

  .cell {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 16px 18px;
    min-width: 0;
  }

  .cell + .cell {
    border-left: 1px dashed var(--sky-line);
  }

  .state {
    margin: 2px 0 2px;
    font-size: 2.1rem;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.05;
  }

  .mode-cell[data-mode="open"] .state {
    color: var(--blue);
  }

  .mode-cell[data-mode="read-only"] .state {
    color: var(--orange);
  }

  .mode-cell[data-mode="closed"] .state {
    color: var(--red);
  }

  .note {
    margin: 0;
  }

  .modes {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 10px;
  }

  .mode-stamp {
    padding: 3px 12px;
    font-size: 0.8125rem;
    --r: -1.5deg;
    cursor: pointer;
  }

  .mode-stamp.current[data-mode="open"] {
    background: var(--blue);
    border-color: var(--blue);
    color: #fff;
  }

  .mode-stamp.current[data-mode="read-only"] {
    background: var(--orange);
    border-color: var(--orange);
    color: #fff;
  }

  .mode-stamp.current[data-mode="closed"] {
    background: var(--red);
    border-color: var(--red);
    color: #fff;
  }

  .confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px 10px;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px dashed var(--sky-line);
  }

  .confirm p {
    margin: 0;
  }

  .confirm .stamp {
    padding: 2px 10px;
    font-size: 0.75rem;
    cursor: pointer;
  }

  .stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px 16px;
    margin-top: 8px;
  }

  .stat {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-decoration: none;
  }

  .stat .n {
    font-size: 1.6rem;
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.01em;
    color: var(--ink);
  }

  .stat .k {
    margin-top: 2px;
    font-family: var(--mono);
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  .stat:hover .n,
  .stat:hover .k {
    color: var(--blue);
  }

  .stat.attention .n {
    color: var(--red);
  }

  .stat:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 3px;
  }

  .message {
    margin: 0;
    padding: 10px 16px;
    font-family: var(--mono);
    font-size: 0.8125rem;
    color: var(--blue);
  }

  .cards {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
    align-items: start;
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px 18px 18px;
    min-width: 0;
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

  .soft {
    color: var(--ink-soft);
  }

  .tools {
    padding: 14px 18px 16px;
  }

  .tools summary {
    cursor: pointer;
    font-size: 0.75rem;
  }

  .tools-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 12px;
  }

  .stamp.danger {
    color: var(--red);
    border-color: rgba(244, 78, 59, 0.55);
  }

  .stamp.danger:hover {
    background: rgba(244, 78, 59, 0.06);
  }

  @media (max-width: 1050px) {
    .cards {
      grid-template-columns: 1fr 1fr;
    }
  }

  @media (max-width: 760px) {
    .cards {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 620px) {
    .rail {
      grid-template-columns: 1fr;
    }

    .cell + .cell {
      border-left: 0;
      border-top: 1px dashed var(--sky-line);
    }
  }
</style>
