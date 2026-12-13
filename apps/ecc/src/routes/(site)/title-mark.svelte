<script lang="ts">
  import { onMount } from "svelte";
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
  onMount(reroll);
</script>

<a
  class="mark"
  href="/"
  aria-label="exquisite corpse club"
  {@attach fitTitle}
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

<style>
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
  :global(.site) .mark:hover,
  :global(.site) .mark:focus-visible {
    color: var(--ink);
    outline: none;
  }

  /* a little halo around the name: the hand starts before the letters do */
  .mark::before {
    content: "";
    position: absolute;
    inset: -10px -14px;
  }

  :global(.site) .mark:focus-visible {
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
</style>
