<script lang="ts">
  import { artistHref } from "#lib/corpse/types.ts";

  type Props = {
    name: string;
    /** A signed-in artist's atproto handle (or DID): links to their page and replaces the typed name. */
    handle?: string;
    /** -1 while the name sits somewhere hidden (e.g. the back of a sheet that's face up). */
    tabindex?: number;
  };

  let { name, handle, tabindex }: Props = $props();

  // Guest names are free text; only a verified handle identifies a club artist.
  const href = $derived(artistHref(name));
</script>

{#if handle}
  <a class="squiggle artist" href={`/@${handle}`} {tabindex}>@{handle}</a>
{:else if href}
  <a class="squiggle artist" {href} target="_blank" rel="noopener noreferrer" {tabindex}>{name}</a>
{:else}
  <span class="artist">{name}</span>
{/if}
