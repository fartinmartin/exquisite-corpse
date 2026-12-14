<script lang="ts">
  import { page } from "$app/state";
  import Seo from "#lib/seo.svelte";
  import CorpseView from "#lib/corpse/corpse-view.svelte";
  import { getCorpse } from "#lib/corpse/corpses.remote.ts";
  import { randomCorpse } from "./home.remote.ts";

  // Home: a random corpse, in the same view as its own page. A reload deals
  // a new one; coming back after "another" shows the one you left (see CorpseView).
  const pinned = $derived(page.state.pinned);
  const corpse = $derived(pinned ? await getCorpse(pinned) : await randomCorpse());
</script>

<Seo />

<CorpseView {corpse} />
