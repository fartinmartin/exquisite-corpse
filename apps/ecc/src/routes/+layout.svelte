<script lang="ts">
  import { onMount } from "svelte";
  import { afterNavigate, onNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { logout } from "#lib/auth.remote.ts";
  import DoodleField from "#lib/fresh/doodle-field.svelte";
  import { doodles as doodleState } from "#lib/fresh/doodle-settings.svelte.ts";
  import { doodles } from "#lib/fresh/doodles.remote.ts";
  import Circled from "#lib/fresh/circled.svelte";
  import { learned } from "#lib/fresh/learned.svelte.ts";
  import SignIn from "#lib/fresh/sign-in.svelte";
  import { loadViewer, signOutOptimistically, viewer } from "#lib/viewer.svelte.ts";
  import { hasOAuthCallback, stripOAuthParams } from "#lib/return-path.ts";
  import { toss, type Side } from "#lib/fresh/toss.ts";
  // The old site's base styles: /admin still wears them until it's restyled.
  import "#lib/styles/global.scss";

  let { children } = $props();

  const field = $derived(await doodles());

  /** /admin keeps the old chrome (nav, cursor, layout) for now. */
  const admin = $derived(page.route.id?.startsWith("/admin") ?? false);

  $effect(() => learned.load());
  $effect(() => loadViewer());

  /** The handle box under the header, opened by "sign in". */
  let signingIn = $state(false);

  /** The signed-in account menu in the nav. */
  let accountOpen = $state(false);
  let badge = $state<HTMLButtonElement>();

  /** The handle to show: confirmed by `getViewer()`, or the UI hint cookie until it answers. */
  const account = $derived(viewer.user?.handle ?? viewer.hint);

  function closeAccount(refocus = false) {
    accountOpen = false;
    if (refocus) badge?.focus();
  }

  // Close it on navigation, on Escape, and on a click anywhere else.
  afterNavigate(() => {
    closeAccount(!!document.activeElement?.closest(".menu"));
  });

  // Belt and braces: never leave the authorization server's callback query in the
  // address bar. (The callback page lands on a clean URL itself; this covers a
  // stale link or a redirect that gained the query on the way.) Plain
  // `history.replaceState` with the router's own state: SvelteKit's `replaceState`
  // does nothing useful this early on the initial load.
  onMount(() => {
    const url = new URL(location.href);
    if (hasOAuthCallback(url)) history.replaceState(history.state, "", stripOAuthParams(url.href));
  });

  /** Where sign-in and sign-out come back to: this page, without any OAuth callback params. */
  const returnTo = $derived(stripOAuthParams(page.url.pathname + page.url.search));

  function dismissAccount(event: Event) {
    if (!accountOpen) return;
    if (event instanceof KeyboardEvent) {
      if (event.key === "Escape") closeAccount(true);
    } else if (!(event.target as Element | null)?.closest(".account")) {
      closeAccount();
    }
  }

  /*
   * Corpse to corpse (home, /corpse/[rkey], "random", back/forward):
   * the sheet is tossed aside and the next one lands, still folded, then
   * unfolds. A dealt corpse says which side it comes in from; back sends it
   * out that way again. Only between corpse views: other navigations just
   * swap. Browsers without view transitions swap too.
   */
  const CORPSE_ROUTES = new Set(["/", "/corpse/[rkey]"]);

  const opposite = (side: Side): Side => (side === "left" ? "right" : "left");

  onNavigate((navigation) => {
    const dealt = toss.next;
    toss.next = undefined;
    if (!document.startViewTransition) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = navigation.from?.route.id ?? "";
    const to = navigation.to?.route.id ?? "";
    // reveal: the drawn section zooms into the corpse page (no toss)
    const settle = from === "/draw" && to === "/corpse/[rkey]";
    if (!settle && (!CORPSE_ROUTES.has(from) || !CORPSE_ROUTES.has(to))) return;
    if (navigation.from?.url.href === navigation.to?.url.href) return;

    const back = navigation.type === "popstate" && navigation.delta < 0;
    // where the next one comes in from (page.state is still the one leaving)
    const side = back ? opposite(page.state.another ?? "right") : (dealt ?? "right");
    document.documentElement.dataset.toss = settle ? "settle" : `from-${side}`;
    return new Promise((resolve) => {
      const transition = document.startViewTransition(async () => {
        resolve();
        await navigation.complete;
      });
      // the browser may skip it (e.g. the viewport resized as a phone's address
      // bar moved); the navigation still happens, just without the toss
      transition.ready.catch(() => {});
      transition.finished.finally(() => delete document.documentElement.dataset.toss);
    });
  });

  let headerHeight = $state(72);

  /*
   * The name is three words, like a corpse is three sections. At rest every
   * word sits at the same static axes as the admin mark. Each hover deals a new
   * corner of Recursive (CASL, MONO, wght); moving the pointer leans that hand
   * further. The whole title is centred in a fixed slot, so it grows around its
   * middle and the spaces between the words stay spaces.
   */
  const WORDS = ["exquisite", "corpse", "club"] as const;
  type WordAxes = { casl: number; mono: number; wght: number };
  const REST: WordAxes = { casl: 0.4, mono: 0, wght: 600 };
  let seeds = $state<WordAxes[]>(WORDS.map(() => ({ ...REST })));
  let pointer = $state<{ x: number; y: number } | null>(null);
  const between = (min: number, max: number) => min + Math.random() * (max - min);
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

  /** A new corner of the font for every word, on every hover. */
  function reroll() {
    seeds = WORDS.map(() => ({
      casl: between(0, 1),
      mono: between(0, 0.45),
      wght: between(400, 880),
    }));
  }

  /** The hand, leaned by the pointer: right adds width, up adds weight. */
  const axes = $derived(
    seeds.map((seed, index) => {
      if (!pointer) return seed;
      const lean = 0.6 + index * 0.2;
      return {
        casl: clamp(seed.casl + (pointer.x - 0.5) * 0.8 * lean, 0, 1),
        mono: clamp(seed.mono + (pointer.x - 0.5) * 0.35, 0, 0.45),
        wght: clamp(seed.wght + (0.5 - pointer.y) * 300 * (1.2 - index * 0.15), 300, 1000),
      };
    }),
  );

  function track(event: PointerEvent) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    pointer = {
      x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((event.clientY - rect.top) / rect.height, 0, 1),
    };
  }

  /**
   * Freeze the whole title at its resting width. A wider hand then overflows
   * equally on both sides (the flex line is centred), instead of pushing the
   * words right.
   */
  function fitTitle(node: HTMLElement) {
    const apply = () => {
      if (node.matches(":hover, :focus-visible")) return;
      node.style.width = "auto";
      node.style.width = `${node.getBoundingClientRect().width}px`;
    };
    apply();
    document.fonts?.ready.then(apply);
  }

  // A hand is dealt after hydration, so the first hover already has its axes.
  $effect(() => reroll());
  const drawing = $derived(page.url.pathname.startsWith("/draw"));
  const looking = $derived(page.url.pathname.startsWith("/gallery"));

  // Doodles wind up while you hold a press and spring away when you let go.
  function pressed(event: PointerEvent) {
    if (event.isPrimary) doodleState.press(event.clientX, event.clientY);
  }

  function released(event: PointerEvent) {
    if (event.isPrimary) doodleState.release();
  }
