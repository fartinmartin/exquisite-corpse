<script lang="ts">
  import { page } from "$app/state";
  import Seo from "#lib/seo.svelte";
  import { thumbUrl, ogImage } from "#lib/thumbs.ts";
  import { tiltFor } from "#lib/corpse/folds.ts";
  import { LABELS } from "#lib/corpse/types.ts";
  import Actions from "#lib/corpse/actions.svelte";
  import Artist from "#lib/corpse/artist.svelte";
  import SectionPlayer from "#lib/corpse/section-player.svelte";
  import { getSection, getSectionCorpses } from "#lib/sections.remote.ts";

  const handle = $derived(page.params.handle ?? "");
  const rkey = $derived(page.params.rkey ?? "");
  const [result, corpses] = $derived(
    await Promise.all([getSection({ handle, rkey }), getSectionCorpses({ handle, rkey })]),
  );
  const section = $derived(result.section);
</script>

<Seo
  title={`${section.title} by ${section.handle ? `@${section.handle}` : section.artist}`}
  description={`the ${LABELS[section.type]} section of an exquisite corpse!`}
  image={ogImage("sections", section, page.url.origin)}
/>

<main class="section">
  <div class="head">
    <SectionPlayer {section} {corpses} />

    <div class="below">
      <h1>{section.title}</h1>
      <!-- one artist per section, so the name is in plain sight (corpses hide theirs on the back) -->
      <p class="byline">
        a {LABELS[section.type]} by <Artist name={section.artist} handle={section.handle} />
      </p>
      <Actions
        collection="sections"
        id={section.id}
        uri={section.uri}
        likes={section.likes}
        drawings={[section.drawing]}
        filename={`${section.title}.png`}
        href={section.href}
      />
    </div>
  </div>

  {#if result.moreBy.length}
    <section>
      <h2 class="mono">more by <Artist name={section.artist} handle={section.handle} /></h2>
      <ul class="sections">
        {#each result.moreBy as other (other.id)}
          <li style:--tilt="{tiltFor(other.id, 2)}deg">
            <a href={other.href}>
              <img
                src={thumbUrl("sections", other)}
                alt={other.title}
                loading="lazy"
                decoding="async"
              />
              <span class="mono">{other.title} · {LABELS[other.type]}</span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</main>

<style>
  .section {
    width: 100%;
    max-width: 1000px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: 56px;
  }

  /* the player fills the first screen, centred; "more by" comes after a scroll */
  .head {
    min-height: calc(100svh - var(--header, 72px) - 64px);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 20px;
  }

  .below {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    text-align: center;
  }

  h1 {
    font-weight: 600;
    font-size: clamp(1.75rem, 5vw, 2.75rem);
    letter-spacing: -0.035em;
    line-height: 1.05;
  }

  .byline {
    color: var(--ink-soft);
  }

  .byline :global(.artist) {
    color: var(--ink);
  }

  .below :global(.actions) {
    margin-top: 6px;
    justify-content: center;
  }

  h2 {
    font-weight: 400;
    margin-bottom: 20px;
  }

  ul {
    list-style: none;
    display: grid;
    gap: 40px 32px;
  }

  .sections {
    grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr));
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
</style>
