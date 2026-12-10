<script lang="ts">
  import { drawState } from "#lib/draw/state.svelte.ts";

  /* Workshop: throwaway, kept on the design branch. */
  type Props = { kind: "now" | "blobs" | "crayons" | "scribbles" | "dabs" | "pencils" | "chips" | "strip" };

  let { kind }: Props = $props();

  /** A few hand-cut dabs, cycled through so neighbours differ. */
  const BLOBS = [
    "M15 3 C 22 2, 28 8, 27 15 C 27 23, 21 28, 13 27 C 6 26, 2 21, 3 14 C 4 7, 8 4, 15 3 Z",
    "M13 4 C 21 1, 27 6, 26 13 C 29 20, 23 27, 16 26 C 8 29, 2 23, 4 16 C 2 9, 7 5, 13 4 Z",
    "M16 3 C 24 5, 29 11, 26 18 C 24 25, 17 29, 10 26 C 3 24, 1 17, 4 11 C 7 4, 10 2, 16 3 Z",
    "M11 4 C 18 3, 24 3, 26 10 C 29 17, 26 25, 18 27 C 11 28, 4 26, 3 18 C 2 11, 5 5, 11 4 Z",
  ];

  let input: HTMLInputElement;
</script>

<span class="swatches" data-kind={kind} role="group" aria-label="colour">
  {#if kind === "now"}<span class="current" style:--c={drawState.color} aria-hidden="true"></span>{/if}
  {#each drawState.colors as colour, index (colour)}
    <button
      style:--c={colour}
      style:--tilt="{((index * 7) % 9) - 4}deg"
      aria-pressed={drawState.color === colour}
      aria-label={`colour ${index + 1}`}
      onclick={() => (drawState.color = colour)}
    >
      {#if kind === "blobs"}
        <svg viewBox="0 0 30 30" aria-hidden="true">
          <path class="paint" d={BLOBS[index % BLOBS.length]} />
          <path class="line" d={BLOBS[index % BLOBS.length]} transform="translate(1.4 -0.8)" />
        </svg>
      {:else if kind === "crayons"}
        <svg viewBox="0 0 20 46" aria-hidden="true">
          <path class="paint" d="M10 2 L 15.5 13 L 17 14 L 16.6 45 L 3.2 45 L 3 14 L 4.6 13 Z" />
          <path class="band" d="M3.1 21 C 8 20, 12 22, 16.9 21 L 16.8 37 C 12 38, 8 36, 3.2 37 Z" />
          <path class="line" d="M10 2 L 15.5 13 L 17 14 L 16.6 45 M 3.2 45 L 3 14 L 4.6 13 L 10 2 M 4.6 13 C 8 14, 12 12.4, 15.5 13 M 3.1 21 C 8 20, 12 22, 16.9 21 M 3.2 37 C 8 36, 12 38, 16.8 37" />
        </svg>
      {:else if kind === "scribbles"}
        <svg viewBox="0 0 30 28" aria-hidden="true">
          <path class="crayon" d="M4 18 L 10 7 L 9 21 L 16 6 L 15 23 L 22 8 L 20 21 L 26 12" />
        </svg>
      {:else if kind === "dabs"}
        <svg viewBox="0 0 26 22" aria-hidden="true">
          <path class="dab" d="M3 15 C 6 8, 10 6.5, 12.5 10.5 C 15 15, 20 16, 23 9.5" />
          <path class="dab fine" d="M5 7.5 C 9 3.5, 14 3.5, 17.5 6.5" />
        </svg>
      {:else if kind === "pencils"}
        <svg viewBox="0 0 14 32" aria-hidden="true">
          <path class="pencil" d="M3.4 2.5 L 10.6 2.5 L 10.6 22 L 7 29.5 L 3.4 22 Z" />
          <path class="graphite" d="M5.4 25.6 L 7 29.5 L 8.6 25.6 Z" />
          <path class="pencil-line" d="M3.4 2.5 L 3.4 22 M 10.6 2.5 L 10.6 22 M 3.4 22 L 7 29.5 L 10.6 22" />
        </svg>
      {:else if kind === "chips"}
        <span class="chip"></span>
      {:else if kind === "strip"}
        <span class="slice"></span>
      {/if}
    </button>
  {/each}
  <button class="add" aria-label="add a colour" onclick={() => input.click()}>+</button>
  <input type="color" bind:this={input} onchange={(event) => drawState.addColor(event.currentTarget.value)} tabindex="-1" />
</span>

<style>
  .swatches {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 7px;
  }

  button {
    position: relative;
    display: grid;
    place-items: center;
  }

  button:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 4px;
  }

  svg {
    display: block;
    overflow: visible;
  }

  .paint {
    fill: var(--c);
  }

  .line {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .add {
    min-width: 24px;
    font-family: var(--mono);
    font-variation-settings: var(--mono-axes);
    color: var(--ink-soft);
  }

  input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }

  /* now */
  .current {
    width: 28px;
    height: 28px;
    margin-right: 4px;
    border-radius: 50%;
    background: var(--c);
    box-shadow: 0 0 0 2px #fff, 0 0 0 3.5px var(--ink);
  }

  [data-kind="now"] button:not(.add) {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--c);
    box-shadow: 0 0 0 1px rgba(35, 31, 32, 0.15);
  }

  [data-kind="now"] button[aria-pressed="true"] {
    box-shadow: 0 0 0 2px var(--sky), 0 0 0 3.5px var(--ink);
  }

  /* blobs and scribbles: the chosen one is ringed in pencil, like the tool */
  [data-kind="blobs"] button:not(.add),
  [data-kind="scribbles"] button:not(.add) {
    width: 28px;
    height: 28px;
    rotate: var(--tilt);
    transition: scale 150ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  /* blobs: borderless and touching — only the chosen one keeps a pencil ring */
  [data-kind="blobs"] {
    gap: 0;
  }

  [data-kind="blobs"] .line {
    display: none;
  }

  [data-kind="blobs"] .add {
    margin-left: 8px;
  }

  [data-kind="blobs"] svg {
    /* larger than the button so the dabs overlap and read as touching */
    width: 32px;
    height: 32px;
  }

  [data-kind="scribbles"] svg {
    width: 30px;
    height: 28px;
  }

  .crayon {
    fill: none;
    stroke: var(--c);
    stroke-width: 4.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  [data-kind="blobs"] button:not(.add):hover,
  [data-kind="scribbles"] button:not(.add):hover {
    scale: 1.12;
  }

  [data-kind="blobs"] button[aria-pressed="true"]::before,
  [data-kind="scribbles"] button[aria-pressed="true"]::before,
  [data-kind="dabs"] button[aria-pressed="true"]::before,
  [data-kind="chips"] button[aria-pressed="true"]::before {
    content: "";
    position: absolute;
    inset: -3px -4px;
    border: 1.5px solid var(--ink);
    border-radius: 48% 52% 45% 55% / 55% 45% 58% 42%;
    rotate: -8deg;
  }

  /* dabs: the mark the brush makes, one stroke over another */
  [data-kind="dabs"] {
    gap: 0;
  }

  [data-kind="dabs"] .add {
    margin-left: 8px;
  }

  [data-kind="dabs"] button:not(.add) {
    width: 26px;
    height: 24px;
    rotate: var(--tilt);
    transition: scale 150ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  [data-kind="dabs"] svg {
    width: 28px;
    height: 24px;
  }

  .dab {
    fill: none;
    stroke: var(--c);
    stroke-width: 5.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .dab.fine {
    stroke-width: 2.4;
  }

  [data-kind="dabs"] button:not(.add):hover {
    scale: 1.12;
  }

  /* pencils: the ends of a row of coloured pencils */
  [data-kind="pencils"] {
    gap: 2px;
    align-items: flex-end;
  }

  [data-kind="pencils"] button:not(.add) {
    width: 17px;
    height: 34px;
    rotate: var(--tilt);
    transition: translate 180ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  [data-kind="pencils"] svg {
    width: 15px;
    height: 32px;
  }

  .pencil {
    fill: var(--c);
  }

  .graphite {
    fill: var(--ink);
  }

  .pencil-line {
    fill: none;
    stroke: var(--ink);
    stroke-width: 0.9;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  [data-kind="pencils"] button[aria-pressed="true"] {
    translate: 0 -4px;
  }

  [data-kind="pencils"] button:not(.add):hover {
    translate: 0 -2px;
  }

  /* chips: torn paper squares, flat and touching */
  [data-kind="chips"] {
    gap: 0;
  }

  [data-kind="chips"] .add {
    margin-left: 8px;
  }

  [data-kind="chips"] button:not(.add) {
    width: 18px;
    height: 18px;
    rotate: var(--tilt);
  }

  .chip {
    width: 100%;
    height: 100%;
    background: var(--c);
    clip-path: polygon(
      3% 9%,
      27% 2%,
      55% 7%,
      81% 0,
      97% 6%,
      100% 31%,
      94% 58%,
      99% 82%,
      90% 98%,
      62% 93%,
      38% 100%,
      12% 96%,
      0 78%,
      5% 52%,
      0 27%
    );
  }

  /* strip: one ribbon of paint; the colour in your hand lifts out of it */
  [data-kind="strip"] {
    gap: 0;
    align-items: flex-end;
    padding-top: 8px;
  }

  [data-kind="strip"] .add {
    margin-left: 8px;
  }

  [data-kind="strip"] button:not(.add) {
    width: 16px;
    height: 20px;
    transition: translate 160ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .slice {
    width: 100%;
    height: 100%;
    background: var(--c);
  }

  /* the ribbon's ends are cut round; the rest are square */
  [data-kind="strip"] button:not(.add):nth-of-type(1) .slice {
    border-radius: 10px 0 0 10px;
  }

  [data-kind="strip"] button:not(.add):nth-last-of-type(2) .slice {
    border-radius: 0 10px 10px 0;
  }

  [data-kind="strip"] button[aria-pressed="true"] {
    translate: 0 -6px;
  }

  [data-kind="strip"] button:not(.add):hover {
    translate: 0 -2px;
  }

  /* crayons: stood in a tray; the one in your hand is pulled up */
  [data-kind="crayons"] {
    align-items: flex-end;
    gap: 3px;
    padding-top: 12px;
    border-bottom: 2px solid var(--light-blue);
  }

  [data-kind="crayons"] button:not(.add) {
    width: 24px;
    height: 40px;
    align-items: start;
    overflow: hidden;
    margin-top: -10px;
    padding-top: 10px;
    box-sizing: content-box;
    transition: translate 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  [data-kind="crayons"] svg {
    width: 20px;
    height: 46px;
  }

  .band {
    fill: rgba(255, 255, 255, 0.65);
  }

  [data-kind="crayons"] button:not(.add):hover {
    translate: 0 -3px;
  }

  [data-kind="crayons"] button[aria-pressed="true"] {
    translate: 0 -10px;
  }

  [data-kind="crayons"] .add {
    align-self: center;
  }

  /* phones: all eight and "+" on one line */
  @media (max-width: 439px) {
    .swatches {
      flex-wrap: nowrap;
      gap: 1px;
    }
    [data-kind="now"] {
      gap: 5px;
    }
    [data-kind="now"] .current {
      display: none;
    }
    [data-kind="blobs"] {
      gap: 0;
    }
    [data-kind="blobs"] .add {
      margin-left: 4px;
    }
    [data-kind="dabs"],
    [data-kind="chips"] {
      gap: 0;
    }
    [data-kind="dabs"] button:not(.add) {
      width: 24px;
    }
    [data-kind="dabs"] svg {
      width: 26px;
      height: 22px;
    }
    [data-kind="pencils"] button:not(.add) {
      width: 15px;
      height: 30px;
    }
    [data-kind="pencils"] svg {
      width: 13px;
      height: 28px;
    }
    [data-kind="chips"] button:not(.add) {
      width: 16px;
      height: 16px;
    }
    [data-kind="blobs"] button:not(.add),
    [data-kind="scribbles"] button:not(.add) {
      width: 26px;
    }
    [data-kind="blobs"] svg {
      width: 30px;
      height: 30px;
    }
    .swatches .add {
      min-width: 24px;
    }
  }

  @media (pointer: coarse) {
    [data-kind="now"] button:not(.add) {
      width: 26px;
      height: 26px;
    }
    .add {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
