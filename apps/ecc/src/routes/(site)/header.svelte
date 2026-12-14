<script lang="ts">
  import { page } from "$app/state";
  import { Circled } from "@ecc/components/circled";
  import SignIn from "#lib/auth/sign-in.svelte";
  import { getViewerState } from "#lib/auth/viewer.svelte.ts";
  import { stripOAuthParams } from "#lib/auth/return-path.ts";
  import TitleMark from "./title-mark.svelte";
  import AccountMenu from "./account-menu.svelte";

  const viewer = getViewerState();
  let {
    drawing,
    looking,
    height = $bindable(),
  }: { drawing: boolean; looking: boolean; height: number } = $props();
  /** The handle box under the header, opened by "sign in". */
  let signingIn = $state(false);

  /** The handle to show: confirmed by `getViewer()`, or the UI hint cookie until it answers. */
  const account = $derived(viewer.user?.handle ?? viewer.hint);

  /** Where sign-in and sign-out come back to: this page, without any OAuth callback params. */
  const returnTo = $derived(stripOAuthParams(page.url.pathname + page.url.search));
</script>

<header bind:clientHeight={height}>
  <TitleMark />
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
        <AccountMenu {account} />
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

<style>
  /* above the page, so the account menu opens over the sheet instead of under it */
  header {
    position: relative;
    z-index: 2;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 24px;
    padding: 24px var(--gutter);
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
</style>
