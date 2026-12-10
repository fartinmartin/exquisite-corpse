<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { drawState } from "#lib/draw/state.svelte.ts";
  import Surface from "#lib/draw/surface.svelte";
  import Arrow from "#lib/fresh/arrow.svelte";
  import Done from "./done.svelte";
  import Size from "./size.svelte";
  import Swatches from "./swatches.svelte";

  /* Workshop: the draw page's tools. Lives on the design branch, never promoted. */
  const OPTIONS = {
    c: { title: "colours", values: ["now", "blobs", "crayons", "scribbles", "dabs", "pencils", "chips", "strip"] },
    s: { title: "brush size", values: ["now", "wedge", "dots", "strokes"] },
    d: { title: "done", values: ["circled", "stamp", "tick", "fold"] },
    b: { title: "back", values: ["another third", "switch third", "back", "pick again"] },
  } as const;
  type Key = keyof typeof OPTIONS;
  const KEYS = Object.keys(OPTIONS) as Key[];
  const LETTERS = "abcdefgh";

  // the mix is kept in the address, so one can be opened on another device
  // (shallow navigation doesn't update page.url, so the choice is held here)
  let picked = $state(
    Object.fromEntries(KEYS.map((key) => [key, Math.max(0, LETTERS.indexOf(page.url.searchParams.get(key) || "a"))])) as Record<Key, number>
  );
  const c = $derived(OPTIONS.c.values[picked.c]);
  const s = $derived(OPTIONS.s.values[picked.s]);
  const d = $derived(OPTIONS.d.values[picked.d]);
  const b = $derived(OPTIONS.b.values[picked.b]);

  async function choose(key: Key, index: number) {
    picked[key] = index;
    const url = new URL(location.href);
    for (const each of KEYS) url.searchParams.set(each, LETTERS[picked[each]]);
    await goto(url, { state: page.state, shallow: true, replace: true });
  }

  const MODES = ["draw", "erase", "fill"] as const;
  let said = $state(false);

  onMount(() => drawState.reset());
</script>

<svelte:head>
  <title>exquisite corpse club ▪ tools workshop</title>
</svelte:head>

<main class="lab">
  <div class="paper sheet">
    <div class="flap">someone's top</div>
    <div class="live"><Surface /></div>
    <div class="flap">someone's bottom</div>
  </div>

  <div class="tools">
    <span class="group">
      {#each MODES as mode (mode)}
        <button class="word" aria-pressed={drawState.mode === mode} onclick={() => (drawState.mode = mode)}>{mode}</button>
      {/each}
    </span>
    <Swatches kind={c} />
    <Size kind={s} />
    <span class="group">
      <button class="word" onclick={() => drawState.undo()} disabled={!drawState.canUndo}>undo</button>
      <button class="word" onclick={() => drawState.redo()} disabled={!drawState.canRedo}>redo</button>
      <button class="word" onclick={() => drawState.clear()} disabled={drawState.empty}>clear</button>
    </span>
  </div>

  <div class="below">
    <button class="squiggle back" onclick={() => drawState.clear()}><Arrow back />{b}</button>
    <Done kind={d} disabled={drawState.empty} onclick={() => (said = true)} />
  </div>
  {#if said}<p class="mono said">(signing would come next)</p>{/if}

  {#each KEYS as key (key)}
    <section>
      <h2>{OPTIONS[key].title}</h2>
      <ul>
        {#each OPTIONS[key].values as value, index (value)}
          <li data-on={picked[key] === index || undefined}>
            <button class="stamp use" aria-pressed={picked[key] === index} onclick={() => choose(key, index)}>
              {LETTERS[index]}. {value}{index === 0 ? " (now)" : ""}
            </button>
            <div class="demo">
              {#if key === "c"}
                <Swatches kind={OPTIONS.c.values[index]} />
              {:else if key === "s"}
                <Size kind={OPTIONS.s.values[index]} />
              {:else if key === "d"}
                <Done kind={OPTIONS.d.values[index]} />
                <Done kind={OPTIONS.d.values[index]} disabled />
                <Done kind={OPTIONS.d.values[index]} step="reveal" />
              {:else}
                <span class="squiggle back"><Arrow back />{value}</span>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</main>

<style>
  .lab {
    width: 100%;
    max-width: 760px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .flap {
    height: 28px;
    display: grid;
    place-items: center;
    font-size: 0.75rem;
    color: var(--blue);
    background: repeating-linear-gradient(-45deg, var(--sky) 0 6px, #fff 6px 12px);
  }

  .live {
    box-shadow: 0 0 0 2px var(--yellow);
  }

  .tools,
  .group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
  }

  .tools {
    gap: 16px 30px;
  }

  .group {
    gap: 12px;
  }

  .word {
    position: relative;
    min-height: 32px;
    padding: 2px 4px;
    font-family: var(--mono);
    font-variation-settings: var(--mono-axes);
    font-size: 0.875rem;
    color: var(--ink-soft);
  }

  .word:disabled {
    color: var(--off);
  }

  .word[aria-pressed="true"] {
    color: var(--ink);
  }

  .word[aria-pressed="true"]::before {
    content: "";
    position: absolute;
    inset: 0 -6px;
    border: 1.5px solid var(--ink);
    border-radius: 48% 52% 45% 55% / 55% 45% 58% 42%;
    rotate: -3deg;
  }

  @media (pointer: coarse) {
    .word {
      min-height: 44px;
    }
  }

  .below {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 52px;
  }

  .back {
    display: inline-flex;
    align-items: center;
    font-family: var(--mono);
    font-variation-settings: var(--mono-axes);
    font-size: 0.8125rem;
  }

  .said {
    text-align: right;
  }

  section {
    margin-top: 24px;
  }

  h2 {
    margin-bottom: 16px;
    font-weight: 600;
    font-size: 1.25rem;
  }

  ul {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  li {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }

  .lab .use[aria-pressed="true"] {
    color: #fff;
    background: var(--blue);
  }

  .demo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px 28px;
    min-height: 52px;
  }
</style>
