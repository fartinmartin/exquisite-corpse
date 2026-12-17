<script lang="ts">
  import DashboardCards from "./dashboard-cards.svelte";
  import Seo from "#lib/seo.svelte";
  import type { SiteMode } from "#lib/site-mode.ts";
  import { browseHref } from "./admin-items.ts";
  import { resetLikes, setSiteMode, siteMode, summaries } from "./admin.remote";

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

  let resetPending = $state(false);

  function reset() {
    resetPending = false;
    return run(async () => {
      const { updated } = await resetLikes();
      return `likes reset on ${updated} drawings`;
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
  <details class="tools">
    <summary class="mono">tools</summary>
    <div class="tools-row">
      {#if resetPending}
        <p class="mono confirm-text">clear the Firestore-era like counts on every drawing?</p>
        <button class="stamp danger" onclick={reset}>yes, reset</button>
        <button class="stamp" onclick={() => (resetPending = false)}>no</button>
      {:else}
        <button class="stamp danger" onclick={() => (resetPending = true)}>reset all likes</button>
      {/if}
    </div>
  </details>
</div>

<style>
  .desk {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .eyebrow {
    margin: 0;
  }

  /* one sheet, two jobs: where the site is, and what is in it */
  .rail {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
    padding: 0 0 24px;
    border-bottom: 1px dashed var(--sky-line);
  }

  .cell {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .cell + .cell {
    padding-left: 24px;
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

  .tools {
    padding: 16px 0 0;
    border-top: 1px dashed var(--sky-line);
  }

  .tools summary {
    cursor: pointer;
    font-size: 0.75rem;
  }

  .confirm-text {
    margin: 0;
  }

  .tools-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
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

  @media (max-width: 620px) {
    .rail {
      grid-template-columns: 1fr;
    }

    .cell + .cell {
      padding: 16px 0 0;
      border-left: 0;
      border-top: 1px dashed var(--sky-line);
    }
  }
</style>
