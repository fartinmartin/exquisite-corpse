<script lang="ts">
  import { beforeNavigate, goto } from "$app/navigation";
  import Seo from "#lib/seo.svelte";
  import type { SectionType } from "#lib/types.ts";
  import type { DrawingData } from "@ecc/lexicons";
  import Peek from "#lib/corpse/peek.svelte";
  import { LABELS, TYPES } from "#lib/corpse/types.ts";
  import { drawState, GUEST_HANDLE_COOKIE } from "#lib/draw/state.svelte.ts";
  import Surface from "#lib/draw/surface.svelte";
  import { getSiblings, randomTitle, saveDrawing, type Sibling } from "./draw.remote";
  import Arrow from "#lib/fresh/arrow.svelte";
  import Circled from "#lib/fresh/circled.svelte";
  import { brushCursor } from "#lib/fresh/brush-cursor.ts";
  import Tools from "#lib/fresh/tools.svelte";
  import { hand } from "#lib/fresh/hand.svelte.ts";
  import { learned } from "#lib/fresh/learned.svelte.ts";
  import { MediaQuery } from "svelte/reactivity";
  import Swap from "#lib/fresh/swap.svelte";
  import { doodles as doodleState } from "#lib/fresh/doodle-settings.svelte.ts";
  import { pausedMessage } from "#lib/site-mode.ts";
  import { viewer } from "#lib/viewer.svelte.ts";
  import type { PageData } from "./$types";

  type Step = "pick" | "draw" | "sign";

  let { data }: { data: PageData } = $props();
  /** The site can be closed from /admin; drawing waits, looking carries on. */
  const paused = $derived(data.site.mode !== "open");

  let step = $state<Step>("pick");
  let section = $state<SectionType | null>(null);
  let siblings = $state<Partial<Record<SectionType, Sibling>>>({});
  let loading = $state(false);
  let failed = $state<string | null>(null);

  let title = $state("");
  let artist = $state("");
  let rememberedArtist = $state("anonymous");
  let saving = $state(false);
  let corpseId = $state<string | null>(null);
  let sheet = $state<HTMLElement>();
  let liveWidth = $state(0);

  /*
   * Centring. The pick step centres like any one-sheet page (.middle). The
   * later steps keep the drawing step's top, so the sheet doesn't jump when
   * the tools give way to the naming sentence (and the section zooms out from
   * where you drew it). So the draw step is centred by measuring it once.
   */
  let main = $state<HTMLElement>();
  let stageTop = $state(0);
  let innerHeight = $state(800);

  $effect(() => {
    if (step !== "draw" || !main) return;
    const element = main;
    const place = () => {
      const contentTop = (element.parentElement?.getBoundingClientRect().top ?? 0) + window.scrollY;
      // 64px: the content's bottom padding, matching .middle pages
      stageTop = Math.max(
        0,
        Math.round((innerHeight - contentTop - 64 - element.offsetHeight) / 2),
      );
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  });

  /** The cursor over the drawing previews the brush (canvas-paint draws on a 1080-wide canvas). */
  const cursor = $derived(
    brushCursor({
      mode: drawState.mode,
      size: drawState.size,
      color: drawState.color,
      scale: liveWidth / 1080,
    }),
  );

  let stuck = $state(false);
  /** Saved: leaving now is expected, not a lost drawing. */
  let saved = $state(false);

  const dirty = $derived((step === "draw" || step === "sign") && !drawState.empty && !saved);

  $effect(() => {
    const match = document.cookie.match(new RegExp(`(?:^|; )${GUEST_HANDLE_COOKIE}=([^;]*)`));
    rememberedArtist = match ? decodeURIComponent(match[1]) : "anonymous";
    drawState.reset();
  });

  // Drawing mode: the doodles get out of the way, and return for the unfold.
  $effect(() => {
    doodleState.scattered = step === "draw" || step === "sign";
    return () => (doodleState.scattered = false);
  });

  // Phones draw best on their side (the 3:1 strip triples in size). In
  // portrait, suggest it once; seeing landscape while drawing counts as learned.
  const phonePortrait = new MediaQuery(
    "(pointer: coarse) and (max-width: 719px) and (orientation: portrait)",
  );
  const phoneLandscape = new MediaQuery(
    "(pointer: coarse) and (max-height: 500px) and (orientation: landscape)",
  );
  $effect(() => {
    if (step === "draw" && phoneLandscape.current) learned.learn("sideways");
  });

  // While drawing, the page can't scroll or bounce (no pull-to-refresh wiping a drawing).
  $effect(() => {
    if (step !== "draw") return;
    const html = document.documentElement;
    const previous = html.style.overscrollBehavior;
    html.style.overscrollBehavior = "none";
    return () => (html.style.overscrollBehavior = previous);
  });

  beforeNavigate(({ cancel, type }) => {
    if (!dirty) return;
    // For "leave" (reload, tab close, external link) cancel() asks the browser
    // to show its own "leave site?" prompt.
    if (type === "leave") return cancel();
    if (!confirm("leave without saving?")) cancel();
  });

  async function pick(type: SectionType) {
    section = type;
    step = "draw";
    loading = true;
    failed = null;
    drawState.reset();
    try {
      const [panels, words] = await Promise.all([getSiblings(type), randomTitle()]);
      siblings = panels;
      title = words;
    } catch (cause) {
      failed = cause instanceof Error ? cause.message : "couldn't load the other sections";
    } finally {
      loading = false;
    }
  }

  function restart() {
    if (dirty && !confirm("start over?")) return;
    step = "pick";
    section = null;
    siblings = {};
    corpseId = null;
    saved = false;
    stuck = false;
    drawState.reset();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const paint = drawState.paint;
    if (!paint || !section || saving) return;
    saving = true;
    failed = null;
    try {
      const drawing = paint.save() as unknown as DrawingData;
      // Thumbnails are rendered on the server from the saved drawings (/thumbs).
      const result = await saveDrawing({
        type: section,
        title: title.trim() || "untitled",
        artist: artist.trim(),
        drawing,
        siblings: { top: siblings.top?.uri, mid: siblings.mid?.uri, bot: siblings.bot?.uri },
      });
      corpseId = result.corpseId;
      saved = true;
      // Straight to the corpse page: this section zooms into its slot there
      // (view transition `drawn-section`), then the corpse unfolds around it.
      try {
        await goto(`/corpse/${result.corpseId}`, { state: { drawn: section } });
      } catch {
        stuck = true; // offer the link instead
      }
    } catch (cause) {
      failed = cause instanceof Error ? cause.message : "that didn't save. try again?";
    } finally {
      saving = false;
    }
  }

  function keydown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if ((event.target as HTMLElement)?.tagName === "INPUT") return;

    if (step === "pick") {
      const type = ({ "1": "top", "2": "mid", "3": "bot" } as const)[event.key as "1" | "2" | "3"];
      if (type) void pick(type);
      return;
    }
  }

  /** Neighbours: which edge faces the live section, and whether a sliver shows. */
  function fold(type: SectionType) {
    const here = TYPES.indexOf(section!);
    const there = TYPES.indexOf(type);
    return {
      edge: there < here ? ("bottom" as const) : ("top" as const),
      sliver: Math.abs(there - here) === 1,
    };
  }