</script>

<svelte:window
  onclick={dismissAccount}
  onkeydown={dismissAccount}
  onpointerdown={pressed}
  onpointerup={released}
  onpointercancel={released}
  onblur={() => doodleState.release()}
/>

<svelte:head>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link
    rel="stylesheet"
    href="https://fonts.googleapis.com/css2?family=Recursive:CASL,MONO,wght@0..1,0..1,300..1000&display=swap"
  />
</svelte:head>

{#if admin}
  {@render children()}
{:else}
  <div class="site" style:--header="{headerHeight}px" data-drawing={drawing || undefined}>
    <DoodleField doodles={field} density={looking ? "sparse" : "full"} />

    <header bind:clientHeight={headerHeight}>
      <a
        class="mark"
        href="/"
        aria-label="exquisite corpse club"
        use:fitTitle
        style:--rest-casl={REST.casl}
        style:--rest-mono={REST.mono}
        style:--rest-wght={REST.wght}
        onpointerenter={(event) => {
          reroll();
          track(event);
        }}
        onpointermove={track}
        onpointerleave={() => (pointer = null)}
        onfocus={reroll}
      >
        {#each WORDS as word, index (word)}
          {@const turn = axes[index]}
          <span
            class="word"
            style:--d="{index * 25}ms"
            style:--h-casl={turn.casl}
            style:--h-mono={turn.mono}
            style:--h-wght={turn.wght}>{word}</span
          >
        {/each}
      </a>
      <nav>
        <a class="squiggle" href="/gallery" aria-current={looking ? "page" : undefined}>gallery</a>
        <!-- the one call to action, on every page -->
        <!-- no href while you're there: it would only ask to leave, then stay -->
        <a
          class="circled cta"
          href={drawing ? undefined : "/draw"}
          aria-current={drawing ? "page" : undefined}>draw<Circled pencil /></a
        >
        <!--
          quiet on purpose: signing in is optional, and "draw" is the one call to action.
          The slot is as wide as the wider of its two states and the server always renders
          the anonymous one, so the swap to the badge never moves the rest of the nav.
        -->
        <div class="slot">
          {#if account}
            <!-- one fixed-size trigger, so a long handle can't push the nav off a narrow screen -->
            <div class="account" data-open={accountOpen || undefined}>
              <button
                class="badge"
                type="button"
                bind:this={badge}
                aria-label={`account menu for @${account}`}
                aria-expanded={accountOpen}
                aria-controls="account-menu"
                onclick={() => (accountOpen = !accountOpen)}
              >
                {account.charAt(0)}
              </button>
              {#if accountOpen}
                <div class="menu" id="account-menu">
                  <span class="mono who">@{account}</span>
                  <a class="squiggle" href={`/@${account}`}>your page</a>
                  <form
                    {...logout.enhance(async ({ submit }) => {
                      accountOpen = false;
                      const restore = signOutOptimistically();
                      try {
                        await submit();
                      } catch {
                        restore();
                      }
                    })}
                  >
                    <input {...logout.fields.return.as("hidden", page.url.pathname)} />
                    <button class="squiggle" type="submit">sign out</button>
                  </form>
                </div>
              {/if}
            </div>
          {:else}
            <button
              class="squiggle"
              type="button"
              aria-expanded={signingIn}
              onclick={() => (signingIn = !signingIn)}>sign in</button
            >
          {/if}
        </div>
      </nav>
    </header>

    {#if signingIn && !account}
      <div class="sign-in-row">
        <SignIn {returnTo} oncancel={() => (signingIn = false)} autofocus />
      </div>
    {/if}

    <div class="content">
      {@render children()}
    </div>
  </div>
{/if}

<style>
  /*
   * The site: a sheet of paper on a sky-blue desk.
   * One idea: a sheet of paper on a sky-blue desk, doodles drifting around it.
   * One framed object per page (the paper). Everything else is plain type.
   */
  :global(html:root) {
    --ink: #231f20;
    --ink-soft: #6d7690;
    --sky: #deebff;
    --sky-line: #b9d0f7;
    --blue: #0064ff;
    --light-blue: #81b2ff;
    --yellow: #fcda00;
    --orange: #fb9200;
    --red: #f44e3b;
    --green: #a4dd00;
    --marker: rgba(252, 218, 0, 0.6);
    /* states get their own color, not a fade: where you are, and not yet */
    --here: var(--blue);
    --off: #9aabd0;

    /*
     * Recursive is one family with axes, so sans and mono are the same font
     * file twice: MONO 1 gives the fixed-width letterforms (Plex Mono's job),
     * CASL dials how hand-written it looks (0 linear, 1 casual). The axes ride
     * along with the family as tokens — set both, or the element keeps the
     * axes it inherited.
     */
    --sans: "Recursive", system-ui, sans-serif;
    --mono: "Recursive", ui-monospace, monospace;
    --sans-axes: "MONO" 0, "CASL" 0.4;
    --mono-axes: "MONO" 1, "CASL" 0;

    /* the paper keeps the original signature: light-blue edge, blue hard shadow */
    --tone-blue-border: var(--light-blue);
    --tone-blue-shadow: var(--blue);
    --crease: var(--light-blue);

    /* tokens the shared paper/drawing components (lib/corpse, lib/draw) read */
    --paper: #ffffff;
    --paper-ink: var(--ink);
    --fold: var(--sky);
    --fold-ink: var(--blue);
    --surface-sunk: var(--sky);
    --text-muted: var(--ink-soft);
    --focus: var(--blue);
    --tone-yellow-border: var(--yellow);
    --font-ui: var(--mono);
    --s-2: 8px;
    --s-3: calc(40px / 3);
    --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
    --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);

    font-family: var(--sans);
    font-variation-settings: var(--sans-axes);
    color: var(--ink);
    word-spacing: 0;
  }

  /* the site lays out its own page; drop the old site's padded, centred #app */
  :global(html #app) {
    display: block;
    /* place-items also centres (and shrinks) block children in current browsers */
    place-items: normal;
    padding: 0;
    /* svh, not vh: on phones vh is the height with the address bar hidden,
       so anything 100vh tall scrolls by the bar's height */
    min-height: 100svh;
  }

  /* The drawing sheet: one continuous surface the sections sit on, creased by
     dashed folds rather than split into boxes. Light-blue edge, blue hard shadow. */
  :global(.paper) {
    color: var(--paper-ink);
    background: var(--paper);
    border: 2px solid var(--tone-blue-border);
    box-shadow: 2px 2px 0 0 var(--tone-blue-shadow);
    overflow: clip;
  }

  /* zero-specificity base, so page styles always win */
  :global(:where(.site) :where(h1, h2, h3)) {
    font-size: inherit;
    line-height: 1.2;
  }

  :global(:where(.site) :where(p)) {
    line-height: 1.5;
  }

  /* an app shell: no rubber-band past the ends (Safari would show the plain
     color behind the dotted pattern) */
  :global(html:has(.site)) {
    overscroll-behavior: none;
  }

  /* a full-height column, so a page can sit in the middle of what's under the header */
  .site {
    /* room either side: sheets are tilted, throw a shadow, and grow as they fold or turn */
    --gutter: max(clamp(24px, 8vw, 32px), min(4vw, 48px));
    /* …and whatever still pokes out (a turning sheet in perspective) never scrolls sideways */
    overflow-x: clip;
    position: relative;
    min-height: 100svh;
    display: flex;
    flex-direction: column;
  }

  /* ---- toss: one corpse out, the next one in (see onNavigate) ---- */
  :global(html[data-toss]::view-transition-old(root)),
  :global(html[data-toss]::view-transition-new(root)) {
    animation: none;
  }

  :global(html[data-toss]::view-transition-old(corpse-meta)) {
    animation: 140ms ease-in both toss-fade-out;
  }

  :global(html[data-toss]::view-transition-new(corpse-meta)) {
    animation: 220ms ease-out 160ms both toss-fade-in;
  }

  /*
   * reveal: the section you drew zooms out into its slot on the corpse page
   * (folded, the others behind it), and then the corpse unfolds there.
   * One picture throughout: the new one is fully there at once and the old
   * one fades off on top, so the zoom never shows a washed-out double.
   */
  :global(html[data-toss="settle"]::view-transition-group(drawn-section)) {
    animation-duration: 650ms;
    animation-timing-function: cubic-bezier(0.77, 0, 0.175, 1);
  }
  :global(html[data-toss="settle"]::view-transition-old(drawn-section)) {
    animation: 150ms ease both toss-fade-out;
  }
  :global(html[data-toss="settle"]::view-transition-new(drawn-section)) {
    animation: none;
  }
  :global(html[data-toss="settle"]::view-transition-new(corpse-meta)) {
    animation: 350ms ease-out 900ms both toss-fade-in;
  }
  :global(html[data-toss="settle"]::view-transition-old(root)) {
    animation: 250ms ease both toss-fade-out;
  }
  :global(html[data-toss="settle"]::view-transition-new(root)) {
    animation: none;
  }

  :global(html[data-toss="from-right"]::view-transition-old(corpse)) {
    animation: 260ms cubic-bezier(0.55, 0, 0.75, 0.2) both toss-out-left;
  }
  :global(html[data-toss="from-right"]::view-transition-new(corpse)) {
    animation: 420ms cubic-bezier(0.2, 0.9, 0.3, 1.15) 120ms both toss-in-right;
  }
  :global(html[data-toss="from-left"]::view-transition-old(corpse)) {
    animation: 260ms cubic-bezier(0.55, 0, 0.75, 0.2) both toss-out-right;
  }
  :global(html[data-toss="from-left"]::view-transition-new(corpse)) {
    animation: 420ms cubic-bezier(0.2, 0.9, 0.3, 1.15) 120ms both toss-in-left;
  }

  @keyframes -global-toss-out-left {
    to {
      transform: translateX(-14vw) rotate(-9deg) scale(0.86);
      opacity: 0;
    }
  }
  @keyframes -global-toss-out-right {
    to {
      transform: translateX(14vw) rotate(9deg) scale(0.86);
      opacity: 0;
    }
  }
  @keyframes -global-toss-in-right {
    from {
      transform: translateX(10vw) rotate(7deg) scale(0.9);
      opacity: 0;
    }
  }
  @keyframes -global-toss-in-left {
    from {
      transform: translateX(-10vw) rotate(-7deg) scale(0.9);
      opacity: 0;
    }
  }
  @keyframes -global-toss-fade-out {
    to {
      opacity: 0;
    }
  }
  @keyframes -global-toss-fade-in {
    from {
      opacity: 0;
    }
  }

  header,
  .content {
    position: relative;
    z-index: 1;
  }

  /* above the page, so the account menu opens over the sheet instead of under it */
  header {
    z-index: 2;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 24px;
    padding: 24px var(--gutter);
  }

  .mark {
    position: relative;
    display: inline-flex;
    justify-content: center;
    flex-wrap: nowrap;
    align-items: baseline;
    gap: 0.28em;
    font-weight: 600;
    font-size: 1rem;
    line-height: 1.2;
    text-decoration: none;
    letter-spacing: -0.01em;
  }

  /* the name is a mark, not a link in a sentence: keep it ink, let the type be the cue */
  .site .mark:hover,
  .site .mark:focus-visible {
    color: var(--ink);
    outline: none;
  }

  /* a little halo around the name: the hand starts before the letters do */
  .mark::before {
    content: "";
    position: absolute;
    inset: -10px -14px;
  }

  .site .mark:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 4px;
  }

  /*
   * `fitTitle` freezes the title's slot at its resting width, so a wider MONO
   * setting grows around the title's centre instead of pushing it right. The
   * words keep their natural widths, so the spaces stay spaces.
   */
  .word {
    display: inline-block;
    white-space: nowrap;
    font-variation-settings:
      "CASL" var(--rest-casl, 0),
      "MONO" var(--rest-mono, 0);
    font-weight: var(--rest-wght, 600);
    transition:
      font-variation-settings 240ms cubic-bezier(0.2, 0.9, 0.25, 1),
      font-weight 240ms cubic-bezier(0.2, 0.9, 0.25, 1);
    transition-delay: var(--d, 0ms);
    will-change: font-variation-settings, font-weight;
  }

  /* Hover tweens the same word into the hand dealt by `reroll()`. */
  @media (hover: hover) and (prefers-reduced-motion: no-preference) {
    .mark:hover .word,
    .mark:focus-visible .word {
      font-variation-settings:
        "CASL" var(--h-casl, 0),
        "MONO" var(--h-mono, 0);
      font-weight: var(--h-wght, 600);
    }
  }

  /* above the page (like the header), so the typeahead list opens over the sheet */
  .sign-in-row {
    position: relative;
    z-index: 2;
    display: flex;
    justify-content: flex-end;
    padding: 0 var(--gutter) 12px;
  }

  /* wide enough for "sign in" (7 mono characters), so the badge swaps in without moving the nav */
  .slot {
    display: flex;
    justify-content: flex-end;
    align-items: baseline;
    min-width: 7.5ch;
  }

  .account {
    position: relative;
    align-self: center;
  }

  /* an initial on a small tilted stamp: the account, at one fixed size */
  .badge {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    font-family: var(--sans);
    font-variation-settings: var(--sans-axes);
    font-size: 0.875rem;
    font-weight: 600;
    line-height: 1;
    text-transform: lowercase;
    color: var(--blue);
    background: var(--paper);
    border: 1.5px solid rgba(0, 100, 255, 0.55);
    border-radius: 3px;
    rotate: var(--r, -2deg);
  }

  @media (prefers-reduced-motion: no-preference) {
    .badge {
      transition:
        background-color 150ms,
        scale 120ms ease;
    }
  }

  .badge:hover,
  .account[data-open] .badge {
    background: rgba(0, 100, 255, 0.06);
  }

  .badge:active {
    scale: 0.94;
  }

  .badge:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 3px;
  }

  /* a small sheet under the badge, aligned to the right edge so it never leaves the screen */
  .menu {
    position: absolute;
    top: calc(100% + 10px);
    right: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    min-width: 12rem;
    max-width: min(18rem, calc(100vw - 2 * var(--gutter)));
    padding: 12px 14px;
    background: var(--paper);
    border: 2px solid var(--tone-blue-border);
    box-shadow: 2px 2px 0 0 var(--tone-blue-shadow);
  }

  .menu .who {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .menu form {
    display: contents;
  }

  nav {
    display: flex;
    align-items: baseline;
    gap: 20px;
    font-family: var(--mono);
    font-variation-settings: var(--mono-axes);
    font-size: 0.875rem;
  }

  /* the page you're on keeps its squiggle in blue */
  nav .squiggle[aria-current="page"] {
    color: var(--here);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='4' viewBox='0 0 16 4'%3E%3Cpath d='M0 2 Q 4 0.2 8 2 T 16 2' fill='none' stroke='%230064ff' stroke-width='1.4' stroke-linecap='round'/%3E%3C/svg%3E");
  }

  /* draw is the call to action: in the sans, circled */
  nav .cta {
    /* room for the loop, clear of "look" */
    margin-inline: 10px 6px;
    font-family: var(--sans);
    font-variation-settings: var(--sans-axes);
    /* between the mono 0.875 and 1rem: sans reads a touch smaller at the same size */
    font-size: 0.9375rem;
    font-weight: 600;
  }

  /* already drawing: all in blue, like "look" on its own page */
  nav .cta[aria-current="page"] {
    --loop: var(--here);
    color: var(--here);
  }

  .content {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 0 var(--gutter) 64px;
  }

  /* drawing: the canvas gets the width instead (the header stays put) */
  .site[data-drawing] .content {
    padding-inline: clamp(20px, 4vw, 48px);
  }

  /* one-sheet pages: centred vertically under the header (no effect once taller than the screen) */
  :global(.middle) {
    margin-block: auto;
  }

  /* shared bits for the site */
  :global(.mono) {
    font-family: var(--mono);
    font-variation-settings: var(--mono-axes);
    font-size: 0.8125rem;
    color: var(--ink-soft);
  }

  /* a gesture hint: arrives after a beat, gone once you've done the thing (ui/learned) */
  .site :global(.hint) {
    font-size: 0.75rem;
    animation: hint-in 600ms ease 1.2s backwards;
  }

  @keyframes hint-in {
    from {
      opacity: 0;
      translate: 0 4px;
    }
  }

  /* the old site fades disabled buttons (lib/styles); here they change color */
  .site :global(button[disabled]) {
    opacity: 1;
  }

  /*
   * Links and buttons, one job each:
   *   .circled   the one thing to do next: circled by hand (ui/circled.svelte, inside it)
   *   .squiggle  takes you somewhere: a pencil underline
   *   .stamp     does something right here: a crooked ink stamp
   */
  .site :global(.circled) {
    position: relative;
    display: inline-flex;
    align-items: center;
    padding: 0 3px;
    font-weight: 500;
    color: var(--ink);
    text-decoration: none;
    white-space: nowrap;
    transition: scale 120ms ease;
  }

  .site :global(.circled:hover),
  .site :global(.circled:focus-visible) {
    color: var(--ink);
    outline: none;
  }

  /* keyboard focus: the loop is pressed harder, and stays that way */
  .site :global(.circled:focus-visible .loop path) {
    stroke-width: 3.4;
  }

  .site :global(.circled:not(:disabled, [aria-current="page"]):active) {
    scale: 0.96;
  }

  .site :global(.circled:disabled) {
    --loop: var(--off);
    color: var(--off);
  }

  :global(.squiggle) {
    color: var(--ink);
    text-decoration: none;
    padding-bottom: 3px;
    background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='4' viewBox='0 0 16 4'%3E%3Cpath d='M0 2 Q 4 0.2 8 2 T 16 2' fill='none' stroke='%236d7690' stroke-width='1.2' stroke-linecap='round'/%3E%3C/svg%3E")
      repeat-x 0 100% / 16px 4px;
  }

  :global(.squiggle:hover),
  :global(.squiggle:focus-visible) {
    color: var(--blue);
    outline: none;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='4' viewBox='0 0 16 4'%3E%3Cpath d='M0 2 Q 4 0.2 8 2 T 16 2' fill='none' stroke='%230064ff' stroke-width='1.4' stroke-linecap='round'/%3E%3C/svg%3E");
    animation: squiggle 600ms linear infinite;
  }

  @keyframes squiggle {
    to {
      background-position-x: 16px;
    }
  }

  :global(.stamp) {
    display: inline-block;
    padding: 3px 9px;
    font-family: var(--mono);
    font-variation-settings: var(--mono-axes);
    font-size: 0.8125rem;
    letter-spacing: 0.03em;
    color: var(--blue);
    text-decoration: none;
    border: 1.5px solid rgba(0, 100, 255, 0.55);
    border-radius: 3px;
    rotate: var(--r, -2deg);
    transition:
      scale 120ms ease,
      rotate 200ms cubic-bezier(0.34, 1.56, 0.64, 1),
      color 150ms,
      border-color 150ms,
      background-color 150ms;
  }

  :global(.stamp:hover) {
    color: var(--blue);
    background: rgba(0, 100, 255, 0.06);
  }

  :global(.stamp:active) {
    scale: 0.9;
    rotate: calc(var(--r, -2deg) * -1);
  }

  :global(.stamp[data-done]) {
    color: var(--red);
    border-color: rgba(244, 78, 59, 0.6);
    rotate: -6deg;
  }

  :global(.stamp:disabled) {
    color: var(--off);
    background: none;
    border-color: var(--sky-line);
  }

  :global(.stamp:focus-visible) {
    outline: 2px dashed var(--blue);
    outline-offset: 3px;
  }

  .site :global(.arrow) {
    width: 1.1em;
    height: 0.6em;
    margin-left: 0.2em;
    flex: none;
    overflow: visible;
    transition: translate 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .site :global(.arrow[data-back]) {
    margin: 0 0.2em 0 0;
    scale: -1 1;
  }

  .site :global(.arrow path) {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .site :global(:is(a, button):not(:disabled):hover .arrow) {
    translate: 4px 0;
  }

  .site :global(:is(a, button):not(:disabled):hover .arrow[data-back]) {
    translate: -4px 0;
  }

  .site :global(a:hover) {
    color: var(--blue);
  }
</style>
