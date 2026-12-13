<script lang="ts">
  import { CorpseSheet } from "@ecc/components/corpse-sheet";
  import type { CorpseWithSections, SectionType } from "#lib/types.ts";
  import { backFor } from "#lib/corpse/backs.ts";
  import Fold from "#lib/corpse/fold.svelte";
  import { hash, prng, randomFold } from "#lib/corpse/folds.ts";
  import { TYPES } from "#lib/corpse/types.ts";
  import Artist from "./artist.svelte";
  import { playbackPlan } from "#lib/corpse/playback.ts";
  import Printed from "./printed.svelte";

  type Props = {
    corpse: CorpseWithSections;
    /** Face down, showing what's printed on the back. */
    turned?: boolean;
    /**
     * The section this visitor just drew (arriving from the draw page): fold the
     * others away behind it, so the folded sheet shows their section. It zooms
     * into place (view transition `drawn-section`), then unfolds.
     */
    drawn?: SectionType;
    /** Bump to play the corpse back, section by section in the order they were drawn. */
    replayKey?: number;
  };

  let { corpse, turned = $bindable(false), drawn, replayKey = 0 }: Props = $props();

  const playback = $derived({
    key: replayKey,
    sections: replayKey ? playbackPlan(corpse.panels).sections : {},
  });

  // Each corpse arrives folded its own (physically possible) way, at its own angle.
  const plan = $derived(
    drawn
      ? randomFold({ rand: prng(hash(corpse.id)), base: drawn, side: -1, face: "any" })
      : randomFold({ rand: prng(hash(corpse.id)) }),
  );

  // once each: an early corpse can use one drawing for several sections
  const credits = $derived(
    TYPES.flatMap((type) => corpse.panels[type] ?? []).filter(
      (panel, index, all) => all.findIndex((other) => other.id === panel.id) === index,
    ),
  );

  const date = (iso: string) =>
    new Date(iso)
      .toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" })
      .toLowerCase();
</script>

<!-- A corpse on paper; tap to turn it over and read who drew it. -->
<CorpseSheet bind:turned tilt={plan.tilt}>
  {#snippet front()}
    {#key corpse.id}
      <Fold
        panels={corpse.panels}
        tombstones={corpse.takenBack}
        {plan}
        delay={drawn ? 750 : 250}
        baseName={drawn ? "drawn-section" : undefined}
        {playback}
        flip={turned ? "v" : null}
        back={turned ? "plain" : backFor(corpse.id)}
      />
    {/key}
  {/snippet}
  {#snippet back()}
    <Printed no={corpse.id} title={corpse.title} date={date(corpse.date)}>
      {#each credits as panel (panel.id)}
        <p>
          <a class="squiggle" href={panel.href} tabindex={turned ? 0 : -1}>{panel.title}</a>
          <span class="by">by</span>
          <Artist name={panel.artist} handle={panel.handle} tabindex={turned ? 0 : -1} />
        </p>
      {/each}
    </Printed>
  {/snippet}
</CorpseSheet>
