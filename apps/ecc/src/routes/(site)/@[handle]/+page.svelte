<script lang="ts">
  import { page } from "$app/state";
  import Seo from "#lib/seo.svelte";
  import { thumbUrl } from "#lib/thumbs.ts";
  import { tiltFor } from "#lib/corpse/folds.ts";
  import { LABELS } from "#lib/corpse/types.ts";
  import { getArtist } from "./artist.remote.ts";

  const handle = $derived(page.params.handle ?? "");
  const artist = $derived(await getArtist({ handle }));
</script>

<Seo title={`@${artist.handle}`} description={`sections drawn by @${artist.handle}.`} />

<main class="artist">
  <header>
    <p class="mono eyebrow">artist</p>
    <h1>@{artist.handle}</h1>
    <p class="count mono">
      {artist.sections.length}
      {artist.sections.length === 1 ? "section" : "sections"}
    </p>
  </header>

  {#if artist.sections.length}
    <ul class="sections">
      {#each artist.sections as section (section.id)}
        <li style:--tilt="{tiltFor(section.id, { range: 2 })}deg">
          <a href={section.href}>
            <img
              src={thumbUrl("sections", section)}
              alt={section.title}
              loading="lazy"
              decoding="async"
            />
            <span class="mono">{section.title} · {LABELS[section.type]}</span>
          </a>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="paper empty">nothing drawn yet.</p>
  {/if}
</main>

<style>
  .artist {
    width: 100%;
    max-width: 1000px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: 40px;
  }

  header {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .eyebrow {
    color: var(--ink-soft);
  }

  h1 {
    font-weight: 600;
    font-size: clamp(1.75rem, 5vw, 2.75rem);
    letter-spacing: -0.035em;
    line-height: 1.05;
  }

  .count {
    color: var(--ink-soft);
  }

  ul {
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr));
    gap: 40px 32px;
  }

  li a {
    display: flex;
    flex-direction: column;
    gap: 8px;
    text-decoration: none;
  }

  li img {
    width: 100%;
    aspect-ratio: var(--section-aspect);
    background: #fff;
    border: 2px solid var(--light-blue);
    box-shadow: 3px 3px 0 0 var(--blue);
    rotate: var(--tilt);
    transition:
      rotate var(--duration-normal) cubic-bezier(0.23, 1, 0.32, 1),
      box-shadow var(--duration-normal) cubic-bezier(0.23, 1, 0.32, 1);
  }

  @media (hover: hover) {
    li a:hover img {
      rotate: 0deg;
      box-shadow: 6px 6px 0 0 var(--orange);
      border-color: var(--yellow);
    }
  }

  .empty {
    padding: 24px;
    color: var(--ink-soft);
  }
</style>
