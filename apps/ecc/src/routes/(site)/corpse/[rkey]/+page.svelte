<script lang="ts">
  import { page } from "$app/state";
  import Seo from "#lib/seo.svelte";
  import type { SectionType } from "#lib/types.ts";
  import CorpseView from "#lib/corpse/corpse-view.svelte";
  import { getCorpse } from "#lib/corpse/corpses.remote.ts";
  import { ogImage } from "#lib/thumbs.ts";

  const TYPES: SectionType[] = ["top", "mid", "bot"];
  const rkey = $derived(page.params.rkey ?? "");
  const corpse = $derived(await getCorpse(rkey));

  /** "a, b, and c" */
  const artists = $derived(
    [
      ...new Set(
        TYPES.flatMap((type) => {
          const panel = corpse.panels[type];
          const name = panel?.handle ? `@${panel.handle}` : panel?.artist;
          return name ? [name] : [];
        }),
      ),
    ]
      .join(", ")
      .replace(/,(?!.*,)/gim, ", and"),
  );
</script>

<Seo
  title={corpse.title}
  description={artists
    ? `an exquisite corpse drawn by ${artists}!`
    : "an exquisite corpse, drawn in three parts!"}
  image={ogImage("corpses", corpse, page.url.origin)}
/>

<CorpseView {corpse} />
