<script lang="ts">
  import DashboardCards from "./dashboard-cards.svelte";
  import Seo from "#lib/seo.svelte";
  import type { SiteMode } from "#lib/site-mode.ts";
  import { browseHref } from "./admin-items.ts";
  import { setSiteMode, siteMode, summaries } from "./admin.remote";

  const MODES: { mode: SiteMode; hint: string }[] = [
    { mode: "open", hint: "anyone can draw" },
    { mode: "read-only", hint: "drawing paused, the gallery stays open" },
    { mode: "closed", hint: "a holding page for everyone" },
  ];

  const site = $derived(await siteMode());
  const data = $derived(await summaries());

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
</script>

<Seo title="admin" noindex />

<div class="desk">
  <section class="rail">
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
            data-current={site.mode === option.mode ? "" : undefined}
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
        <a class="stat" href="/admin/browse?v=hidden"
          ><span class="n">{counts.hidden}</span><span class="k">hidden</span></a
        >
        <a class="stat" href="/admin/browse?s=likes"
          ><span class="n">{counts.likes}</span><span class="k">likes</span></a
        >
      </div>
    </div>
  </section>

  {#if message}
    <p class="message" role="status">{message}</p>
  {/if}

  <DashboardCards {data} />
</div>

<style>
  .desk {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xl);
  }

  .eyebrow {
    margin: 0;
  }

  /* one sheet, two jobs: where the site is, and what is in it */
  .rail {
    display: grid;
    /* the same three columns as the cards below, so the totals sit over "data check" */
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-xl) var(--space-2xl);
  }

  .cell {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    min-width: 0;
  }

  .cell:first-child {
    grid-column: span 2;
  }

  .state {
    margin: 0;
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
    gap: var(--space-md);
    margin-top: var(--space-md);
  }

  .mode-stamp {
    padding: var(--space-xs) var(--space-md);
    font-size: 0.8125rem;
    --r: -1.5deg;
    cursor: pointer;
  }

  .mode-stamp[data-current][data-mode="open"] {
    background: var(--blue);
    border-color: var(--blue);
    color: #fff;
  }

  .mode-stamp[data-current][data-mode="read-only"] {
    background: var(--orange);
    border-color: var(--orange);
    color: #fff;
  }

  .mode-stamp[data-current][data-mode="closed"] {
    background: var(--red);
    border-color: var(--red);
    color: #fff;
  }

  .confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-sm) var(--space-md);
    margin-top: var(--space-md);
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
    gap: var(--space-md) var(--space-lg);
    margin-top: var(--space-sm);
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
    margin-top: var(--space-xs);
    font-family: var(--mono);
    font-size: 0.6875rem;
    color: var(--ink-soft);
  }

  .stat:hover .n,
  .stat:hover .k {
    color: var(--blue);
  }

  .stat:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 3px;
  }

  .message {
    margin: 0;
    padding: 0;
    font-family: var(--mono);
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

  @media (max-width: 620px) {
    .rail {
      grid-template-columns: 1fr;
    }

    .cell:first-child {
      grid-column: auto;
    }
  }
</style>
