<script lang="ts">
  import { onMount } from "svelte";
  import { hasOAuthCallback, stripOAuthParams } from "#lib/auth/return-path.ts";
  import { boot } from "#lib/auth/viewer.svelte.ts";
  import "@ecc/components/css";

  const viewer = boot();

  let { children } = $props();

  // Belt and braces: never leave the authorization server's callback query in the
  // address bar. (The callback page lands on a clean URL itself; this covers a
  // stale link or a redirect that gained the query on the way.) Plain
  // `history.replaceState` with the router's own state: SvelteKit's `replaceState`
  // does nothing useful this early on the initial load.
  onMount(() => {
    viewer.load();
    const url = new URL(location.href);
    if (hasOAuthCallback(url)) history.replaceState(history.state, "", stripOAuthParams(url.href));
  });
</script>

<svelte:head>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link
    rel="stylesheet"
    href="https://fonts.googleapis.com/css2?family=Recursive:CASL,MONO,wght@0..1,0..1,300..1000&display=swap"
  />
</svelte:head>

{@render children()}