</script>

<Seo title="draw" />

<svelte:window onkeydown={keydown} bind:innerHeight />

<main
  class="draw"
  data-step={step}
  data-hand={hand.side}
  class:middle={paused || step === "pick"}
  bind:this={main}
  style:margin-top={paused || step === "pick" ? undefined : `${stageTop}px`}
>
  {#if paused}
    <div class="paper paused">
      <p>{pausedMessage(data.site)} <a class="squiggle" href="/gallery">see the gallery</a></p>
    </div>
  {:else if step === "pick" || !section}
    <h1>pick a section</h1>
    <div class="paper sheet pick">
      {#each TYPES as type (type)}
        <button onclick={() => pick(type)}>{LABELS[type]}</button>
      {/each}
    </div>
    <p class="mono">someone else has drawn the other two</p>
  {:else}
    <div class="paper sheet" data-step={step} bind:this={sheet}>
      {#each TYPES as type (type)}
        {#if type === section}
          <div
            class="live"
            bind:clientWidth={liveWidth}
            style:--brush={cursor}
            style:view-transition-name={saving || saved ? "drawn-section" : undefined}
          >
            <Surface locked={step !== "draw" || loading} />
          </div>
        {:else}
          {@const { edge, sliver } = fold(type)}
          <Peek {type} drawing={siblings[type]?.drawing} {edge} {sliver} open={false}>
            {loading
              ? "…"
              : siblings[type]
                ? `someone's ${LABELS[type]}`
                : `no ${LABELS[type]} yet`}
          </Peek>
        {/if}
      {/each}
    </div>

    {#if failed}<p class="mono error">{failed}</p>{/if}

    {#if step === "draw"}
      {#if phonePortrait.current && learned.needs("sideways")}
        <p class="mono hint sideways">↻ turn your phone sideways for more room</p>
      {/if}
      <Tools enabled={!loading} ondone={() => (step = "sign")} />

      <div class="below">
        <button class="squiggle mono-link" onclick={restart}><Arrow back />back</button>
        <button class="stamp" disabled={drawState.empty} onclick={() => (step = "sign")}
          >done <Arrow /></button
        >
      </div>
    {:else if step === "sign"}
      <form class="sentence" onsubmit={save}>
        this {LABELS[section]} is called
        <input
          bind:value={title}
          maxlength="40"
          aria-label="title"
          size={Math.max(8, title.length)}
        />
        by
        {#if viewer.user}
          <!-- signed in: the section is saved in your own repo, under your handle -->
          <span class="signed-as">@{viewer.user.handle}</span>
        {:else}
          <input
            bind:value={artist}
            maxlength="30"
            aria-label="artist name"
            placeholder={rememberedArtist}
            size={Math.max(8, (artist || rememberedArtist).length)}
          />
        {/if}
        <button class="circled" type="submit" disabled={saving}
          ><Swap labels={["save", "…"]} active={saving ? 1 : 0} /> <Arrow /><Circled /></button
        >
      </form>
      <button class="squiggle mono-link" onclick={() => (step = "draw")}
        ><Arrow back />keep drawing</button
      >
    {/if}
  {/if}

  {#if !paused && corpseId && stuck}
    <div class="below">
      <button class="squiggle mono-link" onclick={restart}>draw another</button>
      <a class="circled done" href={`/corpse/${corpseId}`}>see it <Arrow /><Circled /></a>
    </div>
  {/if}
</main>

<style>
  .draw {
    width: 100%;
    max-width: 760px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 24px;
  }

  h1 {
    font-weight: 600;
    font-size: clamp(1.75rem, 4vw, 2.5rem);
    letter-spacing: -0.03em;
  }

  .sheet {
    position: relative;
    width: 100%;
    max-width: 760px;
    transition: max-width 700ms cubic-bezier(0.77, 0, 0.175, 1);
  }

  .pick {
    display: flex;
    flex-direction: column;
    /* square: fit the height too (iPad landscape), under the header, title and note */
    width: min(100%, 520px, calc(100svh - 260px));
  }

  .pick button {
    aspect-ratio: 3 / 1;
    text-align: center;
    font-size: clamp(1.25rem, 3vw, 1.75rem);
    font-weight: 500;
    color: var(--ink-soft);
    transition:
      background-color 150ms,
      color 150ms;
  }

  .pick button + button {
    border-top: 1px dashed var(--light-blue);
  }

  .pick button:hover,
  .pick button:focus-visible {
    color: var(--ink);
    background: rgba(252, 218, 0, 0.25);
    outline: none;
  }

  /* over the drawing, the cursor is the brush */
  .live :global(canvas) {
    cursor: var(--brush);
  }

  .live {
    position: relative;
    z-index: 1;
    box-shadow: 0 0 0 2px var(--yellow);
  }

  .sheet[data-step="never"] .live {
    box-shadow: none;
    transition: box-shadow 400ms;
  }

  .below {
    width: 100%;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }

  .done {
    /* room for the loop at the edge */
    margin-right: 12px;
    font-size: 1.25rem;
    font-weight: 500;
  }

  /* the stamp: a flat block with one edge, always there, sized like "back" */
  .stamp {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 12px;
    font-family: var(--mono);
    font-variation-settings: var(--mono-axes);
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1.2;
    letter-spacing: 0.06em;
    color: #fff;
    background: var(--blue);
    border: 1.5px solid var(--blue);
    border-radius: 4px;
    rotate: -2.5deg;
    transition: scale 120ms ease;
  }

  .stamp:disabled {
    color: var(--off);
    background: none;
    border-color: var(--off);
  }

  .stamp:not(:disabled):active {
    scale: 0.95;
  }

  .stamp:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 4px;
  }

  .mono-link {
    display: inline-flex;
    align-items: center;
    font-family: var(--mono);
    font-variation-settings: var(--mono-axes);
    font-size: 0.8125rem;
  }

  /* ---- signing is a sentence ---- */
  .sentence {
    font-size: clamp(1.125rem, 2.6vw, 1.5rem);
    line-height: 2;
    text-align: center;
    max-width: 640px;
  }

  .sentence input {
    font: inherit;
    font-weight: 600;
    color: var(--ink);
    text-align: center;
    border-bottom: 2px solid var(--ink);
    padding: 0 4px;
    margin: 0 4px;
    outline: none;
    max-width: 14ch;
  }

  .sentence input:focus {
    border-bottom-color: var(--blue);
    background: rgba(252, 218, 0, 0.25);
  }

  .sentence input::placeholder {
    color: var(--ink-soft);
    font-weight: 400;
  }

  .sentence button {
    margin-inline: 22px 14px;
    vertical-align: middle;
    font-size: 1rem;
  }

  /* phones: on its own line, so the loop doesn't cross the blanks */
  @media (max-width: 599px) {
    /* (.circled for weight: the shared inline-flex would otherwise win) */
    .sentence button.circled {
      display: flex;
      width: fit-content;
      margin: 20px auto 0;
    }
  }

  .error {
    color: var(--red);
  }

  /* touch tablets: let the sheet use the width (the canvas keeps its 3:1) */
  @media (pointer: coarse) and (min-width: 720px) {
    .draw,
    .sheet {
      max-width: min(1000px, 100%);
    }
  }

  /* phones: "done" lives in the dock (ui/tools.svelte), which is fixed to the
     bottom, so leave room for it */
  @media (pointer: coarse) and (max-width: 719px) {
    .draw[data-step="draw"] .below .stamp {
      display: none;
    }

    .draw[data-step="draw"] {
      padding-bottom: 88px;
    }
  }

  /* phones on their side: no header while drawing, and room for the rail */
  @media (pointer: coarse) and (max-height: 500px) and (orientation: landscape) {
    :global(html:has(.draw[data-step="draw"]) .fresh > header) {
      display: none;
    }

    .draw[data-step="draw"] {
      max-width: none;
      padding-block: 8px;
      padding-inline-end: 72px;
    }

    .draw[data-step="draw"][data-hand="left"] {
      padding-inline: 72px 0;
    }

    .draw[data-step="draw"] .sheet {
      /* as wide as fits under the screen's height (3:1 section + its two slivers) */
      max-width: min(100%, calc((100svh - 110px) * 3));
    }

    .draw[data-step="draw"] .below .stamp {
      display: none;
    }
  }

  .sideways {
    margin-top: -8px;
  }

  /* read-only / closed: one line on a sheet, like any other one-sheet page */
  .paused {
    max-width: 420px;
    margin-inline: auto;
    padding: 20px 22px;
    text-align: center;
    font-size: 0.9375rem;
    line-height: 1.5;
  }
</style>
