<script lang="ts">
  import { drawState } from "#lib/draw/state.svelte.ts";

  /* Workshop: throwaway, kept on the design branch. */
  type Props = { kind: "now" | "wedge" | "dots" | "strokes" };

  let { kind }: Props = $props();

  const STEPS = [1, 3, 5, 7, 10];

  const chosen = $derived(
    STEPS.reduce((best, step) => (Math.abs(step - drawState.size) < Math.abs(best - drawState.size) ? step : best))
  );
  const erasing = $derived(drawState.mode === "erase");
</script>

<span class="size" data-kind={kind} data-erasing={erasing || undefined} style:--c={erasing ? "#fff" : drawState.color}>
  {#if kind === "now" || kind === "wedge"}
    {#if kind === "now"}
      <span class="preview" aria-hidden="true"><span style:--s="{drawState.size * 2.2}px"></span></span>
    {/if}
    <span class="track" style:--d="{8 + drawState.size * 2.2}px">
      {#if kind === "wedge"}
        <svg viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true">
          <path d="M3 15.5 C 30 13, 70 9, 112 3.5 C 119 5, 120 25, 113 27 C 72 22, 34 18.5, 3 16.5 C 2 16.4, 2 15.6, 3 15.5 Z" />
        </svg>
      {/if}
      <input type="range" min="1" max="10" aria-label="brush size" value={drawState.size} oninput={(event) => (drawState.size = Number(event.currentTarget.value))} />
    </span>
  {:else}
    {#each STEPS as step, index (step)}
      <button aria-pressed={chosen === step} aria-label={`brush size ${index + 1} of 5`} onclick={() => (drawState.size = step)}>
        {#if kind === "dots"}
          <span class="dot" style:--s="{3 + step * 2}px"></span>
        {:else}
          <svg viewBox="0 0 34 24" aria-hidden="true">
            <path d="M6 15 C 11 5, 15 7, 17 12 C 19 18, 24 19, 28 9" style:stroke-width={step * 1.15} />
          </svg>
        {/if}
      </button>
    {/each}
  {/if}
</span>

<style>
  .size {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .preview {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
  }

  .preview span,
  .dot {
    width: var(--s);
    height: var(--s);
    border-radius: 50%;
    background: var(--c);
    box-shadow: 0 0 0 1px var(--ink);
  }

  .track {
    position: relative;
    display: grid;
    align-items: center;
  }

  input {
    position: relative;
    width: 90px;
    height: 32px;
    background: transparent;
    appearance: none;
  }

  input::-webkit-slider-runnable-track {
    height: 3px;
    border-radius: 1.5px;
    background: var(--ink);
  }

  input::-moz-range-track {
    height: 3px;
    border-radius: 1.5px;
    background: var(--ink);
  }

  input::-webkit-slider-thumb {
    appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -4.5px;
    border-radius: 50%;
    background: #fff;
    border: 1.5px solid var(--ink);
  }

  input::-moz-range-thumb {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #fff;
    border: 1.5px solid var(--ink);
  }

  input:focus-visible,
  button:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 4px;
  }

  /* wedge: the track shows the sizes; the thumb is the brush itself */
  [data-kind="wedge"] input {
    width: 130px;
  }

  .track svg {
    position: absolute;
    inset: 1px 0;
    width: 100%;
    height: 30px;
  }

  .track svg path {
    fill: #fff;
    stroke: var(--light-blue);
    stroke-width: 1.4;
    vector-effect: non-scaling-stroke;
  }

  [data-kind="wedge"] input::-webkit-slider-runnable-track {
    height: var(--d);
    background: none;
  }

  [data-kind="wedge"] input::-webkit-slider-thumb {
    width: var(--d);
    height: var(--d);
    margin-top: 0;
    background: var(--c);
  }

  [data-kind="wedge"] input::-moz-range-thumb {
    width: var(--d);
    height: var(--d);
    background: var(--c);
  }

  [data-kind="wedge"] input::-moz-range-track {
    background: none;
  }

  /* dots and strokes: five to tap */
  [data-kind="dots"],
  [data-kind="strokes"] {
    gap: 2px;
  }

  button {
    position: relative;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
  }

  button svg {
    width: 34px;
    height: 24px;
    overflow: visible;
  }

  button svg path {
    fill: none;
    stroke: var(--c);
    stroke-linecap: round;
  }

  /* white can't show on sky: draw the eraser's size as an outline of ink */
  [data-erasing] button svg path {
    filter: drop-shadow(0 0 0.7px var(--ink)) drop-shadow(0 0 0.7px var(--ink));
  }

  button[aria-pressed="true"]::before {
    content: "";
    position: absolute;
    inset: 0 -2px;
    border: 1.5px solid var(--ink);
    border-radius: 52% 48% 55% 45% / 45% 55% 42% 58%;
    rotate: -6deg;
  }

  @media (pointer: coarse) {
    button {
      width: 44px;
      height: 44px;
    }
    input {
      height: 44px;
    }
  }
</style>
