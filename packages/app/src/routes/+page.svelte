<script lang="ts">
  import { page } from "$app/state";
  import Seo from "#lib/components/seo.svelte";
  import CreatureView from "#lib/fresh/creature-view.svelte";
  import { getCorpse, randomCorpse } from "#lib/corpses.remote.ts";

  // Home: a random creature, in the same view as its own page. A reload deals
  // a new one; coming back after "another" shows the one you left (see CreatureView).
  const pinned = $derived(page.state.pinned);
  const corpse = $derived(pinned ? await getCorpse(pinned) : await randomCorpse());
</script>

<Seo />

<CreatureView {corpse} />
