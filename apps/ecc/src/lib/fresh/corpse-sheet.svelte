<script lang="ts">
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
<div class="turnable">
  <button
    class="sheet"
    onclick={() => (turned = !turned)}
    aria-label={turned ? "turn it face up" : "turn it over"}
  >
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
  </button>

  <div
    class="back"
    data-shown={turned || undefined}
    style:rotate="{plan.tilt}deg"
    aria-hidden={!turned}
  >
    <Printed no={corpse.id} title={corpse.title} date={date(corpse.date)}>
      {#each credits as panel (panel.id)}
        <p>
          <a class="squiggle" href={panel.href} tabindex={turned ? 0 : -1}>{panel.title}</a>
          <span class="by">by</span>
          <Artist name={panel.artist} handle={panel.handle} tabindex={turned ? 0 : -1} />
        </p>
      {/each}
    </Printed>
  </div>
</div>

<style>
  .turnable {
    position: relative;
    width: min(100%, 560px, calc(100svh - 300px));
    min-width: min(100%, 280px);
    container-type: inline-size;
  }

  .sheet {
    display: block;
    width: 100%;
  }

  .sheet:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 8px;
  }

  .back {
    position: absolute;
    inset: 8% 6%;
    pointer-events: none;
    opacity: 0;
    transition: opacity 250ms ease;
  }

  .back[data-shown] {
    opacity: 1;
    transition-delay: 650ms; /* once the sheet has turned */
  }

  /* links on the back work; tapping anywhere else turns it back */
  .back[data-shown] :global(a) {
    pointer-events: auto;
  }
</style>
