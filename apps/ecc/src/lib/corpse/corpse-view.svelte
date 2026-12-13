<script lang="ts">
  import { onDestroy } from "svelte";
  import { goto, preloadCode } from "$app/navigation";
  import { page } from "$app/state";
  import type { CorpseWithSections } from "#lib/types.ts";
  import { playbackPlan } from "#lib/corpse/playback.ts";
  import { LABELS, TYPES } from "#lib/corpse/types.ts";
  import { anotherCorpseId, getCorpse } from "#lib/corpses.remote.ts";
  import Actions from "./actions.svelte";
  import CorpseSheet from "./corpse-sheet.svelte";
  import { learned } from "#lib/site/learned.svelte.ts";
  import { Swap } from "@ecc/components/swap";
  import { swipe } from "#lib/site/swipe.ts";
  import { toss, type Side } from "#lib/site/toss.ts";

  type Props = { corpse: CorpseWithSections };

  let { corpse }: Props = $props();

  /*
   * One view for a corpse, on home (a random one, URL stays / so a
   * reload deals a new one) and on its own page. "random" (internally
   * `another`) navigates to the next corpse's own URL, so every corpse you
   * land on is shareable and the back button walks back through them.
   */
  const href = $derived(corpse.href);

  /** Arriving straight from the draw page: the section this visitor just drew. */
  const drawn = $derived(page.state.drawn);

  let turned = $state(false);

  /*
   * Playback (the old site's): watch the corpse being drawn again, section by
   * section in the order the artists drew them. Turns the sheet face up first.
   */
  let replayKey = $state(0);
  let replaying = $state(false);
  let replayTimer: ReturnType<typeof setTimeout> | undefined;

  function replay() {
    turned = false;
    replayKey += 1;
    replaying = true;
    clearTimeout(replayTimer);
    replayTimer = setTimeout(() => (replaying = false), playbackPlan(corpse.panels).total + 200);
  }

  onDestroy(() => clearTimeout(replayTimer));
  let dealing = $state(false);
  let failed = $state(false);

  // A new corpse arrives face up, and not mid-replay.
  $effect.pre(() => {
    void corpse.id;
    turned = false;
    replayKey = 0;
    replaying = false;
  });

  /*
   * A first visit to home asks for one thing: turn the drawing over. The
   * buttons wait until that's happened (their space is kept, with the hint in
   * it). Other corpse pages always have them.
   */
  const home = $derived(page.route.id === "/(site)");
  const waiting = $derived(home && learned.needs("turn"));

  // Turning a sheet over once is enough to know how.
  $effect(() => {
    if (turned) learned.learn("turn");
  });

  /*
   * The next corpse, dealt ahead of time: a beat after one settles, pick
   * the next id and load its drawings, so "another" (and →) can toss
   * straight away instead of waiting on two round trips. Holding the query
   * keeps it in the client cache until the corpse page asks for it.
   */
  let upcoming: { from: string; id: string; corpse: ReturnType<typeof getCorpse> } | null = null;

  $effect(() => {
    const current = corpse.id;
    upcoming = null;
    const timer = setTimeout(async () => {
      try {
        const id = await anotherCorpseId(current);
        if (corpse.id !== current) return;
        const next = { from: current, id, corpse: getCorpse(id) };
        upcoming = next;
        await Promise.all([next.corpse, preloadCode("/(site)/corpse/[rkey]")]);
      } catch {
        upcoming = null; // "another" falls back to asking when pressed
      }
    }, 1000);
    return () => clearTimeout(timer);
  });

  /**
   * Deals a random corpse, which comes in from `from`: the side the finger
   * (or arrow key) brings it from, or either one for the button.
   */
  async function another(from: Side = Math.random() < 0.5 ? "left" : "right") {
    if (dealing) return;
    dealing = true;
    failed = false;
    try {
      const id = upcoming?.from === corpse.id ? upcoming.id : await anotherCorpseId(corpse.id);
      // Leaving home: pin its history entry to this corpse, so back returns
      // to it rather than dealing a different random one.
      if (page.route.id === "/(site)")
        await goto(href, { state: { pinned: corpse.id }, shallow: true, replace: true });
      toss.next = from;
      await goto(`/corpse/${id}`, { state: { another: from } });
    } catch {
      failed = true;
    } finally {
      dealing = false;
    }
  }

  // → and ← both deal another, brought in from that side. Back is the browser's.
  function keydown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable]")) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      void another(event.key === "ArrowRight" ? "right" : "left");
    }
  }
</script>

<svelte:window onkeydown={keydown} />

<main class="corpse middle">
  <!-- swipe the sheet either way to deal another, which follows your finger in -->
  <div
    class="swipe-area"
    {@attach swipe({
      left: () => another("right"),
      right: () => another("left"),
      follow: true,
      fade: "out",
      key: corpse.id,
    })}
  >
    <CorpseSheet {corpse} bind:turned {drawn} {replayKey} />
  </div>

  <div class="below">
    <h1>{corpse.title}</h1>
    {#if drawn}<p class="mono drew">you drew the {LABELS[drawn]}</p>{/if}
    <div
      class="controls"
      data-waiting={waiting || undefined}
      data-unsure={(home && !learned.loaded) || undefined}
    >
      <Actions
        collection="corpses"
        id={corpse.id}
        uri={corpse.uri}
        likes={corpse.likes}
        drawings={TYPES.flatMap((type) => corpse.panels[type]?.drawing ?? [])}
        filename={`${corpse.title}.png`}
        {href}
      >
        <button
          class="stamp"
          style:--r="1.5deg"
          onclick={replay}
          disabled={replaying}
          aria-label="replay: watch it being drawn"
        >
          <Swap labels={["replay", "…"]} active={replaying ? 1 : 0} />
        </button>
        <button
          class="stamp"
          style:--r="-1.5deg"
          onclick={() => another()}
          disabled={dealing}
          aria-label="a random corpse"
          aria-keyshortcuts="ArrowLeft ArrowRight"
        >
          <Swap labels={["random", "…"]} active={dealing ? 1 : 0} />
        </button>
      </Actions>
      {#if learned.needs("turn")}<p class="mono hint">tap the drawing to see who drew it</p>{/if}
    </div>
    {#if failed}<p class="mono">couldn't find one, try again?</p>{/if}
  </div>
</main>

<style>
  .corpse {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 28px;
  }

  /* named for the toss between corpses ((site)/+layout.svelte) */
  .swipe-area {
    display: flex;
    justify-content: center;
    width: 100%;
  }

  .swipe-area > :global(.turnable) {
    view-transition-name: corpse;
  }

  .below {
    view-transition-name: corpse-meta;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    text-align: center;
  }

  h1 {
    font-weight: 600;
    font-size: clamp(1.75rem, 5vw, 2.75rem);
    letter-spacing: -0.035em;
    line-height: 1.05;
  }

  .controls {
    display: grid;
    justify-items: center;
    gap: 10px;
  }

  .controls :global(.actions) {
    margin-top: 6px;
    justify-content: center;
    /* arriving after the first turn: once the sheet is most of the way over */
    transition:
      visibility 0s 600ms,
      opacity 300ms ease 600ms,
      translate 300ms ease 600ms;
  }

  /* before the page knows who's visiting, app.html's early check decides */
  .controls[data-waiting] :global(.actions),
  :global(html[data-first-visit]) .controls[data-unsure] :global(.actions) {
    visibility: hidden;
    opacity: 0;
    translate: 0 6px;
    transition: none;
  }

  .controls[data-waiting] > :global(*) {
    grid-area: 1 / 1;
    align-self: center;
  }

  .drew {
    margin-top: -4px;
  }
</style>
