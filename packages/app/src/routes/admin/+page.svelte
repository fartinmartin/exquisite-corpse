<script lang="ts">
  import Seo from "#lib/seo.svelte";
  import type { SiteMode } from "#lib/site-mode.ts";
  import type { Collection } from "@ecc/firestore";
  import Activity from "./activity.svelte";
  import Browser from "./browser.svelte";
  import Integrity from "./integrity.svelte";
  import { resetLikes, setSiteMode, siteMode, summaries } from "./admin.remote";

  const MODES: { mode: SiteMode; hint: string }[] = [
    { mode: "open", hint: "anyone can draw" },
    { mode: "read-only", hint: "drawing paused, the gallerys open" },
    { mode: "closed", hint: "a holding page for everyone" },
  ];

  const site = $derived(await siteMode());
  const data = $derived(await summaries());
  const counts = $derived({
    creatures: data.corpses.length,
    sections: data.sections.length,
    hidden: data.sections.filter((item) => item.hidden).length + data.corpses.filter((item) => item.hidden).length,
    hearts: [...data.sections, ...data.corpses].reduce((total, item) => total + item.likes, 0),
  });

  let message = $state<string | null>(null);
  let browser = $state<ReturnType<typeof Browser>>();

  function reveal(collection: Collection, id: string) {
    browser?.reveal(collection, id);
  }

  async function run(action: () => Promise<string>) {
    message = null;
    try {
      message = await action();
    } catch (cause) {
      message = cause instanceof Error ? cause.message : "request failed";
    }
  }

  function changeMode(mode: SiteMode) {
    if (mode !== "open" && !confirm(`set the site to ${mode}?`)) return;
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
  <header class="head">
    <h1>backstage</h1>
    <p class="mono">the club's switchboard ▪ {new Date().toLocaleDateString()}</p>
  </header>

  <div class="dash">
    <section class="paper mode" data-mode={site.mode}>
      <p class="mono eyebrow">site mode</p>
      <p class="state">{site.mode}</p>
      <p class="mono note">
        {#if Date.parse(site.at) === 0}
          default (never changed)
        {:else}
          {site.reason === "budget" ? "set by the budget hook" : "set by hand"} ▪ {new Date(site.at).toLocaleString()}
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
    </section>

    <section class="paper stats">
      <p class="mono eyebrow">at a glance</p>
      <dl>
        <div><dt>creatures</dt><dd>{counts.creatures}</dd></div>
        <div><dt>sections</dt><dd>{counts.sections}</dd></div>
        <div><dt>hidden</dt><dd>{counts.hidden}</dd></div>
        <div><dt>hearts</dt><dd>{counts.hearts}</dd></div>
      </dl>
    </section>
  </div>

  {#if message}
    <p class="paper message" role="status">{message}</p>
  {/if}

  <Browser bind:this={browser} />
  <Activity onreveal={reveal} />
  <Integrity onreveal={reveal} />

  <details class="paper tools">
    <summary class="mono">tools</summary>
    <div class="tools-row">
      <button class="stamp danger" onclick={reset}>reset all likes</button>
      <form method="POST" action="/admin/logout">
        <button class="stamp" type="submit">sign out</button>
      </form>
    </div>
  </details>
</div>

<style>
  .desk {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .head {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 18px;
    margin-bottom: 2px;
  }

  .head h1 {
    font-size: 2rem;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }

  .head p {
    margin: 0;
  }

  .eyebrow {
    margin: 0 0 2px;
  }

  .dash {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
    gap: 16px;
    align-items: stretch;
  }

  .dash > .paper {
    padding: 16px 18px 18px;
  }

  .mode {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .state {
    margin: 2px 0 4px;
    font-size: 2.25rem;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.05;
  }

  .mode[data-mode="open"] .state {
    color: var(--blue);
  }

  .mode[data-mode="read-only"] .state {
    color: var(--orange);
  }

  .mode[data-mode="closed"] .state {
    color: var(--red);
  }

  .note {
    margin: 0;
  }

  /* the three choices: stamps, the current one filled in */
  .modes {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 12px;
  }

  .mode-stamp {
    font-size: 0.8125rem;
    padding: 4px 12px;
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

  .stats dl {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px 18px;
    margin: 10px 0 0;
  }

  .stats dl > div {
    display: flex;
    flex-direction: column-reverse;
    align-items: flex-start;
  }

  .stats dd {
    margin: 0;
    font-size: 1.75rem;
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.01em;
  }

  .stats dt {
    margin-top: 3px;
    font-family: var(--mono);
    font-size: 0.75rem;
    color: var(--ink-soft);
  }

  .message {
    margin: 0;
    padding: 10px 16px;
    font-family: var(--mono);
    font-size: 0.8125rem;
    color: var(--blue);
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

  .tools-row form {
    display: inline-flex;
  }

  .stamp.danger {
    color: var(--red);
    border-color: rgba(244, 78, 59, 0.55);
  }

  .stamp.danger:hover {
    background: rgba(244, 78, 59, 0.06);
  }

  @media (max-width: 760px) {
    .dash {
      grid-template-columns: 1fr;
    }
  }
</style>
