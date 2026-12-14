<script lang="ts">
  import { Arrow } from "@ecc/components/arrow";
  import { Circled } from "@ecc/components/circled";
  import { Swap } from "@ecc/components/swap";
  import { getViewerState } from "#lib/auth/viewer.svelte.ts";

  const viewer = getViewerState();
  let {
    label,
    title = $bindable(),
    artist = $bindable(),
    rememberedArtist,
    saving,
    save,
  }: {
    label: string;
    title: string;
    artist: string;
    rememberedArtist: string;
    saving: boolean;
    save: (event: SubmitEvent) => void;
  } = $props();
</script>

<form class="sentence" onsubmit={save}>
  this {label} is called
  <input bind:value={title} maxlength="40" aria-label="title" size={Math.max(8, title.length)} />
  by
  {#if viewer.user}
    <!-- signed in: the section is saved in your own repo, under your handle -->
    <span class="signed-as">@{viewer.user.handle}</span>
  {:else}
    <input
      bind:value={artist}
      maxlength="30"
      aria-label="artist name"
      placeholder={rememberedArtist}
      size={Math.max(8, (artist || rememberedArtist).length)}
    />
  {/if}
  <button class="circled" type="submit" disabled={saving}
    ><Swap labels={["save", "…"]} active={saving ? 1 : 0} /> <Arrow /><Circled /></button
  >
</form>

<style>
  /* ---- signing is a sentence ---- */
  .sentence {
    font-size: clamp(1.125rem, 2.6vw, 1.5rem);
    line-height: 2;
    text-align: center;
    max-width: 640px;
  }

  .sentence input {
    font: inherit;
    font-weight: 600;
    color: var(--ink);
    text-align: center;
    border-bottom: 2px solid var(--ink);
    padding: 0 4px;
    margin: 0 4px;
    outline: none;
    max-width: 14ch;
  }

  .sentence input:focus {
    border-bottom-color: var(--blue);
    background: rgba(252, 218, 0, 0.25);
  }

  .sentence input::placeholder {
    color: var(--ink-soft);
    font-weight: 400;
  }

  .sentence button {
    margin-inline: 22px 14px;
    vertical-align: middle;
    font-size: 1rem;
  }

  /* phones: on its own line, so the loop doesn't cross the blanks */
  @media (max-width: 599px) {
    /* (.circled for weight: the shared inline-flex would otherwise win) */
    .sentence button.circled {
      display: flex;
      width: fit-content;
      margin: 20px auto 0;
    }
  }
</style>
