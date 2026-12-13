<script lang="ts">
  import { getDrawSession } from "#lib/draw/state.svelte.ts";

  const drawState = getDrawSession();
</script>

<span class="preview" aria-hidden="true">
  <span
    style:--s="{drawState.size * 2.2}px"
    style:--c={drawState.mode === "erase" ? "transparent" : drawState.color}
  ></span>
</span>
<input
  type="range"
  min="1"
  max="10"
  step="1"
  aria-label="brush size"
  value={drawState.size}
  oninput={(event) => (drawState.size = Number(event.currentTarget.value))}
/>

<style>
  .preview {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
  }

  .preview span {
    width: var(--s);
    height: var(--s);
    border-radius: 50%;
    background: var(--c);
    box-shadow: 0 0 0 1px var(--ink);
    transition:
      width 100ms ease,
      height 100ms ease;
  }

  input[type="range"] {
    width: 90px;
    height: 20px;
    background: transparent;
    appearance: none;
  }

  input[type="range"]::-webkit-slider-runnable-track {
    height: 3px;
    background: var(--ink);
    border-radius: 1.5px;
  }

  input[type="range"]::-moz-range-track {
    height: 3px;
    background: var(--ink);
    border-radius: 1.5px;
  }

  input[type="range"]::-webkit-slider-thumb {
    appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -4.5px;
    border-radius: 50%;
    background: #fff;
    border: 1.5px solid var(--ink);
  }

  input[type="range"]::-moz-range-thumb {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #fff;
    border: 1.5px solid var(--ink);
  }

  input[type="range"]:focus-visible {
    outline: 2px dashed var(--blue);
    outline-offset: 4px;
  }

  /* ---- touch screens: 44px targets ---- */
  :global([data-touchy]) input[type="range"],
  :global(.dock) input[type="range"] {
    height: 44px;
  }

  :global([data-touchy]) input[type="range"]::-webkit-slider-thumb,
  :global(.dock) input[type="range"]::-webkit-slider-thumb {
    width: 24px;
    height: 24px;
    margin-top: -11px;
  }

  :global([data-touchy]) input[type="range"]::-moz-range-thumb,
  :global(.dock) input[type="range"]::-moz-range-thumb {
    width: 22px;
    height: 22px;
  }

  /* ---- phones: the dock ---- */
  :global(.panel-row.size) input[type="range"] {
    flex: 1;
  }
</style>
